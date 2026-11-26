// Holds one agent run. Every SSE event goes through `applyEvent`, a pure reducer that turns the
// event stream into what the UI shows: checklist steps, map places, budget ring, final result.
import { useCallback, useEffect, useReducer } from 'react'
import { startRun, subscribe } from './api'
import type { AgentEvent, FailureMode, Place, Trip, TripResult } from './api'

export type StepStatus = 'waiting' | 'running' | 'retrying' | 'done' | 'recovered' | 'failed' | 'skipped' | 'over'

export type ChecklistItem = {
  id: string
  tool: string
  label: string
  why?: string
  status: StepStatus
  note?: string
  isPlanStep: boolean
}

export type BudgetSnapshot = { label: string; total: number; limit: number; within: boolean }

export type RunState = {
  phase: 'idle' | 'running' | 'done' | 'error'
  runId: string | null
  goal: string
  failure: FailureMode
  events: AgentEvent[]
  phaseLabel: string
  trip: Trip | null
  approach: string
  items: ChecklistItem[]
  center: { lat: number; lon: number; name: string } | null
  places: Place[]
  budgets: BudgetSnapshot[]
  revising: boolean
  result: TripResult | null
  error: string | null
}

const initial: RunState = {
  phase: 'idle',
  runId: null,
  goal: '',
  failure: null,
  events: [],
  phaseLabel: '',
  trip: null,
  approach: '',
  items: [],
  center: null,
  places: [],
  budgets: [],
  revising: false,
  result: null,
  error: null,
}

type Action =
  | { type: 'start'; goal: string; failure: FailureMode }
  | { type: 'started'; runId: string }
  | { type: 'replay'; runId: string }
  | { type: 'event'; event: AgentEvent }
  | { type: 'error'; message: string }
  | { type: 'reset' }

function stepLabel(tool: string, args: Record<string, any>): string {
  switch (tool) {
    case 'geocode_city':
      return `Locate ${args.name}`
    case 'get_weather':
      return `Check the ${args.days}-day forecast`
    case 'find_places':
      return `Find ${args.category} places`
    case 'convert_currency':
      return `Convert ${args.from_currency} to ${args.to_currency}`
    default:
      return tool
  }
}

function updateItem(items: ChecklistItem[], id: string, patch: Partial<ChecklistItem>): ChecklistItem[] {
  return items.map((it) => (it.id === id ? { ...it, ...patch } : it))
}

