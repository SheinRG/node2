// Talks to the FastAPI backend: start a run, then follow its events over Server-Sent Events.

export type FailureMode = 'weather_down' | 'bad_json' | null

export type AgentEvent = {
  seq: number
  type: string
  message: string
  data: any
  timestamp: string
}

export type Place = {
  id?: string
  name: string
  type: string
  lat: number
  lon: number
  category?: string
  notable?: boolean
}

export type Activity = {
  time: string
  name: string
  type: string
  place_id: string | null
  lat: number | null
  lon: number | null
  cost: number
  why: string
}

export type Weather = {
  max: number | null
  min: number | null
  rain_chance: number | null
  code: number | null
  description: string | null
  note: string
}

export type Day = {
  day: number
  date: string | null
  theme: string
  weather: Weather
  activities: Activity[]
  day_total: number
}

export type Revision = {
  round: number
  total_before: number
  total_after: number | null
  changes: { before: string; after: string; reason: string }[]
}

export type Trip = {
  city: string | null
  country: string | null
  days: number
  people: number
  budget: number | null
  currency: string | null
  interests: string[]
  lat?: number | null
  lon?: number | null
}

export type TripResult = {
  run_id: string
  status: 'complete' | 'partial' | 'needs_clarification' | 'error'
  question: string | null
  error: string | null
  trip: Trip
  summary: string
  days: Day[]
  trip_costs: { label: string; category: string; cost: number }[]
  budget: {
    total: number | null
    limit: number | null
    currency: string | null
    by_category: Record<string, number>
    within_budget: boolean | null
    percent_used: number | null
  }
  revisions: Revision[]
  issues: string[]
  assumptions: string[]
  places: Place[]
  stats: {
    models: string[]
    llm_calls: number
    tokens: number
    tool_calls: number
    recoveries: number
    json_repairs: number
    revisions: number
    duration_s: number
  }
}

export async function startRun(goal: string, injectFailure: FailureMode): Promise<string> {
  const res = await fetch('/api/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ goal, inject_failure: injectFailure }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const detail = Array.isArray(body?.detail) ? body.detail[0]?.msg : body?.detail
    throw new Error(detail ?? `The server answered ${res.status}. Is the backend running?`)
  }
  return (await res.json()).run_id
}

/** Follow a run's events. Returns a function that closes the stream. */
export function subscribe(
  runId: string,
  onEvent: (event: AgentEvent) => void,
  onError: (message: string) => void,
): () => void {
  const source = new EventSource(`/api/plan/${runId}/stream`)
  let finished = false

  source.onmessage = (msg) => {
    const event: AgentEvent = JSON.parse(msg.data)
    onEvent(event)
    if (event.type === 'final') {
      finished = true
      source.close() // otherwise EventSource reconnects and replays the whole run
    }
  }
  source.onerror = () => {
    // While the stream is open the browser retries by itself; CLOSED means it gave up.
    if (!finished && source.readyState === EventSource.CLOSED) {
      onError('Lost the connection to the agent. Is the backend still running?')
    }
  }
  return () => source.close()
}
