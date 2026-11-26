"""The agent loop, written by hand:

    PARSE -> PLAN -> EXECUTE (LLM decides how to recover from failures) -> BUILD -> CHECK/REVISE -> FINISH

The LLM makes every decision (what to research, how to recover, what to cut). This file only
moves data between the LLM and the tools and enforces guardrails: call limits, a time limit,
retry limits and validation. Every step emits an event, which the CLI prints and the API streams.
"""

import json
import re
import time
import uuid
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Callable

import faults
import prompts
from llm import MODEL, LLMError, ask_json
from models import ItineraryDraft, Plan, RecoveryDecision, RevisedItinerary, TripRequest
from tools import run_tool, tool_catalog

MAX_TOOL_CALLS = 12
BUDGET_CHECK_RESERVE = 3  # calls kept back for calculate_budget: 1 check + 1 per revision
MAX_RETRIES_PER_STEP = 2
MAX_REVISIONS = 2
TIME_LIMIT_S = 180
RUNS_DIR = Path(__file__).parent / "runs"

# A plan step can use an earlier step's output: {"lat": "$1.lat"} means "field lat of step 1's result".
REF = re.compile(r"^\$(\d+)\.(\w+)$")

Listener = Callable[[dict], None]


def new_run_id() -> str:
    return datetime.now().strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:4]


def check_plan(plan: Plan) -> str | None:
    """Extra plan validation: unique ids, and references only to earlier steps."""
    seen: set[int] = set()
    for step in plan.steps:
        if step.id in seen:
            return f"Step id {step.id} is used twice. Ids must be unique."
        for key, value in step.args.items():
            if isinstance(value, str) and value.startswith("$"):
                m = REF.match(value)
                if not m:
                    return f'Step {step.id}, arg "{key}": a reference must look like "$1.lat", got "{value}".'
                if int(m[1]) not in seen:
                    return f"Step {step.id} uses step {m[1]}'s result, so step {m[1]} must come before it."
        seen.add(step.id)
    return None


