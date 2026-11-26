# Architecture

TripPilot is one hand-written agent loop (`backend/agent.py`) with two front doors: a CLI and a
FastAPI server that streams events to a React app. There is no agent framework.

## Control flow

```mermaid
flowchart TD
    G([User goal in plain English]) --> PARSE

    PARSE["PARSE<br/>LLM turns the goal into a TripRequest<br/>(city, days, people, budget, currency, interests)"]
    PARSE -->|city, budget or currency missing| ASK([needs_clarification:<br/>one question, run stops])
    PARSE --> PLAN

    PLAN["PLAN<br/>LLM writes 3 to 7 steps:<br/>{id, tool, args, why}<br/>args may reference earlier results, e.g. $1.lat"]
    PLAN --> NEXT

    NEXT{Next step?}
    NEXT -->|yes| CALL["Call the tool<br/>(references filled in from earlier results)"]
    CALL -->|ok| NEXT
    CALL -->|error| DECIDE["LLM decides how to recover:<br/>retry (maybe with new args),<br/>skip, or use_fallback"]
    DECIDE -->|retry, at most 2 per step| CALL
    DECIDE -->|skip / use_fallback:<br/>reason saved in issues| NEXT
    NEXT -->|done, or tool-call / time limit hit| BUILD

    BUILD["BUILD<br/>LLM drafts the itinerary from tool results only.<br/>Every sightseeing stop must use a real place_id."]
    BUILD --> CHECK

    CHECK["CHECK<br/>code sends every cost to the calculate_budget tool"]
    CHECK -->|over budget, at most 2 rounds| REVISE["REVISE<br/>LLM gets the per-category and per-day breakdown<br/>and decides what to change"]
    REVISE --> CHECK
    CHECK -->|within budget, or rounds used up| FINISH

    FINISH([FINISH<br/>final JSON, saved to runs/run_id.json<br/>with the full event log])
```

## Components

```mermaid
flowchart LR
    subgraph Clients
        CLI["cli.py<br/>colored terminal log"]
        UI["React app<br/>plan, live map, log, budget ring, itinerary"]
    end

    subgraph Backend["Backend (Python)"]
        API["main.py<br/>POST /api/plan<br/>GET /api/plan/id/stream (SSE)<br/>GET /api/plan/id"]
        AGENT["agent.py<br/>the loop + guardrails"]
        LLM["llm.py<br/>ask_json: JSON mode, Pydantic validation,<br/>repair loop, 429 handling, model fallback"]
        PROMPTS["prompts.py"]
        MODELS["models.py<br/>Pydantic schemas"]
        TOOLS["tools.py<br/>5 tools + run_tool()"]
        FAULTS["faults.py<br/>demo failure injection"]
    end

    subgraph Free["Free public APIs (no keys)"]
        GROQ["Groq<br/>gpt-oss-120b, fallback gpt-oss-20b"]
        OM["Open-Meteo<br/>geocoding + forecast"]
        OSM["Overpass, with Nominatim as backup<br/>(OpenStreetMap places)"]
        FX["Frankfurter<br/>ECB exchange rates"]
    end

    UI -->|start run, then follow SSE| API
    CLI --> AGENT
    API --> AGENT
    AGENT --> LLM
    AGENT --> TOOLS
    AGENT --> PROMPTS
    LLM --> MODELS
    LLM --> GROQ
    TOOLS --> OM
    TOOLS --> OSM
    TOOLS --> FX
    FAULTS -.->|hooks inside| LLM
    FAULTS -.->|hooks inside| TOOLS
```

## Who decides what

| Decision | Made by |
| --- | --- |
| What the user wants, defaults for missing details | LLM (PARSE) |
| Which tools to call, in what order, with which arguments | LLM (PLAN) |
| What to do when a tool fails | LLM (recovery decision) |
| Which places to visit, when, and the estimated cost of each | LLM (BUILD) |
| What to cut when over budget | LLM (REVISE) |
| Adding up costs | `calculate_budget` tool, never the LLM |
| Limits: 12 tool calls, 3 minutes, 2 retries per step, 2 JSON repairs, 2 revisions | Code (guardrails) |
| Checking LLM output: JSON schema, known place ids, number of days | Code (validation, errors go back to the LLM) |

## Events

Every step emits a small event: `{type, message, data, timestamp}`. The CLI prints them, the
server streams them over SSE (each with a `seq` number so the browser can skip duplicates after a
reconnect), and the agent saves all of them to `runs/<run_id>.json`. Main types: `parsed`, `plan`,
`step_start`, `step_result`, `recovery`, `fault_injected`, `llm_repair`, `llm_call` (token usage),
`model_switch`, `draft`, `budget_check`, `over_budget`, `revised`, `final`.
