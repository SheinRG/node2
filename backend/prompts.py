"""Every prompt the agent sends, in one place.

The prompts describe the task and the JSON shape. They give guidance, but every decision
(what to research, how to recover, what to cut when over budget) is left to the model.
"""

import json

SYSTEM = (
    "You are TripPilot, a careful budget travel planning agent. "
    "You base every claim on the data you are given and you are honest about gaps. "
    "Always reply with a single JSON object and nothing else."
)


def parse_prompt(goal: str) -> str:
    return f"""Turn this travel goal into a trip request.

Goal: \"\"\"{goal}\"\"\"

Return JSON:
{{
  "city": "destination city, or null if not stated",
  "country": "country if stated or obvious, else null",
  "days": 3,
  "people": 1,
  "budget": 25000,
  "currency": "ISO code, or null if no money is mentioned",
  "interests": ["food", "history"],
  "assumptions": ["every default you assumed, e.g. 'Assumed 1 traveller'"],
  "clarification_question": null
}}
Notes:
- budget is the total for the whole group, or null if no budget is stated.
- currency comes from the symbol or words (Rs/₹ -> INR, $ -> USD, € -> EUR, £ -> GBP).
- days: if not stated assume 3. If more than 7 days are asked, use 7. Write either in assumptions.
- people: if not stated assume 1 and say so in assumptions.
- If city or budget is missing, set clarification_question to one short, friendly question asking for it."""


def plan_prompt(trip: dict, catalog: str) -> str:
    return f"""Plan the research for this trip. Right now you only gather data with tools.
After your steps, the agent drafts the itinerary from the results and then checks the total
with calculate_budget automatically, so do not include calculate_budget.

Trip: {json.dumps(trip, ensure_ascii=False)}

Tools:
{catalog}

How to write steps:
- Between 3 and 7 steps, one tool call each, in the order they should run.
- A step can use a field from an earlier step's result with a reference string "$<step id>.<field>",
  for example {{"lat": "$1.lat", "lon": "$1.lon"}}. Only reference fields listed in "->".
- Pick find_places categories that fit the interests. Weather helps choose indoor or outdoor plans.
- If the destination's local currency differs from {trip["currency"]}, a currency conversion of a
  reference amount (for example 100 units of the local currency) helps you price things correctly.
- "why" is one short sentence a traveller would understand.

Return JSON:
{{"approach": "1-2 sentences on your strategy",
  "steps": [{{"id": 1, "tool": "geocode_city", "args": {{"name": "..."}}, "why": "..."}}]}}"""


def recover_prompt(trip: dict, step: dict, error: str, attempt: int, max_retries: int, done: list[str]) -> str:
    done_text = "\n".join(f"- {line}" for line in done) or "- nothing yet"
    return f"""A step of your research plan failed. Decide what to do next.

Trip: {trip["city"]}, {trip["days"]} days, interests {trip["interests"]}
Failed step {step["id"]}: {step["tool"]}({json.dumps(step["args"], ensure_ascii=False)})
Why it was planned: {step["why"]}
Error: {error}
Retries used: {attempt} of {max_retries}

Finished so far:
{done_text}

Options:
- "retry": run it again, with new "args" if that would help (a corrected name, another category,
  plain numbers instead of a "$id.field" reference). Good for timeouts and fixable mistakes.
- "skip": the trip does not really need this data.
- "use_fallback": continue without this data and plan around the gap. Say how in "reason".

Return JSON: {{"action": "retry" | "skip" | "use_fallback", "args": {{...}} or null,
"reason": "one sentence for the traveller explaining your decision"}}"""


ITINERARY_SHAPE = """{"summary": "2-3 sentences",
 "days": [{"day": 1, "theme": "short theme", "weather_note": "how the weather shaped this day",
   "activities": [{"time": "09:00", "name": "...", "place_id": "p1" or null,
     "category": "sightseeing | food | shopping | transport | other", "cost": 0, "why": "one sentence"}]}],
 "trip_costs": [{"label": "Guesthouse (all nights)", "category": "stay | transport | other", "cost": 0}],
 "assumptions": ["..."], "issues": ["..."]}"""


def build_prompt(trip: dict, today: str, data_text: str) -> str:
    return f"""Draft the itinerary using ONLY the data below.

Trip: {json.dumps(trip, ensure_ascii=False)}
Today is {today}. Day 1 of the trip is today, so forecast day N is trip day N.

DATA FROM TOOLS
{data_text}

Rules:
- Exactly {trip["days"]} days with 3 to 5 activities each, times as HH:MM.
- Every sightseeing activity must be a place from the list, given by its place_id. Meals can use a
  food place_id, or place_id null with a general name (e.g. "Street food at a local market").
- Costs are your best realistic estimates in {trip["currency"]} for the whole group of {trip["people"]},
  as plain numbers. Include entry fees (most forts, palaces and museums charge one); truly free places
  cost 0. Do not make prices unrealistically low just to fit the budget.
- Put costs that are not one activity (stay for all {trip["days"] - 1 or 1} nights, local transport) in trip_costs.
- Try to fit {trip["budget"]} {trip["currency"]}. Do not add up totals; the agent checks them with a tool.
- Use the weather: outdoor places on dry days, indoor ones when rain is likely. If weather or other
  data is missing, plan around it and mention it in issues.

Return JSON:
{ITINERARY_SHAPE}"""


def revise_prompt(trip: dict, budget: dict, itinerary_json: str, places_text: str) -> str:
    over = round(budget["total"] - budget["limit"], 2)
    return f"""Your itinerary is over budget. The calculate_budget tool says:
total {budget["total"]} {trip["currency"]}, limit {budget["limit"]}, over by {over}.
By category: {json.dumps(budget["by_category"])}
By day ("trip" = whole-trip costs): {json.dumps(budget["by_day"])}

Current itinerary:
{itinerary_json}

Places you may use (place_id | name | type | category):
{places_text}

Revise the itinerary so it fits the budget while still matching the interests {trip["interests"]}.
You decide what to change: cheaper stay, free places instead of paid ones, cheaper meals, fewer paid
activities, cheaper transport. Keep prices realistic. Keep exactly {trip["days"]} days.
List every change in "changes" as {{"before": "...", "after": "...", "reason": "..."}}.

Return the complete revised itinerary in the same JSON shape, plus "changes":
{ITINERARY_SHAPE[:-1]},
 "changes": [{{"before": "...", "after": "...", "reason": "..."}}]}}"""
