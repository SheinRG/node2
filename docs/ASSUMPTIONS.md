# Assumptions, data sources and simulated failures

The assignment gives no dataset. Everything TripPilot shows comes from live free APIs at the
moment of the run, except prices, which are estimated by the LLM. This file lists every assumption.

## Prices are estimates

There is no free, keyless API for live hotel, restaurant or ticket prices. So:

* The LLM estimates every cost (entry fees, meals, stay, local transport) from its general knowledge,
  in the user's budget currency, for the whole group.
* The LLM never adds numbers up. The code sends every cost to the `calculate_budget` tool, and only
  the tool's totals are shown and compared with the budget.
* The UI says "costs are estimates" next to the itinerary and under the budget breakdown, and every
  final result lists "All prices are estimates made by the LLM, not live quotes." in `assumptions`.

## Free APIs used (no API keys)

| Tool | Source | Notes |
| --- | --- | --- |
| `geocode_city` | Open-Meteo Geocoding | Accepts "City" or "City, Country". With a country hint it prefers a match in that country. |
| `get_weather` | Open-Meteo Forecast | Up to 16 days ahead. Daily max/min, rain chance, WMO weather code. |
| `find_places` | OpenStreetMap via Overpass, backup Nominatim | Named places within 10 km, most notable first (a Wikipedia/Wikidata link counts as notable). |
| `convert_currency` | Frankfurter (European Central Bank rates) | About 30 major currencies. INR is supported. Unknown codes return the list of supported ones. |
| `calculate_budget` | Plain Python | Totals per category and per day, and whether the total fits the limit. |
| Map tiles | Stadia Maps "Alidade Smooth Dark" | Free without a key on `localhost`. CARTO Dark Matter (the first choice) now requires a key. Deploying on a real domain would need a free Stadia key. |
| LLM | Groq, `openai/gpt-oss-120b` | `llama-3.3-70b-versatile` was removed from Groq, so this is the current equivalent. Needs a free Groq key. |

## Trip assumptions

* The trip starts today, so forecast day N is trip day N. Days beyond the 16-day forecast have no weather.
* Trips are capped at 7 days to keep prompts small. A longer request is planned as 7 days and the
  cap is written in `assumptions`.
* If the goal does not say how many days or people, the LLM assumes 3 days and 1 person and says so.
* If the city, the budget or the currency is missing, the agent asks one question and stops.
* A trip of N days needs N - 1 nights of stay (this is a hint in the prompt, not a rule).
* Places are searched within 10 km of the city center. Amber Fort in Jaipur is about 10 km out, which
  is why the radius is not smaller.

## Reliability assumptions (found while building)

* **Overpass is often down or overloaded.** During development the main server returned 502 and
  public mirrors timed out. `find_places` therefore falls back to Nominatim and marks the result
  with `"source": "nominatim"` and a note, so the fallback is visible. After one Overpass failure
  it skips Overpass for 5 minutes instead of waiting 15 seconds on every call. Nominatim results
  are a bit noisier (it is a search engine, not a database query), so they are filtered by OSM class.
* **Groq's free tier has a daily token cap** (200,000 tokens per model per day). A normal run uses
  about 4,000 to 8,000 tokens. When a model hits its cap, `llm.py` switches to
  `LLM_FALLBACK_MODEL` (default `openai/gpt-oss-20b`) and emits a `model_switch` event.

## Simulated failures (and why)

Set with `--inject-failure` in the CLI or the "Simulate a failure" dropdown in the UI.

| Mode | What breaks | Why this one | Expected recovery |
| --- | --- | --- | --- |
| `weather_down` | The first `get_weather` call returns "Weather API timed out after 10s" | Timeouts are the most common real API failure | The LLM reads the error and decides: retry, or continue without weather and plan indoor options. Its reason is shown. |
| `bad_json` | The first PLAN answer from the LLM is cut in half | LLMs sometimes return truncated or broken JSON | `ask_json` sends the parse error back and asks for the whole answer again. |

Rules for the injection:

* Faults fire only inside `run_tool()` and `ask_json()`, once per run, and emit a `fault_injected`
  event so they are clearly labeled in every log.
* The recovery is the normal code path. There is no `if fault: ...` anywhere in the agent.
* The over-budget revision loop is a natural self-correction, not an injected one. A tight budget
  (for example ₹7,000 for 3 days in Jaipur for 2) usually triggers it.

## Other simplifications on purpose

* Runs live in memory while the server is up and are saved as JSON files in `backend/runs/`.
  No database, no auth, no queue.
* One process, one agent run per request, no caching beyond the 5-minute Overpass skip.
