// The agent's plan as a live checklist. Status icons morph: waiting (dim) -> running (spinning ring)
// -> done (check drawn with pathLength) / failed (red, shakes) / retried (amber). Budget checks and
// revisions are not in the LLM's plan, so they slide in (layout animation) as the agent runs them.
import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, Calculator, CloudSun, Coins, CornerDownRight, Globe2, MapPin, RefreshCw, Sparkles, X } from 'lucide-react'
import type { Trip } from '../api'
import { money } from '../lib/format'
import { dropIn, fade, spring } from '../lib/motion'
import type { ChecklistItem, StepStatus } from '../useRun'

const TOOL_ICONS: Record<string, typeof Globe2> = {
  geocode_city: Globe2,
  get_weather: CloudSun,
  find_places: MapPin,
  convert_currency: Coins,
  calculate_budget: Calculator,
  llm: Sparkles,
  revise: RefreshCw,
}

function StatusIcon({ status }: { status: StepStatus }) {
  const spinning = status === 'running' || status === 'retrying'
  const checked = status === 'done' || status === 'recovered'
  return (
    <div className="relative size-6 shrink-0">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={status}
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.4, opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="absolute inset-0 grid place-items-center"
        >
          {status === 'waiting' && <span className="size-3 rounded-full border border-white/25" />}
          {spinning && (
            <motion.svg
              viewBox="0 0 24 24"
              className={`size-6 ${status === 'retrying' ? 'text-amber-400' : 'text-sunset-400'}`}
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
            >
              <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.15" strokeWidth="2.5" />
              <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="16 60" />
            </motion.svg>
          )}
          {checked && (
            <svg viewBox="0 0 24 24" className={`size-6 ${status === 'recovered' ? 'text-amber-400' : 'text-emerald-400'}`}>
              <circle cx="12" cy="12" r="10" fill="currentColor" fillOpacity="0.15" />
              <motion.path
                d="M7 12.5l3.2 3.2L17 9"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.35, ease: 'easeOut' }}
              />
            </svg>
          )}
          {status === 'failed' && (
            <span className="grid size-6 place-items-center rounded-full bg-rose-500/20 text-rose-400">
              <X className="size-3.5" strokeWidth={3} />
            </span>
          )}
          {status === 'over' && <AlertTriangle className="size-5 text-rose-400" />}
          {status === 'skipped' && <CornerDownRight className="size-4 text-slate-500" />}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

const LABEL_TONE: Record<StepStatus, string> = {
  waiting: 'text-slate-400',
  running: 'text-white',
  retrying: 'text-amber-200',
  done: 'text-slate-200',
  recovered: 'text-amber-100',
  failed: 'text-rose-300',
  over: 'text-rose-300',
  skipped: 'text-slate-400',
}

type Props = { items: ChecklistItem[]; trip: Trip | null; approach: string; phaseLabel: string }

export default function PlanChecklist({ items, trip, approach, phaseLabel }: Props) {
  const planOrder = new Map(items.filter((it) => it.isPlanStep).map((it, i) => [it.id, i]))
  return (
    <div className="flex h-full flex-col gap-4">
      <div>
        <h2 className="font-display text-lg font-bold text-white">The plan</h2>
        <AnimatePresence mode="wait">
          <motion.p
            key={approach || phaseLabel}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={fade}
            className="mt-1 text-sm text-slate-400"
          >
            {approach || `${phaseLabel}...`}
          </motion.p>
        </AnimatePresence>
      </div>

      {trip && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="flex flex-wrap gap-1.5">
          {[
            trip.city,
            `${trip.days} days`,
            `${trip.people} ${trip.people === 1 ? 'person' : 'people'}`,
            trip.budget ? money(trip.budget, trip.currency) : null,
            ...trip.interests,
          ]
            .filter(Boolean)
            .map((chip) => (
              <span key={chip} className="rounded-full bg-white/5 px-2.5 py-1 text-xs text-slate-300 ring-1 ring-white/10">
                {chip}
              </span>
            ))}
        </motion.div>
      )}

      <ol className="scroll-thin -mr-2 flex-1 space-y-1 overflow-y-auto pr-2">
        {items.length === 0 &&
          [0, 1, 2, 3].map((i) => (
            <motion.li
              key={i}
              className="h-14 rounded-2xl bg-white/[0.03]"
              animate={{ opacity: [0.3, 0.7, 0.3] }}
              transition={{ duration: 1.6, repeat: Infinity, delay: i * 0.15 }}
            />
          ))}
        <AnimatePresence initial={false}>
          {items.map((item) => {
            const Icon = TOOL_ICONS[item.tool] ?? Sparkles
            const custom = planOrder.get(item.id) ?? 0
            const bad = item.status === 'failed' || item.status === 'over'
            return (
              <motion.li
                key={item.id}
                layout
                custom={custom}
                variants={dropIn}
                initial="hidden"
                animate={bad ? ['show', 'shake'] : 'show'}
                exit={{ opacity: 0 }}
                className={`flex gap-3 rounded-2xl px-3 py-2.5 transition-colors duration-300 ${
                  item.status === 'running' || item.status === 'retrying' ? 'bg-white/[0.06]' : ''
                } ${bad ? 'bg-rose-500/[0.07]' : ''}`}
              >
                <StatusIcon status={item.status} />
                <div className="min-w-0 flex-1">
                  <div className={`flex items-center gap-2 text-sm font-medium ${LABEL_TONE[item.status]}`}>
                    <Icon className="size-3.5 shrink-0 opacity-60" />
                    <span className="truncate">{item.label}</span>
                  </div>
                  {item.why && <p className="mt-0.5 text-xs leading-snug text-slate-400">{item.why}</p>}
                  <AnimatePresence>
                    {item.note && (
                      <motion.p
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        className={`mt-1.5 rounded-lg px-2 py-1 text-xs leading-snug ${
                          bad ? 'bg-rose-500/10 text-rose-200' : item.isPlanStep ? 'bg-amber-400/10 text-amber-200' : 'bg-white/5 text-slate-300'
                        }`}
                      >
                        {item.note}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>
              </motion.li>
            )
          })}
        </AnimatePresence>
      </ol>
    </div>
  )
}
