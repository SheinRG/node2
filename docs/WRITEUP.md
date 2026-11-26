# TripPilot: write-up

*Draft. One page.*

## What it is

TripPilot takes a goal like "3 days in Jaipur for 2 people under ₹25,000, we love food and history"
and returns a day-by-day itinerary with real places, a weather forecast, estimated costs and a
budget check. The agent shows its plan before it acts, calls five tools, recovers when a tool or
the LLM fails, and revises its own plan when the calculator says it is over budget.

## Design decisions

* **A hand-written loop instead of a framework.** The loop is PARSE, PLAN, EXECUTE, BUILD, CHECK,
  REVISE, FINISH in about 450 lines. Every decision point can be read and explained, and every
  step emits an event, which gives the terminal log, the live UI and the saved run file for free.
* **The LLM decides, the code guards.** The LLM picks the tools and arguments, decides how to
  recover from a failed step, chooses places, estimates prices and decides what to cut when over
  budget. The code only enforces limits (12 tool calls, 3 minutes, 2 retries per step, 2 JSON
  repairs, 2 revisions) and validates output.
* **Plan once, with references.** The planner writes all steps up front and can say
  `{"lat": "$1.lat"}` to use step 1's result. That keeps the plan visible before anything runs and
  costs one LLM call instead of one per step.
* **Grounding by ids.** Every place from the tools gets an id (`p1`, `p2`, ...). The itinerary
  must refer to places by id, and an unknown id is sent back to the LLM as a validation error. So
  the LLM cannot invent places, and every map coordinate comes from OpenStreetMap.
* **The LLM never does arithmetic.** Code turns the itinerary into cost items and calls
  `calculate_budget`. The LLM only ever sees the tool's totals.
* **Small prompts.** Tool results go to the LLM as short text lines, not raw JSON. A full run
  costs about 4,000 to 8,000 tokens, which matters on Groq's free tier.

## How failures are handled

* **Tool failures** come back as `{"ok": false, "error": ...}`, never as exceptions. The LLM reads
  the error and chooses retry (with new arguments if useful), skip, or use_fallback, with a reason
  that is shown to the user and saved in `issues`.
* **Bad LLM output** is validated with Pydantic plus extra checks (known place ids, number of
  days). The error goes back to the model. Cut-off JSON gets "write the whole answer again" rather
  than "fix it", because during testing the model "fixed" a truncated plan by closing the brackets
  and silently dropping three of its four steps. A regression test covers this.
* **Real-world failures found while building:** Overpass was down (so `find_places` falls back to
  Nominatim and says so), Groq's daily token cap (so the LLM wrapper switches to a smaller model),
  and CARTO map tiles started requiring a key (switched to Stadia Maps).
* **Two demo faults** (`weather_down`, `bad_json`) are injected only inside the tool and LLM
  wrappers, so the recovery that runs is exactly the normal path.

## Limitations

* Prices are LLM estimates, not live quotes. Totals are exact, but the inputs are guesses.
* No route optimization. The LLM orders stops by intuition, and the day map sometimes shows a
  zigzag (for example Amber Fort in the middle of a city-center day).
* Nominatim, the backup place source, is noisier than Overpass, and food results depend on how
  well a city is mapped in OpenStreetMap.
* The LLM can still be inconsistent within the rules. In one revision it changed "Guesthouse,
  2 nights, ₹2,000" to "Guesthouse, 3 nights, ₹1,500" without explaining why more nights cost less.
  The calculator catches wrong totals, but not wrong reasoning about prices.
* Runs are kept in memory and in JSON files. One server process, no users, no persistence beyond files.

## What I would do with more time

* Add an evaluation script: run 20 to 30 synthetic goals, then score plan validity, budget fit,
  grounding (share of stops with real place ids), recovery success and token cost.
* Add a routing tool (OSRM, free) so the LLM can order stops by real travel time, and a price
  source where one exists (for example public museum fees).
* Let the user edit the plan or pin a place and have the agent re-plan around it.
* Stream the LLM's tokens for the long BUILD step, and cache geocoding and places per city.
