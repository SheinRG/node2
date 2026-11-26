// Every agent event as a small card sliding in, newest on top. Failures and recoveries get
// red/amber styling and a short shake, so the recovery moment is easy to spot in a demo.
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertOctagon, Brain, Calculator, CheckCircle2, CloudSun, Coins, Globe2, HelpCircle, LifeBuoy, ListChecks,
  MapPin, RefreshCw, Shuffle, Sparkles, Timer, TrendingUp, Wrench, Zap,
} from 'lucide-react'
import type { AgentEvent } from '../api'
import { shortTime } from '../lib/format'
import { slideIn } from '../lib/motion'

type Tone = 'ok' | 'info' | 'warn' | 'bad' | 'muted'

const TOOL_ICON: Record<string, typeof Globe2> = {
  geocode_city: Globe2,
  get_weather: CloudSun,
  find_places: MapPin,
  convert_currency: Coins,
  calculate_budget: Calculator,
}

function describe(e: AgentEvent): { title: string; icon: typeof Globe2; tone: Tone } | null {
  const d = e.data
  switch (e.type) {
    case 'parsed': return { title: 'Understood the goal', icon: Sparkles, tone: 'info' }
    case 'plan': return { title: `Plan ready (${d.steps.length} steps)`, icon: ListChecks, tone: 'info' }
    case 'step_result':
      return { title: d.tool, icon: TOOL_ICON[d.tool] ?? Sparkles, tone: d.ok ? (d.attempt > 0 ? 'warn' : 'ok') : 'bad' }
    case 'fault_injected': return { title: 'Fault injected', icon: Zap, tone: 'bad' }
    case 'recovery': return { title: `Recovery: ${d.action.replace('_', ' ')}`, icon: LifeBuoy, tone: 'warn' }
    case 'llm_repair': return { title: 'JSON repair', icon: Wrench, tone: 'warn' }
    case 'rate_limited': return { title: 'Rate limited', icon: Timer, tone: 'warn' }
    case 'model_switch': return { title: 'Model switch', icon: Shuffle, tone: 'warn' }
    case 'limit_reached': return { title: 'Limit reached', icon: Timer, tone: 'warn' }
    case 'draft': return { title: 'Itinerary drafted', icon: Sparkles, tone: 'info' }
    case 'budget_check': return { title: 'Budget check', icon: Calculator, tone: d.within_budget ? 'ok' : 'bad' }
    case 'over_budget': return { title: 'Over budget', icon: TrendingUp, tone: 'bad' }
    case 'revised': return { title: `Revision ${d.round}`, icon: RefreshCw, tone: 'warn' }
    case 'needs_clarification': return { title: 'Question for you', icon: HelpCircle, tone: 'warn' }
    case 'error': return { title: 'Error', icon: AlertOctagon, tone: 'bad' }
    case 'final': return { title: 'Done', icon: CheckCircle2, tone: d.status === 'complete' ? 'ok' : 'warn' }
    case 'llm_call': return { title: d.label, icon: Brain, tone: 'muted' }
    default: return null // phase, step_start, run_started are shown elsewhere
  }
}

const TONES: Record<Tone, { card: string; icon: string }> = {
  ok: { card: 'border-white/10 bg-white/[0.04]', icon: 'bg-emerald-400/15 text-emerald-300' },
  info: { card: 'border-white/10 bg-white/[0.04]', icon: 'bg-sky-400/15 text-sky-300' },
  warn: { card: 'border-amber-400/30 bg-amber-400/[0.07]', icon: 'bg-amber-400/20 text-amber-300' },
  bad: { card: 'border-rose-500/35 bg-rose-500/[0.08]', icon: 'bg-rose-500/20 text-rose-300' },
  muted: { card: 'border-transparent bg-transparent', icon: 'text-slate-400' },
}

export default function ActivityFeed({ events }: { events: AgentEvent[] }) {
  const cards = events.flatMap((e) => {
    const info = describe(e)
    return info ? [{ e, ...info }] : []
  })

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-lg font-bold text-white">Agent log</h2>
        <span className="text-xs text-slate-400 tabular-nums">{events.length} events</span>
      </div>
      <ul className="scroll-thin -mr-2 flex-1 space-y-2 overflow-y-auto pr-2">
        <AnimatePresence initial={false}>
          {[...cards].reverse().map(({ e, title, icon: Icon, tone }) =>
            tone === 'muted' ? (
              <motion.li
                key={e.seq}
                layout
                variants={slideIn}
                initial="hidden"
                animate="show"
                className="flex items-center gap-2 px-2 text-[11px] text-slate-400"
              >
                <Icon className="size-3" />
                <span className="truncate">{e.message}</span>
              </motion.li>
            ) : (
              <motion.li
                key={e.seq}
                layout
                variants={slideIn}
                initial="hidden"
                animate={tone === 'bad' ? 'shake' : 'show'}
                className={`flex gap-3 rounded-2xl border p-3 transition-colors duration-200 hover:border-white/20 ${TONES[tone].card}`}
              >
                <span className={`grid size-8 shrink-0 place-items-center rounded-xl ${TONES[tone].icon}`}>
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-slate-100">{title}</span>
                    <span className="shrink-0 text-[10px] text-slate-400 tabular-nums">{shortTime(e.timestamp)}</span>
                  </div>
                  <p className="mt-0.5 text-xs leading-snug break-words text-slate-400">{e.message}</p>
                  {e.type === 'revised' && (
                    <ul className="mt-2 space-y-1">
                      {e.data.changes.slice(0, 4).map((c: { before: string; after: string }, i: number) => (
                        <li key={i} className="text-[11px] leading-snug">
                          <span className="text-rose-300/80 line-through">{c.before}</span>
                          <span className="mx-1 text-slate-600">→</span>
                          <span className="text-emerald-300">{c.after}</span>
                        </li>
                      ))}
                      {e.data.changes.length > 4 && (
                        <li className="text-[11px] text-slate-400">+{e.data.changes.length - 4} more</li>
                      )}
                    </ul>
                  )}
                </div>
              </motion.li>
            ),
          )}
        </AnimatePresence>
      </ul>
    </div>
  )
}
