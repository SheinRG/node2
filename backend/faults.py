"""Deliberate failure injection, so the demo can show the agent recovering.

Modes:
  weather_down  the first get_weather call fails with a timeout
  bad_json      the first PLAN answer from the LLM is cut in half, so it is broken JSON

The faults are injected inside run_tool() and ask_json() only. The agent's recovery is its
normal code path (ask the LLM what to do / repair the JSON), with no special cases.

The active mode is stored in a ContextVar, so every run (asyncio task) has its own state and
two runs on the server at the same time cannot trigger each other's faults.
"""

import asyncio
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Callable

MODES = ("weather_down", "bad_json")

_state: ContextVar[dict | None] = ContextVar("fault_state", default=None)


@contextmanager
def activate(mode: str | None, emit: Callable[[str, str, dict | None], None]):
    """Turn on a failure mode for everything that runs inside this block."""
    if mode and mode not in MODES:
        raise ValueError(f"Unknown failure mode '{mode}'. Use one of: {', '.join(MODES)}.")
    token = _state.set({"mode": mode, "fired": False, "emit": emit} if mode else None)
    try:
        yield
    finally:
        _state.reset(token)


def _should_fire(mode: str) -> dict | None:
    s = _state.get()
    if s and s["mode"] == mode and not s["fired"]:
        s["fired"] = True  # each fault fires once per run
        return s
    return None


async def tool_fault(tool: str) -> dict | None:
    """Called by run_tool(). Returns a fake failure, or None to run the real tool."""
    if tool == "get_weather" and (s := _should_fire("weather_down")):
        s["emit"]("fault_injected", "Injected failure: the weather API will time out (weather_down)",
                  {"mode": "weather_down", "tool": tool})
        await asyncio.sleep(1.5)  # look like a slow call, not an instant error
        return {"ok": False, "error": "Weather API timed out after 10s."}
    return None


def corrupt_llm_output(label: str, text: str) -> str:
    """Called by ask_json() on every LLM answer. Breaks the first plan answer in bad_json mode."""
    if label == "plan" and (s := _should_fire("bad_json")):
        s["emit"]("fault_injected", "Injected failure: the plan JSON from the LLM is cut in half (bad_json)",
                  {"mode": "bad_json", "label": label})
        return text[: len(text) // 2]
    return text
