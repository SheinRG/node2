"""FastAPI server: start a run, stream its events with Server-Sent Events, fetch the final result.

    uvicorn main:app --reload --port 8000

Runs are kept in memory while the server is up (no database, on purpose). Every finished run is
also saved to runs/<run_id>.json by the agent, so GET /api/plan/{id} still works after a restart.
"""

import asyncio
import json
import re
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from agent import RUNS_DIR, Agent, new_run_id
from cli import print_event

app = FastAPI(title="TripPilot")


class PlanRequest(BaseModel):
    goal: str = Field(min_length=5, max_length=500)
    inject_failure: Literal["weather_down", "bad_json"] | None = None


class RunState:
    """Events of one run, plus a queue per open SSE connection."""

    def __init__(self):
        self.events: list[dict] = []
        self.result: dict | None = None
        self.subscribers: set[asyncio.Queue] = set()
        self.task: asyncio.Task | None = None  # keep a reference so the task is not garbage collected

    def push(self, event: dict) -> None:
        """The agent's listener. Called synchronously for every event."""
        event = {**event, "seq": len(self.events)}  # lets the browser skip duplicates after a reconnect
        self.events.append(event)
        if event["type"] == "final":
            self.result = event["data"]
        for queue in self.subscribers:
            queue.put_nowait(event)
        print_event(event)  # also log to the server terminal


RUNS: dict[str, RunState] = {}


@app.post("/api/plan")
async def start_plan(req: PlanRequest) -> dict:
    run_id = new_run_id()
    state = RunState()
    RUNS[run_id] = state
    agent = Agent(req.goal, inject_failure=req.inject_failure, listener=state.push, run_id=run_id)
    state.task = asyncio.create_task(agent.run())  # runs in the background; the client follows the stream
    return {"run_id": run_id}


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"


SAMPLES_DIR = Path(__file__).parent.parent / "samples"


def _saved_run(run_id: str) -> dict | None:
    """A finished run from backend/runs/<id>.json, or a committed sample from samples/<name>.json.

    The name check blocks path tricks like "../".
    """
    if not re.fullmatch(r"[A-Za-z0-9_-]+", run_id):
        return None
    for folder in (RUNS_DIR, SAMPLES_DIR):
        saved = folder / f"{run_id}.json"
        if saved.exists():
            return json.loads(saved.read_text(encoding="utf-8"))
    return None


@app.get("/api/plan/{run_id}/stream")
async def stream_plan(run_id: str) -> StreamingResponse:
    state = RUNS.get(run_id)
    if state is None:
        # Not in memory (e.g. the server restarted): replay a saved run from disk, if there is one.
        saved = _saved_run(run_id)
        if saved is None:
            raise HTTPException(404, f"No run '{run_id}'.")
        events = [{**e, "seq": i} for i, e in enumerate(saved["events"])]

        async def replay():
            for event in events:
                yield _sse(event)

        return StreamingResponse(replay(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})

    # Take the backlog and subscribe in the same step (no await in between),
    # so no event can slip through the gap. Late subscribers get the full history first.
    queue: asyncio.Queue = asyncio.Queue()
    backlog = list(state.events)
    state.subscribers.add(queue)

    async def generate():
        try:
            for event in backlog:
                yield _sse(event)
            if state.result is not None:
                return
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=15)
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"  # SSE comment, stops proxies from closing an idle stream
                    continue
                yield _sse(event)
                if event["type"] == "final":
                    return
        finally:
            state.subscribers.discard(queue)

    return StreamingResponse(generate(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.get("/api/plan/{run_id}")
async def get_plan(run_id: str):
    state = RUNS.get(run_id)
    if state is not None:
        if state.result is None:
            return JSONResponse({"run_id": run_id, "status": "running"}, status_code=202)
        return state.result

    saved = _saved_run(run_id)
    if saved is None:
        raise HTTPException(404, f"No run '{run_id}'.")
    return saved["result"]