function applyEvent(state: RunState, event: AgentEvent): RunState {
  // EventSource can reconnect and replay; skip anything we have already seen.
  if (state.events.length && event.seq <= state.events[state.events.length - 1].seq) return state
  const s: RunState = { ...state, events: [...state.events, event] }
  const d = event.data

  switch (event.type) {
    case 'run_started': // only needed when replaying a saved run, where the goal is not known yet
      s.goal = d.goal
      s.failure = d.inject_failure
      break

    case 'phase':
      s.phaseLabel = event.message
      if (d.phase === 'build') {
        s.items = [...s.items, { id: 'draft', tool: 'llm', label: 'Draft the itinerary', status: 'running', isPlanStep: false }]
      }
      break

    case 'parsed':
      s.trip = d.trip
      break

    case 'plan':
      s.approach = event.message
      s.items = d.steps.map((step: any) => ({
        id: String(step.id),
        tool: step.tool,
        label: stepLabel(step.tool, step.args),
        why: step.why,
        status: 'waiting',
        isPlanStep: true,
      }))
      break

    case 'step_start': {
      const id = String(d.step_id)
      if (s.items.some((it) => it.id === id)) {
        s.items = updateItem(s.items, id, { status: d.attempt > 0 ? 'retrying' : 'running' })
      } else {
        // budget checks are not in the LLM's plan; they appear as the agent runs them
        const label = id === 'check-0' ? 'Add up costs with the calculator' : 'Re-check the budget'
        s.items = [...s.items, { id, tool: d.tool, label, why: d.why, status: 'running', isPlanStep: false }]
      }
      break
    }

    case 'step_result': {
      const id = String(d.step_id)
      const status: StepStatus = d.ok ? (d.attempt > 0 ? 'recovered' : 'done') : 'failed'
      s.items = updateItem(s.items, id, { status })
      if (d.ok && d.tool === 'geocode_city') {
        s.center = { lat: d.result.lat, lon: d.result.lon, name: d.result.name }
      }
      if (d.ok && d.tool === 'find_places') {
        const known = new Set(s.places.map((p) => p.name))
        const fresh = (d.result.places as Place[])
          .filter((p) => !known.has(p.name))
          .map((p) => ({ ...p, category: d.result.category }))
        s.places = [...s.places, ...fresh]
      }
      break
    }

    case 'recovery':
      s.items = updateItem(s.items, String(d.step_id), {
        note: `${d.action.replace('_', ' ')}: ${d.reason}`,
        ...(d.action !== 'retry' ? { status: 'skipped' as StepStatus } : {}),
      })
      break

    case 'draft':
      s.items = updateItem(s.items, 'draft', { status: 'done', note: event.message })
      break

    case 'budget_check':
      s.budgets = [
        ...s.budgets,
        { label: d.round === 0 ? 'Draft' : `Revision ${d.round}`, total: d.total, limit: d.limit, within: d.within_budget },
      ]
      s.revising = false
      if (!d.within_budget) s.items = updateItem(s.items, `check-${d.round}`, { status: 'over', note: event.message })
      break

    case 'over_budget': {
      const round = s.items.filter((it) => it.id.startsWith('revise-')).length + 1
      s.revising = true
      s.items = [
        ...s.items,
        { id: `revise-${round}`, tool: 'revise', label: `Revise to fit the budget`, status: 'running', isPlanStep: false },
      ]
      break
    }

    case 'revised':
      s.items = updateItem(s.items, `revise-${d.round}`, { status: 'done', note: `${d.changes.length} changes made` })
      break

    case 'final':
      s.result = d
      s.phase = 'done'
      s.revising = false
      s.error = d.status === 'error' ? d.error : null
      // anything still spinning when the run ended (time or call limit) did not finish
      s.items = s.items.map((it) =>
        it.status === 'running' || it.status === 'waiting' || it.status === 'retrying' ? { ...it, status: 'skipped' } : it,
      )
      break
  }
  return s
}

function reducer(state: RunState, action: Action): RunState {
  switch (action.type) {
    case 'start':
      return { ...initial, phase: 'running', goal: action.goal, failure: action.failure, phaseLabel: 'Starting the agent' }
    case 'started':
      return { ...state, runId: action.runId }
    case 'replay':
      return { ...initial, phase: 'running', runId: action.runId, phaseLabel: 'Replaying a saved run' }
    case 'event':
      return applyEvent(state, action.event)
    case 'error':
      return { ...state, phase: 'error', error: action.message }
    case 'reset':
      return initial
  }
}

/** Open /?run=<run_id> to replay a finished run (from memory or from backend/runs/) without new LLM calls. */
function replayFromUrl(): RunState {
  const runId = new URLSearchParams(window.location.search).get('run')
  return runId ? reducer(initial, { type: 'replay', runId }) : initial
}

export function useRun() {
  const [state, dispatch] = useReducer(reducer, undefined, replayFromUrl)

  useEffect(() => {
    if (!state.runId) return
    return subscribe(
      state.runId,
      (event) => dispatch({ type: 'event', event }),
      (message) => dispatch({ type: 'error', message }),
    )
  }, [state.runId])

  const start = useCallback(async (goal: string, failure: FailureMode) => {
    dispatch({ type: 'start', goal, failure })
    try {
      dispatch({ type: 'started', runId: await startRun(goal, failure) })
    } catch (e) {
      dispatch({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  }, [])

  const reset = useCallback(() => {
    window.history.replaceState(null, '', window.location.pathname) // drop ?run= so a reload starts fresh
    window.scrollTo({ top: 0 })
    dispatch({ type: 'reset' })
  }, [])

  return { state, start, reset }
}
