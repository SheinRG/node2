"""Pydantic models for every JSON object the LLM must return.

If the LLM's JSON does not match these, ask_json() sends the validation error back
and asks the model to fix it. That is the main guardrail against bad LLM output.
"""

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


# ---------- 1. PARSE: goal -> trip request ----------

class TripRequest(BaseModel):
    city: str | None = None
    country: str | None = None
    days: int = Field(ge=1, le=7)
    people: int = Field(ge=1, le=20)
    budget: float | None = Field(default=None, gt=0)
    currency: str | None = Field(default=None, min_length=3, max_length=3)  # null when no money is mentioned
    interests: list[str] = []
    assumptions: list[str] = []
    clarification_question: str | None = None

    @field_validator("currency")
    @classmethod
    def upper(cls, v: str | None) -> str | None:
        return v.upper() if v else None


# ---------- 2. PLAN: list of tool calls ----------

# calculate_budget is not here on purpose: the agent always runs it itself after drafting the itinerary.
PlannableTool = Literal["geocode_city", "get_weather", "find_places", "convert_currency"]


class PlanStep(BaseModel):
    id: int
    tool: PlannableTool
    args: dict[str, Any]
    why: str


class Plan(BaseModel):
    approach: str
    steps: list[PlanStep] = Field(min_length=3, max_length=7)  # matches what the plan prompt asks for


# ---------- 3. EXECUTE: what to do when a step fails ----------

class RecoveryDecision(BaseModel):
    action: Literal["retry", "skip", "use_fallback"]
    args: dict[str, Any] | None = None  # new args when retrying
    reason: str


# ---------- 4. BUILD / 5. REVISE: the itinerary ----------

class Activity(BaseModel):
    time: str
    name: str
    place_id: str | None = None  # must point at a place returned by find_places
    category: str = "sightseeing"
    cost: float = Field(ge=0)
    why: str = ""

    @field_validator("place_id", mode="before")
    @classmethod
    def empty_is_none(cls, v):
        # LLMs sometimes write "" or "null" instead of null
        return None if v in ("", "null", "none", "None") else v


class DayPlan(BaseModel):
    day: int
    theme: str
    weather_note: str = ""
    activities: list[Activity] = Field(min_length=1)


class TripCost(BaseModel):
    """Costs that do not belong to one activity, like the hotel for all nights."""
    label: str
    category: str
    cost: float = Field(ge=0)


class ItineraryDraft(BaseModel):
    summary: str
    days: list[DayPlan] = Field(min_length=1)
    trip_costs: list[TripCost] = []
    assumptions: list[str] = []
    issues: list[str] = []


class Change(BaseModel):
    before: str
    after: str
    reason: str


class RevisedItinerary(ItineraryDraft):
    changes: list[Change] = Field(min_length=1)
