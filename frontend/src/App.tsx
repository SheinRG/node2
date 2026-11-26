import { AnimatePresence, LayoutGroup, motion, MotionConfig } from 'motion/react'
import { AlertOctagon, CheckCircle2, FlaskConical, HelpCircle, Loader2, Plane, RotateCcw, Send } from 'lucide-react'
import { useState } from 'react'
import ActivityFeed from './components/ActivityFeed'
import Background from './components/Background'
import BudgetRing from './components/BudgetRing'
import Hero from './components/Hero'
import Itinerary from './components/Itinerary'
import LiveMap from './components/LiveMap'
import PlanChecklist from './components/PlanChecklist'
import { fade, press, spring, trackPointer } from './lib/motion'
import { useRun } from './useRun'
import type { RunState } from './useRun'

type View = 'itinerary' | 'trace'

function TopBar({ state, view, setView, onReset }: { state: RunState; view: View; setView: (v: View) => void; onReset: () => void }) {
  const status = state.result?.status
  const chip =
    state.phase === 'error' || status === 'error'
      ? { icon: AlertOctagon, text: 'Failed', cls: 'bg-rose-500/15 text-rose-200' }
      : status === 'needs_clarification'
        ? { icon: HelpCircle, text: 'Needs info', cls: 'bg-amber-400/15 text-amber-200' }
        : status
          ? { icon: CheckCircle2, text: status === 'complete' ? 'Done' : 'Stopped early', cls: 'bg-emerald-400/15 text-emerald-200' }
          : { icon: Loader2, text: state.phaseLabel || 'Working', cls: 'bg-white/5 text-slate-300', spin: true }

  // A thin sunset line under the bar while the agent works: share of plan steps that have settled.
  const settled = state.items.filter((it) => it.status !== 'waiting' && it.status !== 'running' && it.status !== 'retrying').length
  const progress = state.items.length ? settled / state.items.length : 0.05
  const working = !status && state.phase === 'running'

  return (
    <header className="sticky top-0 z-[1000] border-b border-white/5 bg-night-950/60 backdrop-blur-xl">
      <AnimatePresence>
        {working && (
          <motion.div
            key="progress"
            role="progressbar"
            aria-label="Agent progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="absolute inset-x-0 -bottom-px h-0.5 overflow-hidden"
            exit={{ opacity: 0, transition: { duration: 0.4 } }}
          >
            <motion.div
              className="h-full origin-left bg-linear-to-r from-sunset-400 to-sunset-600 shadow-[0_0_12px_rgba(255,110,90,.8)]"
              initial={{ scaleX: 0 }}
              animate={{ scaleX: Math.max(progress, 0.05) }}
              transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            />
          </motion.div>
        )}
      </AnimatePresence>
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3 px-4 py-3 lg:px-6">
        <motion.div layoutId="brand" transition={spring} className="glass flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-sm">
          <Plane className="size-4 text-sunset-400" />
          <span className="font-display font-bold text-white">TripPilot</span>
        </motion.div>

        <motion.div layoutId="goal-card" transition={spring} className="glass order-last w-full min-w-0 rounded-2xl px-4 py-2 sm:order-none sm:w-auto sm:flex-1">
          <p className="truncate text-sm text-slate-300">{state.goal}</p>
        </motion.div>

        <div className="ml-auto flex items-center gap-2 sm:ml-0">
          {state.failure && (
            <span className="hidden items-center gap-1 rounded-full bg-amber-400/10 px-2.5 py-1 text-xs text-amber-200 ring-1 ring-amber-400/20 md:flex">
              <FlaskConical className="size-3" /> {state.failure}
            </span>
          )}
          <AnimatePresence mode="wait">
            <motion.span
              role="status"
              aria-live="polite"
              key={chip.text}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={fade}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${chip.cls}`}
            >
              <chip.icon className={`size-3.5 ${'spin' in chip ? 'animate-spin' : ''}`} />
              <span className="max-w-40 truncate">{chip.text}</span>
            </motion.span>
          </AnimatePresence>

          {status === 'complete' && (
            <div className="glass flex rounded-full p-0.5 text-xs">
              {(['itinerary', 'trace'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  aria-pressed={view === v}
                  className={`relative rounded-full px-3 py-1 transition-colors duration-200 ${view === v ? 'text-white' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  {view === v && <motion.span layoutId="view-pill" transition={spring} className="absolute inset-0 rounded-full bg-white/15" />}
                  <span className="relative">{v === 'itinerary' ? 'Itinerary' : 'Agent trace'}</span>
                </button>
              ))}
            </div>
          )}

          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.94 }}
            transition={press}
            onClick={onReset}
            className="group flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1.5 text-xs text-slate-300 ring-1 ring-white/10 transition-colors duration-200 hover:bg-white/10 hover:text-white hover:ring-white/20"
          >
            <RotateCcw className="size-3.5 transition-transform duration-500 ease-spring group-hover:-rotate-180" /> New trip
          </motion.button>
        </div>
      </div>
    </header>
  )
}

