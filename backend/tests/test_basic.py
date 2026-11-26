"""Small offline tests. No network and no Groq tokens: the LLM and the network tools are faked.

Run from the backend folder:  python -m pytest -q
"""

import asyncio
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import agent  # noqa: E402
import llm  # noqa: E402
import tools  # noqa: E402
from models import TripRequest  # noqa: E402


# ---------------------------------------------------------------- fakes

class FakeLLM:
    """Replaces llm.complete(). Returns canned answers per call label ("parse", "plan", ...), in order."""

    def __init__(self, answers: dict[str, list]):
        self.answers = {k: list(v) for k, v in answers.items()}
        self.calls: list[str] = []

    async def __call__(self, messages, max_tokens, label, emit=None):
        self.calls.append(label)
        self.last_messages = messages
        answer = self.answers[label].pop(0)
        return answer if isinstance(answer, str) else json.dumps(answer)


async def fake_geocode(name):
    return tools.ok({"name": "Jaipur", "country": "India", "region": "Rajasthan", "lat": 26.9, "lon": 75.8,
                     "timezone": "Asia/Kolkata", "population": 1})


async def fake_weather(lat, lon, days=3):
    return tools.ok({"unit": "celsius", "forecast": [
        {"day": i, "date": f"2026-01-0{i}", "max": 25, "min": 14, "rain_chance": 0, "code": 0,
         "description": "clear sky"} for i in range(1, days + 1)]})


async def fake_places(lat, lon, category):
    return tools.ok({"category": category, "source": "fake", "count": 2, "places": [
        {"name": "Amber Fort", "type": "fort", "lat": 26.98, "lon": 75.85, "distance_km": 9, "notable": True},
        {"name": "Hawa Mahal", "type": "attraction", "lat": 26.92, "lon": 75.82, "distance_km": 4, "notable": True},
    ]})


@pytest.fixture
def offline(monkeypatch, tmp_path):
    """Fake the network tools (run_tool and calculate_budget stay real) and save runs to a temp folder."""
    monkeypatch.setitem(tools.TOOLS["geocode_city"], "fn", fake_geocode)
    monkeypatch.setitem(tools.TOOLS["get_weather"], "fn", fake_weather)
    monkeypatch.setitem(tools.TOOLS["find_places"], "fn", fake_places)
    monkeypatch.setattr(agent, "RUNS_DIR", tmp_path)


TRIP = {"city": "Jaipur", "country": "India", "days": 1, "people": 2, "budget": 5000, "currency": "INR",
        "interests": ["history"], "assumptions": [], "clarification_question": None}

PLAN = {"approach": "Find the city, then weather and places.", "steps": [
    {"id": 1, "tool": "geocode_city", "args": {"name": "Jaipur"}, "why": "coordinates"},
    {"id": 2, "tool": "get_weather", "args": {"lat": "$1.lat", "lon": "$1.lon", "days": 1}, "why": "weather"},
    {"id": 3, "tool": "find_places", "args": {"lat": "$1.lat", "lon": "$1.lon", "category": "history"}, "why": "sights"},
]}


def itinerary(stay_cost: float, changes: list | None = None) -> dict:
    out = {
        "summary": "One day of forts.",
        "days": [{"day": 1, "theme": "Forts", "weather_note": "Sunny", "activities": [
            {"time": "09:00", "name": "Amber Fort", "place_id": "p1", "category": "sightseeing", "cost": 1000, "why": "History"},
            {"time": "13:00", "name": "Lunch", "place_id": None, "category": "food", "cost": 600, "why": "Food"},
        ]}],
        "trip_costs": [{"label": "Hotel", "category": "stay", "cost": stay_cost}],
    }
    if changes is not None:
        out["changes"] = changes
    return out


# ---------------------------------------------------------------- tests

def test_calculate_budget_totals():
    items = [
        {"label": "Hotel", "category": "stay", "cost": 3000},
        {"label": "Fort", "category": "sightseeing", "cost": 500, "day": 1},
        {"label": "Lunch", "category": "food", "cost": "400", "day": 1},  # numeric strings are accepted
    ]
    r = asyncio.run(tools.calculate_budget(items, limit=3500))
    assert r["ok"]
    d = r["data"]
    assert d["total"] == 3900
    assert d["by_category"] == {"stay": 3000, "sightseeing": 500, "food": 400}
    assert d["by_day"] == {"trip": 3000, "1": 900}
    assert d["within_budget"] is False and d["remaining"] == -400


