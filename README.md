# TripPilot

A small agentic AI system that plans budget trips. You describe a trip in plain English; the agent
writes a plan, calls live tools, recovers when something fails, checks its own math against your
budget, revises the itinerary if it is over, and returns a structured result (JSON plus a visual
itinerary).

Built for the Agentic AI Engineer Intern take-home (travel planning, Appendix A).

**Project report (PDF, 8 pages, with the pipeline diagram and screenshots): [docs/TripPilot_Report.pdf](docs/TripPilot_Report.pdf)**

![TripPilot: live agent trace](docs/screenshots/2-agent-trace.jpg)

## What it does

| Assignment requirement | How TripPilot does it |
| --- | --- |
| Natural-language goal | "3 days in Jaipur for 2 people under ₹25,000, we love food and history" (CLI or web UI) |
| Visible plan before acting | The LLM writes 3 to 7 steps, each with a tool, arguments and a reason. Shown before any tool runs. |
| At least two tools | Five: `geocode_city`, `get_weather`, `find_places`, `convert_currency`, `calculate_budget` |
| Recover from failures | The LLM decides to retry, skip or continue without the data. Broken LLM JSON is sent back for repair. Over budget triggers a revision loop. |
| Structured output | Final JSON (trip, days, activities, weather, costs, budget, revisions, issues, assumptions), a terminal view and a web view |

All data comes from free public APIs at run time (Open-Meteo, OpenStreetMap, Frankfurter). The
only key you need is a free Groq API key for the LLM. Prices are LLM estimates; the totals are
computed by the calculator tool, never by the LLM.

## Prerequisites

* Python 3.11 or newer (tested on 3.14)
* Node.js 20.19 or newer (tested on 20.20)
* A free Groq API key: https://console.groq.com/keys

## Setup

### Windows (PowerShell)

```powershell
# backend
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env        # then open .env and paste your GROQ_API_KEY

# frontend (in a second terminal)
cd frontend
npm install
```

### Linux / macOS

```bash
# backend
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # then open .env and paste your GROQ_API_KEY

# frontend (in a second terminal)
cd frontend
npm install
```

## Run

### Web app

Start the backend, then the frontend, then open http://localhost:5173.

```powershell
# Windows, terminal 1
cd backend
.venv\Scripts\python -m uvicorn main:app --port 8000

# Windows, terminal 2
cd frontend
npm run dev
```

```bash
# Linux / macOS, terminal 1 (venv activated)
cd backend
uvicorn main:app --port 8000

# Linux / macOS, terminal 2
cd frontend
npm run dev
```

**Port 8000 already in use?** Start the backend on another port and tell the frontend where it is:

```powershell
.venv\Scripts\python -m uvicorn main:app --port 8001     # terminal 1
$env:BACKEND_URL="http://127.0.0.1:8001"; npm run dev     # terminal 2 (PowerShell)
```

```bash
BACKEND_URL=http://127.0.0.1:8001 npm run dev             # terminal 2 (Linux / macOS)
```

### CLI

```powershell
cd backend
.venv\Scripts\python cli.py "Plan a 3-day trip to Jaipur for 2 people under ₹25,000. We love food and history."
```

On Linux / macOS use `python cli.py "..."` with the venv activated. The CLI prints every event in
color, then the itinerary, and saves the full run to `backend/runs/<run_id>.json`.

## Trigger a failure on purpose

```powershell
.venv\Scripts\python cli.py '4 days in Lisbon for 2 people under $1500. We like museums and seafood.' --inject-failure weather_down
.venv\Scripts\python cli.py "2 days in Udaipur for 2 people under ₹15,000, we like lakes and palaces." --inject-failure bad_json
```

Use single quotes for goals with a `$` in PowerShell: inside double quotes PowerShell reads `$1500`
as a variable and drops it. In bash, write `\$1500` or use single quotes.

In the web app, use the "Simulate a failure" dropdown under the goal box.