function TraceView({ state }: { state: RunState }) {
  const trip = state.trip
  return (
    <div className="mx-auto grid w-full max-w-[1600px] gap-4 px-4 py-4 lg:h-[calc(100vh-66px)] lg:grid-cols-[320px_minmax(0,1fr)_340px] lg:px-6">
      <motion.section
        initial={{ opacity: 0, x: -24 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ ...spring, delay: 0.1 }}
        onPointerMove={trackPointer}
        className="glass glass-lit min-h-0 rounded-3xl p-4 lg:overflow-hidden"
      >
        <PlanChecklist items={state.items} trip={trip} approach={state.approach} phaseLabel={state.phaseLabel} />
      </motion.section>

      <motion.section
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ ...spring, delay: 0.15 }}
        className="glass relative h-[420px] overflow-hidden rounded-3xl lg:h-auto"
      >
        <LiveMap center={state.center} places={state.places} />
        <AnimatePresence>
          {!state.center && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0 z-[500] grid place-items-center"
            >
              <span className="glass rounded-full bg-night-950/70 px-4 py-2 text-sm text-slate-300">Waiting for the agent to locate the city</span>
            </motion.div>
          )}
        </AnimatePresence>
        {state.places.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="glass pointer-events-none absolute top-3 left-3 z-[500] rounded-xl bg-night-950/70 px-3 py-1.5 text-xs text-slate-300"
          >
            {state.places.length} real places from OpenStreetMap
          </motion.div>
        )}
        <div className="glass absolute right-3 bottom-3 left-3 z-[500] rounded-3xl bg-night-950/75 p-4 sm:right-auto">
          <BudgetRing budgets={state.budgets} limit={trip?.budget ?? null} currency={trip?.currency ?? null} revising={state.revising} />
        </div>
      </motion.section>

      <motion.section
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ ...spring, delay: 0.2 }}
        onPointerMove={trackPointer}
        className="glass glass-lit min-h-0 rounded-3xl p-4 lg:overflow-hidden"
      >
        <ActivityFeed events={state.events} />
      </motion.section>
    </div>
  )
}

function Notice({ tone, title, children }: { tone: 'warn' | 'bad'; title: string; children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 12 }}
      transition={spring}
      role={tone === 'bad' ? 'alert' : 'status'}
      className={`fixed inset-x-4 bottom-6 z-[1100] mx-auto max-w-lg rounded-3xl border p-5 shadow-2xl backdrop-blur-xl ${
        tone === 'bad' ? 'border-rose-500/30 bg-[#1c0d18]/90' : 'border-amber-400/30 bg-[#1c170d]/90'
      }`}
    >
      <h2 className={`flex items-center gap-2 font-display text-lg font-bold ${tone === 'bad' ? 'text-rose-200' : 'text-amber-200'}`}>
        {tone === 'bad' ? <AlertOctagon className="size-5 shrink-0 text-rose-300" /> : <HelpCircle className="size-5 shrink-0 text-amber-300" />}
        {title}
      </h2>
      <div className="mt-2 text-sm text-slate-300">{children}</div>
    </motion.div>
  )
}

