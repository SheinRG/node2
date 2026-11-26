// The demo's hero moment. The ring fills when the calculator tool reports a total. Past 100% it
// turns red and pulses; after the agent revises, it animates back down to green.
import { AnimatePresence, motion } from 'motion/react'
import { RefreshCw } from 'lucide-react'
import { money } from '../lib/format'
import { softSpring } from '../lib/motion'
import type { BudgetSnapshot } from '../useRun'
import AnimatedNumber from './AnimatedNumber'

type Props = { budgets: BudgetSnapshot[]; limit: number | null; currency: string | null; revising: boolean }

const R = 52

export default function BudgetRing({ budgets, limit, currency, revising }: Props) {
  const latest = budgets[budgets.length - 1]
  const total = latest?.total ?? 0
  const cap = latest?.limit ?? limit ?? 0
  const ratio = cap ? total / cap : 0
  const over = latest ? !latest.within : false
  const fill = Math.min(ratio, 1)

  return (
    <div className="flex items-center gap-4">
      <div className="relative size-32 shrink-0 sm:size-36">
        {/* pulse ring while over budget */}
        <AnimatePresence>
          {over && (
            <motion.div
              key="pulse"
              className="absolute inset-1 rounded-full border-2 border-rose-500"
              initial={{ opacity: 0 }}
              animate={{ scale: [1, 1.22], opacity: [0.7, 0] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.3, repeat: Infinity, ease: 'easeOut' }}
            />
          )}
        </AnimatePresence>

        <motion.svg
          viewBox="0 0 120 120"
          className="size-full -rotate-90"
          animate={over ? { scale: [1, 1.05, 1] } : { scale: 1 }}
          transition={over ? { duration: 1.3, repeat: Infinity, ease: 'easeInOut' } : softSpring}
        >
          <defs>
            <linearGradient id="ring-ok" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#34d399" />
              <stop offset="1" stopColor="#22d3ee" />
            </linearGradient>
            <linearGradient id="ring-over" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ff5e7e" />
              <stop offset="1" stopColor="#f43f5e" />
            </linearGradient>
          </defs>
          <circle cx="60" cy="60" r={R} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth="10" />
          {/* two rings cross-fade (opacity) instead of animating the stroke color */}
          {(['ok', 'over'] as const).map((kind) => (
            <motion.circle
              key={kind}
              cx="60"
              cy="60"
              r={R}
              fill="none"
              stroke={`url(#ring-${kind})`}
              strokeWidth="10"
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{
                pathLength: fill,
                opacity: latest ? (over === (kind === 'over') ? 1 : 0) : 0,
              }}
              transition={{ pathLength: softSpring, opacity: { duration: 0.4 } }}
            />
          ))}
        </motion.svg>

        <div className="absolute inset-0 grid place-items-center text-center">
          <div>
            <AnimatedNumber
              value={ratio * 100}
              format={(v) => `${Math.round(v)}%`}
              className={`font-display font-extrabold transition-colors duration-300 ${ratio >= 0.995 ? 'text-2xl' : 'text-3xl'} ${over ? 'text-rose-300' : 'text-white'}`}
            />
            <div className="text-[11px] tracking-wide text-slate-400 uppercase">of budget</div>
          </div>
        </div>
      </div>

      <div className="min-w-0 space-y-1.5">
        <div className="text-xs tracking-wide text-slate-400 uppercase">Estimated total</div>
        <div className="font-display text-xl font-bold text-white">
          <AnimatedNumber value={total} format={(v) => money(v, currency)} />
        </div>
        <div className="text-xs text-slate-400">limit {money(cap || null, currency)}</div>

        <AnimatePresence mode="wait">
          <motion.div
            key={revising ? 'revising' : over ? 'over' : latest ? 'ok' : 'wait'}
            role="status"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              revising
                ? 'bg-amber-400/15 text-amber-200'
                : over
                  ? 'bg-rose-500/15 text-rose-200'
                  : latest
                    ? 'bg-emerald-400/15 text-emerald-200'
                    : 'bg-white/5 text-slate-400'
            }`}
          >
            {revising && <RefreshCw className="size-3 animate-spin" />}
            {revising
              ? 'Agent is revising'
              : over
                ? `Over by ${money(total - cap, currency)}`
                : latest
                  ? 'Within budget'
                  : 'Waiting for the draft'}
          </motion.div>
        </AnimatePresence>

        {budgets.length > 1 && (
          <div className="flex flex-wrap items-center gap-1 pt-1 text-[11px] text-slate-400">
            {budgets.map((b, i) => (
              <span key={i} className={b.within ? 'text-emerald-300' : 'text-rose-300'}>
                {i > 0 && <span className="mx-1 text-slate-600">→</span>}
                {money(b.total, currency)}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