* `weather_down`: the first weather call times out. Watch the LLM decide what to do about it.
* `bad_json`: the LLM's first plan is cut in half. Watch `ask_json` get it repaired.
* For the budget self-correction, use a tight budget, e.g.
  `3 days in Jaipur for 2 people, total budget ₹7,000. We love history and street food.`

## Replay a run without using tokens

Open `http://localhost:5173/?run=<run_id>` to replay any saved run from `backend/runs/`, or one of
the committed samples:

* http://localhost:5173/?run=01_normal_jaipur
* http://localhost:5173/?run=02_weather_down_lisbon
* http://localhost:5173/?run=03_tight_budget_revision

See [samples/README.md](samples/README.md) for what each sample shows.

## Tests

```powershell
cd backend
.venv\Scripts\python -m pytest -q
```

Seven offline tests (no network, no tokens; the LLM and network tools are faked): budget math,
bad cost items, JSON repair, giving up after two repairs, over budget triggering a revision,
`weather_down` recovered through the LLM's decision, and an invented place id being rejected.

`python check_tools.py` calls every tool once against the live APIs, including the error cases.

## API

| Method and path | What it does |
| --- | --- |
| `POST /api/plan` with `{"goal": "...", "inject_failure": null}` | Starts a run in the background, returns `{"run_id": "..."}` |
| `GET /api/plan/{run_id}/stream` | Server-Sent Events: every agent event, then `final` |
| `GET /api/plan/{run_id}` | The final result JSON (202 while still running) |

## Configuration (`backend/.env`)

| Variable | Default | Notes |
| --- | --- | --- |
| `GROQ_API_KEY` | none | Required |
| `LLM_MODEL` | `openai/gpt-oss-120b` | `llama-3.3-70b-versatile` was removed from Groq; this is the current equivalent |
| `LLM_FALLBACK_MODEL` | `openai/gpt-oss-20b` | Used automatically if the main model hits Groq's free daily token cap |

## Project structure

```
backend/
  agent.py         the agent loop and its guardrails
  llm.py           Groq client, ask_json (JSON mode + Pydantic + repair), rate limits, model fallback
  prompts.py       every prompt in one place
  models.py        Pydantic models for everything the LLM returns
  tools.py         the 5 tools and run_tool()
  faults.py        demo failure injection (weather_down, bad_json)
  main.py          FastAPI: 3 routes + SSE
  cli.py           command line interface
  check_tools.py   live smoke test of all tools
  tests/           offline tests
frontend/src/
  App.tsx          screens: hero, live agent view, itinerary
  api.ts           start a run, follow the SSE stream
  useRun.ts        reducer that turns events into UI state
  lib/             motion presets, formatting
  components/      Hero, PaperPlane, PlanChecklist, LiveMap, ActivityFeed, BudgetRing,
                   Itinerary, DayCard, WeatherIcon, BudgetBars, BoardingPass, ...
docs/
  architecture.md  diagrams of the loop and the components
  ASSUMPTIONS.md   data sources, assumptions, simulated failures
  WRITEUP.md       design decisions, limitations, next steps
  TripPilot_Report.pdf  the project report; source in docs/report/report.html
  screenshots/     screenshots of the app
samples/           3 real run transcripts and their full JSON logs
```

## Troubleshooting

* **"Groq's daily free token limit is used up"**: each model has 200,000 free tokens per day and a
  run uses about 4,000 to 8,000. The agent already falls back to a second model; otherwise wait or
  set other models in `.env`.
* **Places are slow the first time**: the public Overpass server is often overloaded. The tool
  waits up to 15 s, then uses Nominatim and skips Overpass for 5 minutes. The result says which
  source it used.
* **Map is blank on a deployed domain**: the dark map tiles (Stadia Maps) are free without a key on
  `localhost` only. See [docs/ASSUMPTIONS.md](docs/ASSUMPTIONS.md).