export default function App() {
  const { state, start, reset } = useRun()
  // ?view=trace opens a replayed run on the agent trace instead of the itinerary
  const [chosenView, setView] = useState<View | null>(() =>
    new URLSearchParams(window.location.search).get('view') === 'trace' ? 'trace' : null,
  )
  const [answer, setAnswer] = useState('')
  const status = state.result?.status
  // Show the itinerary as soon as a run completes, unless the user picked a tab themselves.
  const view: View = chosenView ?? (status === 'complete' ? 'itinerary' : 'trace')
  const begin: typeof start = (goal, failure) => {
    setView(null)
    return start(goal, failure)
  }

  const errorText = state.error ?? state.result?.error
  const showError = state.phase === 'error' || status === 'error'

  return (
    <MotionConfig reducedMotion="user">
      <Background />
      <LayoutGroup>
        <AnimatePresence mode="popLayout">
          {state.phase === 'idle' ? (
            <motion.main key="hero" exit={{ opacity: 0, transition: fade }}>
              <Hero onSubmit={begin} />
            </motion.main>
          ) : (
            <motion.main key="run" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={fade} className="min-h-screen">
              <TopBar state={state} view={view} setView={setView} onReset={reset} />
              <AnimatePresence mode="wait">
                {view === 'itinerary' && state.result ? (
                  <motion.div key="itinerary" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade}>
                    <Itinerary result={state.result} />
                  </motion.div>
                ) : (
                  <motion.div key="trace" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade}>
                    <TraceView state={state} />
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.main>
          )}
        </AnimatePresence>
      </LayoutGroup>

      <AnimatePresence>
        {status === 'needs_clarification' && (
          <Notice key="clarify" tone="warn" title="The agent has a question">
            <p>{state.result?.question}</p>
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (!answer.trim()) return
                begin(`${state.goal} ${answer.trim()}`, state.failure)
                setAnswer('')
              }}
            >
              <input
                autoFocus
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="e.g. Goa, budget ₹20,000"
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-night-900 px-3 py-2 text-white transition-[border-color,box-shadow] duration-200 placeholder:text-slate-500 focus:border-sunset-400 focus:shadow-[0_0_0_3px_rgba(255,179,107,.15)] focus:outline-none"
              />
              <button className="flex items-center gap-1.5 rounded-xl bg-linear-to-r from-sunset-500 to-sunset-600 px-4 font-semibold text-night-950 shadow-[0_10px_30px_-8px_rgba(255,110,90,.7)] transition-transform duration-300 ease-spring hover:-translate-y-px active:scale-95">
                <Send className="size-4" /> Continue
              </button>
            </form>
          </Notice>
        )}
        {showError && (
          <Notice key="error" tone="bad" title="The run could not finish">
            <p className="break-words">{errorText}</p>
            <div className="mt-3 flex gap-2">
              <button
                onClick={() => begin(state.goal, state.failure)}
                className="rounded-xl bg-white/10 px-4 py-2 font-semibold text-white ring-1 ring-white/10 transition duration-200 ease-spring hover:-translate-y-px hover:bg-white/15 active:scale-95"
              >
                Try again
              </button>
              <button onClick={reset} className="rounded-xl px-4 py-2 text-slate-300 transition-colors duration-200 hover:bg-white/5 hover:text-white">
                New trip
              </button>
            </div>
          </Notice>
        )}
        {status === 'partial' && (
          <Notice key="partial" tone="warn" title="Stopped early">
            The agent hit its time or tool-call limit before finishing. Everything it gathered is in the trace.
          </Notice>
        )}
      </AnimatePresence>
    </MotionConfig>
  )
}
