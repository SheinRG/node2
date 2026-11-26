# Sample runs

Three real runs, recorded with the CLI on 26 Nov 2026 against the live APIs and Groq's
`openai/gpt-oss-120b`. Nothing here is edited or invented.

Each run has two files:

* `.txt`: the terminal transcript (plan, every tool call, recoveries, final itinerary).
* `.json`: the full saved run: the goal, every event with timestamps, and the final result JSON.

| Sample | Goal | What it shows | Result |
| --- | --- | --- | --- |
| `01_normal_jaipur` | Plan a 3-day trip to Jaipur for 2 people under ₹25,000. We love food and history. | The normal path: plan, 4 tool steps, draft, calculator check | ₹19,200 of ₹25,000, 5 tool calls, 3 LLM calls, 3,796 tokens, 15.5 s |
| `02_weather_down_lisbon` | 4 days in Lisbon for 2 people under $1500. We like museums and seafood. (`--inject-failure weather_down`) | Injected weather timeout. The LLM reads the error and decides to retry, and the retry works. The planner also chose to convert EUR to USD on its own. | $1,140 of $1,500, 1 recovery, 4,419 tokens, 22.3 s |
| `03_tight_budget_revision` | 3 days in Jaipur for 2 people, total budget ₹7,000. We love history and street food. | Self-correction: the first draft is ₹10,650 (152%), the agent sends the breakdown back, the LLM makes 9 changes, the calculator re-checks | ₹10,650 → ₹6,600 of ₹7,000, 1 revision, 7,940 tokens, 39.6 s |

## Watch them in the UI

With the backend and frontend running (see the main README), open:

* http://localhost:5173/?run=01_normal_jaipur
* http://localhost:5173/?run=02_weather_down_lisbon
* http://localhost:5173/?run=03_tight_budget_revision

The UI replays the saved events through the same code path as a live run, so the plan checklist,
map, budget ring and itinerary all animate. No Groq key or tokens are needed for a replay.

## Record them again

From the `backend` folder (results will differ a little, because the LLM and live data change):

```bash
python cli.py "Plan a 3-day trip to Jaipur for 2 people under ₹25,000. We love food and history."
python cli.py "4 days in Lisbon for 2 people under \$1500. We like museums and seafood." --inject-failure weather_down
python cli.py "3 days in Jaipur for 2 people, total budget ₹7,000. We love history and street food."
```

Each run is saved to `backend/runs/<run_id>.json`.