def test_calculate_budget_rejects_bad_items():
    r = asyncio.run(tools.calculate_budget([{"label": "x", "cost": "lots"}]))
    assert not r["ok"] and "non-numeric" in r["error"]
    assert not asyncio.run(tools.calculate_budget([]))["ok"]


def test_ask_json_repairs_broken_json(monkeypatch):
    fake = FakeLLM({"parse": ['{"city": "Jaipur", "days": ', TRIP]})  # first answer is cut off
    monkeypatch.setattr(llm, "complete", fake)
    events = []
    result = asyncio.run(llm.ask_json("sys", "user", TripRequest, label="parse",
                                      emit=lambda t, m, d=None: events.append(t)))
    assert result.city == "Jaipur"
    assert fake.calls == ["parse", "parse"]
    assert events == ["llm_repair"]
    # cut-off JSON must be regenerated, not patched (patching silently dropped plan steps in a real run)
    assert "whole answer again" in fake.last_messages[-1]["content"]


def test_ask_json_gives_up_after_two_repairs(monkeypatch):
    monkeypatch.setattr(llm, "complete", FakeLLM({"parse": ["not json"] * 3}))
    with pytest.raises(llm.LLMError):
        asyncio.run(llm.ask_json("sys", "user", TripRequest, label="parse"))


def test_over_budget_triggers_revision(monkeypatch, offline):
    change = [{"before": "Hotel 5000", "after": "Hostel 1500", "reason": "Cheaper stay"}]
    fake = FakeLLM({
        "parse": [TRIP],
        "plan": [PLAN],
        "build": [itinerary(stay_cost=5000)],                   # total 6600 > 5000
        "revise-1": [itinerary(stay_cost=1500, changes=change)],  # total 3100 <= 5000
    })
    monkeypatch.setattr(llm, "complete", fake)

    result = asyncio.run(agent.Agent("1 day in Jaipur under 5000").run())

    assert result["status"] == "complete"
    assert result["budget"]["within_budget"] is True
    assert result["budget"]["total"] == 3100
    assert result["revisions"][0]["total_before"] == 6600
    assert result["revisions"][0]["total_after"] == 3100
    assert result["days"][0]["activities"][0]["lat"] == 26.98  # coordinates come from the tool, not the LLM


def test_weather_fault_is_recovered_by_llm_decision(monkeypatch, offline):
    fake = FakeLLM({
        "parse": [TRIP],
        "plan": [PLAN],
        "recover": [{"action": "retry", "args": None, "reason": "Timeouts are often temporary."}],
        "build": [itinerary(stay_cost=1000)],
    })
    monkeypatch.setattr(llm, "complete", fake)
    a = agent.Agent("1 day in Jaipur under 5000", inject_failure="weather_down")
    result = asyncio.run(a.run())

    kinds = [e["type"] for e in a.events]
    assert "fault_injected" in kinds and "recovery" in kinds
    weather = [e for e in a.events if e["type"] == "step_result" and e["data"]["tool"] == "get_weather"]
    assert [w["data"]["ok"] for w in weather] == [False, True]  # failed once, the retry worked
    assert result["days"][0]["weather"]["max"] == 25


def test_unknown_place_id_is_sent_back_for_repair(monkeypatch, offline):
    bad = itinerary(stay_cost=1000)
    bad["days"][0]["activities"][0]["place_id"] = "p99"  # a place the tools never returned
    fake = FakeLLM({"parse": [TRIP], "plan": [PLAN], "build": [bad, itinerary(stay_cost=1000)]})
    monkeypatch.setattr(llm, "complete", fake)
    a = agent.Agent("1 day in Jaipur under 5000")
    result = asyncio.run(a.run())

    repair = next(e for e in a.events if e["type"] == "llm_repair")
    assert "p99" in repair["data"]["error"]
    assert result["status"] == "complete"