class Agent:
    def __init__(self, goal: str, inject_failure: str | None = None,
                 listener: Listener | None = None, run_id: str | None = None):
        self.goal = goal.strip()
        self.inject_failure = inject_failure
        self.listener = listener
        self.run_id = run_id or new_run_id()
        self.events: list[dict] = []
        self.started = time.monotonic()
        self.tool_calls = 0
        self.trip: dict = {}
        self.assumptions: list[str] = []
        self.issues: list[str] = []
        self.results: dict[int, dict] = {}  # step id -> {"tool", "data"} for steps that succeeded
        self.places: dict[str, dict] = {}   # "p1" -> place, from every find_places call

    # ------------------------------------------------------------------ helpers

    def emit(self, type_: str, message: str, data: dict | None = None) -> None:
        event = {
            "type": type_,
            "message": message,
            "data": data or {},
            "timestamp": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
        }
        self.events.append(event)
        if self.listener:
            self.listener(event)

    def time_left(self) -> float:
        return TIME_LIMIT_S - (time.monotonic() - self.started)

    async def _ask(self, prompt: str, schema, label: str, max_tokens: int, check=None):
        return await ask_json(prompts.SYSTEM, prompt, schema, label=label,
                              max_tokens=max_tokens, check=check, emit=self.emit)

    async def _call_tool(self, step_id, tool: str, args: dict, why: str, attempt: int = 0) -> dict:
        """Resolve "$id.field" references, call the tool, emit start/result events."""
        resolved, error = self._resolve(args)
        shown = {"items": f"{len(args['items'])} items", "limit": args.get("limit")} if tool == "calculate_budget" else resolved or args
        self.emit("step_start", f"{tool}({', '.join(f'{k}={v}' for k, v in shown.items())})",
                  {"step_id": step_id, "tool": tool, "args": shown, "why": why, "attempt": attempt})

        if error:  # a reference could not be filled in, so the tool is never called
            result = {"ok": False, "error": error}
            ms = 0
        else:
            self.tool_calls += 1
            t0 = time.perf_counter()
            result = await run_tool(tool, resolved)
            ms = int((time.perf_counter() - t0) * 1000)

        summary = self._summarize(tool, result)
        self.emit("step_result", summary,
                  {"step_id": step_id, "tool": tool, "ok": result["ok"], "attempt": attempt, "ms": ms,
                   "result": result.get("data") if result["ok"] else None, "error": result.get("error")})
        return result

    def _resolve(self, args: dict) -> tuple[dict, str | None]:
        out = {}
        for key, value in args.items():
            m = REF.match(value) if isinstance(value, str) else None
            if not m:
                out[key] = value
                continue
            sid, field = int(m[1]), m[2]
            if sid not in self.results:
                return {}, f'"{key}" needs the result of step {sid}, but step {sid} did not succeed.'
            data = self.results[sid]["data"]
            if field not in data:
                return {}, f'Step {sid} has no field "{field}". Available: {", ".join(data)}.'
            out[key] = data[field]
        return out, None

    @staticmethod
    def _summarize(tool: str, result: dict) -> str:
        if not result["ok"]:
            return f"{tool} failed: {result['error']}"
        d = result["data"]
        if tool == "geocode_city":
            return f"Found {d['name']}, {d['country']} at ({d['lat']:.2f}, {d['lon']:.2f})"
        if tool == "get_weather":
            return f"Got a {len(d['forecast'])}-day forecast"
        if tool == "find_places":
            note = f" (via {d['source']})" if d.get("source") != "overpass" else ""
            return f"Found {d['count']} {d['category']} places{note}"
        if tool == "convert_currency":
            return f"{d['amount']:g} {d['from']} = {d['converted']:,} {d['to']}"
        if tool == "calculate_budget":
            return f"Total {d['total']:,.0f}" + (f" of {d['limit']:,.0f}" if "limit" in d else "")
        return "ok"

    # ------------------------------------------------------------------ main loop

    async def run(self) -> dict:
        self.emit("run_started", f"Goal: {self.goal}",
                  {"goal": self.goal, "run_id": self.run_id, "model": MODEL, "inject_failure": self.inject_failure})
        try:
            with faults.activate(self.inject_failure, self.emit):  # no-op unless a demo failure is chosen
                result = await self._run()
        except LLMError as e:
            self.emit("error", str(e))
            result = self._result("error", error=str(e))
        except Exception as e:  # a bug in our code: report it instead of leaving the UI hanging
            self.emit("error", f"Unexpected error: {type(e).__name__}: {e}")
            result = self._result("error", error=f"{type(e).__name__}: {e}")

        self.emit("final", self._final_message(result), result)
        self._save(result)
        return result

    async def _run(self) -> dict:
        # 1. PARSE --------------------------------------------------------------
        self.emit("phase", "Understanding your goal", {"phase": "parse"})
        req = await self._ask(prompts.parse_prompt(self.goal), TripRequest, "parse", 800)
        self.trip = req.model_dump(exclude={"assumptions", "clarification_question"})
        self.assumptions = list(req.assumptions)
        self.emit("parsed", f"{req.days} days in {req.city or '?'} for {req.people}, "
                            f"budget {req.budget or '?'} {req.currency}", {"trip": req.model_dump()})

        if not req.city or not req.budget or not req.currency:
            question = req.clarification_question or "Which city would you like to visit, and what is your total budget?"
            self.emit("needs_clarification", question, {"question": question})
            return self._result("needs_clarification", question=question)

        # 2. PLAN ---------------------------------------------------------------
        self.emit("phase", "Making a plan", {"phase": "plan"})
        catalog = tool_catalog(exclude=("calculate_budget",))
        plan = await self._ask(prompts.plan_prompt(self.trip, catalog), Plan, "plan", 1500, check=check_plan)
        self.emit("plan", plan.approach, plan.model_dump())

        # 3. EXECUTE ------------------------------------------------------------
        self.emit("phase", "Running the plan", {"phase": "execute"})
        await self._execute(plan)

        if self.time_left() < 30:
            self.issues.append("Ran out of time before drafting the itinerary.")
            return self._result("partial")

        # 4. BUILD --------------------------------------------------------------
        self.emit("phase", "Drafting the itinerary", {"phase": "build"})
        if not self.places:
            self.issues.append("No places were found, so activities are general suggestions without map locations.")
        draft = await self._ask(prompts.build_prompt(self.trip, date.today().isoformat(), self._data_text()),
                                ItineraryDraft, "build", 4000, check=self._check_itinerary)
        n_acts = sum(len(d.activities) for d in draft.days)
        self.emit("draft", f"Drafted {len(draft.days)} days with {n_acts} activities",
                  {"summary": draft.summary, "days": len(draft.days), "activities": n_acts})

        # 5. CHECK + REVISE -----------------------------------------------------
        self.emit("phase", "Checking the budget", {"phase": "check"})
        draft, budget, revisions = await self._check_and_revise(draft)

        # 6. FINISH -------------------------------------------------------------
        return self._result("complete", draft=draft, budget=budget, revisions=revisions)

    # ------------------------------------------------------------------ 3. execute

    async def _execute(self, plan: Plan) -> None:
        for step in plan.steps:
            args, attempt = step.args, 0
            while True:
                if self.tool_calls >= MAX_TOOL_CALLS - BUDGET_CHECK_RESERVE or self.time_left() < 60:
                    msg = "Stopped research early (tool call or time limit). Planning with the data gathered so far."
                    self.issues.append(msg)
                    self.emit("limit_reached", msg, {"tool_calls": self.tool_calls})
                    return

                result = await self._call_tool(step.id, step.tool, args, step.why, attempt)
                if result["ok"]:
                    self._remember(step.id, step.tool, result["data"])
                    break

                decision = await self._decide(step, args, result["error"], attempt)
                if decision.action == "retry":
                    attempt += 1
                    args = decision.args or args
                    continue
                self.issues.append(f"{step.tool} (step {step.id}) failed: {decision.reason}")
                break

    async def _decide(self, step, args: dict, error: str, attempt: int) -> RecoveryDecision:
        """Ask the LLM how to recover. Code only enforces the retry limit."""
        done = [f"step {sid} {r['tool']}: {json.dumps(r['data'], ensure_ascii=False)[:160]}"
                for sid, r in self.results.items()]
        step_info = {"id": step.id, "tool": step.tool, "args": args, "why": step.why}
        try:
            decision = await self._ask(
                prompts.recover_prompt(self.trip, step_info, error, attempt, MAX_RETRIES_PER_STEP, done),
                RecoveryDecision, "recover", 600)
        except LLMError as e:
            decision = RecoveryDecision(action="use_fallback", reason=f"Could not get a decision from the model ({e}).")

        if decision.action == "retry" and attempt >= MAX_RETRIES_PER_STEP:
            decision = RecoveryDecision(action="use_fallback",
                                        reason=f"{decision.reason} (Retry limit reached, continuing without it.)")
        self.emit("recovery", f"{decision.action}: {decision.reason}",
                  {"step_id": step.id, "tool": step.tool, "error": error, **decision.model_dump()})
        return decision

    def _remember(self, step_id: int, tool: str, data: dict) -> None:
        self.results[step_id] = {"tool": tool, "data": data}
        if tool == "find_places":
            known = {p["name"].lower() for p in self.places.values()}
            for place in data["places"]:
                if place["name"].lower() not in known:  # the same fort can show up in two categories
                    pid = f"p{len(self.places) + 1}"
                    self.places[pid] = {**place, "id": pid, "category": data["category"]}

    # ------------------------------------------------------------------ 4. build

    def _places_text(self) -> str:
        return "\n".join(
            f"{pid} | {p['name']} | {p['type']} | {p['category']}" + (" | notable" if p.get("notable") else "")
            for pid, p in self.places.items()
        ) or "(no places found)"

    def _forecast(self) -> list[dict] | None:
        for r in self.results.values():
            if r["tool"] == "get_weather":
                return r["data"]["forecast"]
        return None

    def _data_text(self) -> str:
        """Tool results as compact text for the BUILD prompt. Text is much cheaper in tokens than raw JSON."""
        lines = []
        for r in self.results.values():
            d = r["data"]
            if r["tool"] == "geocode_city":
                lines.append(f"Location: {d['name']}, {d.get('region') or ''}, {d['country']}")
            elif r["tool"] == "convert_currency":
                lines.append(f"Currency: {d['amount']:g} {d['from']} = {d['converted']} {d['to']} (rate {d['rate']})")

        forecast = self._forecast()
        if forecast:
            lines.append("Weather forecast:")
            lines += [f"  Day {f['day']} ({f['date']}): {f['min']}-{f['max']} C, rain {f['rain_chance']}%, {f['description']}"
                      for f in forecast]
        else:
            lines.append("Weather forecast: NOT AVAILABLE")

        lines.append("Places (place_id | name | type | category):")
        lines.append(self._places_text())

        if self.issues:
            lines.append("Problems during research:")
            lines += [f"  - {i}" for i in self.issues]
        return "\n".join(lines)

    def _check_itinerary(self, draft: ItineraryDraft) -> str | None:
        """Extra validation: the right number of days, and only real place ids (no invented places)."""
        problems = []
        if len(draft.days) != self.trip["days"]:
            problems.append(f"Need exactly {self.trip['days']} days, got {len(draft.days)}.")
        unknown = sorted({a.place_id for d in draft.days for a in d.activities
                          if a.place_id and a.place_id not in self.places})
        if unknown:
            problems.append(f"Unknown place_id(s) {unknown}. Use ids from the places list, or null.")
        return " ".join(problems) or None

    # ------------------------------------------------------------------ 5. check + revise

    async def _check_budget(self, draft: ItineraryDraft, round_: int) -> dict | None:
        items = [{"label": a.name, "category": a.category, "cost": a.cost, "day": i}
                 for i, day in enumerate(draft.days, start=1) for a in day.activities]
        items += [{"label": c.label, "category": c.category, "cost": c.cost} for c in draft.trip_costs]

        if self.tool_calls >= MAX_TOOL_CALLS:
            self.issues.append("Tool call limit reached, so the last budget was not verified.")
            return None
        why = "Add up all costs with the calculator tool" if round_ == 0 else f"Re-check the total after revision {round_}"
        result = await self._call_tool(f"check-{round_}", "calculate_budget",
                                       {"items": items, "limit": self.trip["budget"]}, why)
        if not result["ok"]:
            self.issues.append(f"Budget check failed: {result['error']}")
            return None

        b = result["data"]
        self.emit("budget_check", f"Total {b['total']:,.0f} of {b['limit']:,.0f} {self.trip['currency']} "
                                  f"({b['percent_used']}%)", {"round": round_, "currency": self.trip["currency"], **b})
        return b

    async def _check_and_revise(self, draft: ItineraryDraft):
        revisions: list[dict] = []
        budget = await self._check_budget(draft, 0)

        while budget and not budget["within_budget"] and len(revisions) < MAX_REVISIONS:
            over = budget["total"] - budget["limit"]
            self.emit("over_budget", f"Over budget by {over:,.0f} {self.trip['currency']}. Asking the model to revise.",
                      {"total": budget["total"], "limit": budget["limit"], "over_by": round(over, 2)})
            if self.time_left() < 30:
                self.issues.append("Ran out of time before the itinerary could be revised.")
                break

            round_ = len(revisions) + 1
            itinerary_json = draft.model_dump_json(include={"summary", "days", "trip_costs"})
            try:
                revised = await self._ask(
                    prompts.revise_prompt(self.trip, budget, itinerary_json, self._places_text()),
                    RevisedItinerary, f"revise-{round_}", 4000, check=self._check_itinerary)
            except LLMError as e:
                self.issues.append(f"Revision {round_} failed: {e}")
                break

            revision = {"round": round_, "total_before": budget["total"], "total_after": None,
                        "changes": [c.model_dump() for c in revised.changes]}
            self.emit("revised", f"Revision {round_}: {len(revised.changes)} changes", revision)
            draft = revised
            budget = await self._check_budget(draft, round_)
            revision["total_after"] = budget["total"] if budget else None
            revisions.append(revision)

        if budget and not budget["within_budget"]:
            over = budget["total"] - budget["limit"]
            self.issues.append(f"Still over budget by {over:,.0f} {self.trip['currency']} after "
                               f"{len(revisions)} revision(s). The budget may be too tight for this trip.")
        return draft, budget, revisions

    # ------------------------------------------------------------------ 6. finish

    def _result(self, status: str, draft: ItineraryDraft | None = None, budget: dict | None = None,
                revisions: list | None = None, question: str | None = None, error: str | None = None) -> dict:
        geo = next((r["data"] for r in self.results.values() if r["tool"] == "geocode_city"), {})
        forecast = self._forecast() or []

        days = []
        for i, day in enumerate(draft.days if draft else [], start=1):
            w = forecast[i - 1] if i <= len(forecast) else {}
            activities = []
            for a in day.activities:
                place = self.places.get(a.place_id) if a.place_id else None
                activities.append({
                    "time": a.time, "name": a.name, "type": a.category, "place_id": a.place_id,
                    "lat": place["lat"] if place else None, "lon": place["lon"] if place else None,
                    "cost": a.cost, "why": a.why,
                })
            days.append({
                "day": i,
                "date": w.get("date"),
                "theme": day.theme,
                "weather": {"max": w.get("max"), "min": w.get("min"), "rain_chance": w.get("rain_chance"),
                            "code": w.get("code"), "description": w.get("description"),
                            "note": day.weather_note or ("" if w else "Weather unavailable")},
                "activities": activities,
                "day_total": (budget or {}).get("by_day", {}).get(str(i), 0),
            })

        issues = self.issues + (draft.issues if draft else [])
        assumptions = self.assumptions + (draft.assumptions if draft else [])
        assumptions.append("All prices are estimates made by the LLM, not live quotes.")

        return {
            "run_id": self.run_id,
            "status": status,
            "question": question,
            "error": error,
            "trip": {**self.trip, "country": geo.get("country") or self.trip.get("country"),
                     "lat": geo.get("lat"), "lon": geo.get("lon")},
            "summary": draft.summary if draft else "",
            "days": days,
            "trip_costs": [c.model_dump() for c in draft.trip_costs] if draft else [],
            "budget": {
                "total": budget["total"] if budget else None,
                "limit": self.trip.get("budget"),
                "currency": self.trip.get("currency"),
                "by_category": budget["by_category"] if budget else {},
                "within_budget": budget["within_budget"] if budget else None,
                "percent_used": budget.get("percent_used") if budget else None,
            },
            "revisions": revisions or [],
            "issues": list(dict.fromkeys(issues)),  # dedupe, keep order
            "assumptions": list(dict.fromkeys(assumptions)),
            "places": list(self.places.values()),
            "stats": {
                "models": list(dict.fromkeys(e["data"]["model"] for e in self.events if e["type"] == "llm_call")),
                "llm_calls": sum(e["type"] == "llm_call" for e in self.events),
                "tokens": sum(e["data"]["prompt_tokens"] + e["data"]["completion_tokens"]
                              for e in self.events if e["type"] == "llm_call"),
                "tool_calls": self.tool_calls,
                "recoveries": sum(e["type"] == "recovery" for e in self.events),
                "json_repairs": sum(e["type"] == "llm_repair" for e in self.events),
                "revisions": len(revisions or []),
                "duration_s": round(time.monotonic() - self.started, 1),
            },
        }

    def _final_message(self, result: dict) -> str:
        if result["status"] == "complete":
            b = result["budget"]
            fits = "within budget" if b["within_budget"] else "still over budget"
            return f"Itinerary ready: {len(result['days'])} days, {b['total']:,.0f} of {b['limit']:,.0f} {b['currency']} ({fits})"
        if result["status"] == "needs_clarification":
            return f"Need more info: {result['question']}"
        if result["status"] == "partial":
            return "Stopped early, returning what was gathered."
        return f"Run failed: {result['error']}"

    def _save(self, result: dict) -> None:
        RUNS_DIR.mkdir(exist_ok=True)
        record = {"run_id": self.run_id, "goal": self.goal, "inject_failure": self.inject_failure,
                  "model": MODEL, "result": result, "events": self.events}
        (RUNS_DIR / f"{self.run_id}.json").write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")
