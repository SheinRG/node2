// Budget breakdown: one bar per category (scaleX, so only transforms animate) and a total that counts up.
import { motion } from 'motion/react'
import { Info } from 'lucide-react'
import type { TripResult } from '../api'
import { BUDGET_COLORS, money } from '../lib/format'
import { easeOutExpo } from '../lib/motion'
import AnimatedNumber from './AnimatedNumber'

export default function BudgetBars({ budget }: { budget: TripResult['budget'] }) {
  const total = budget.total ?? 0
  const entries = Object.entries(budget.by_category).filter(([, v]) => v > 0)
  const within = budget.within_budget

  return (
    <div className="glass rounded-3xl p-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-xs tracking-wide text-slate-400 uppercase">Estimated total</div>
          <AnimatedNumber
            value={total}
            format={(v) => money(v, budget.currency)}
            duration={1.4}
            className="font-display text-3xl font-extrabold text-white"
          />
        </div>
        <div className="text-right">
          <div className={`text-sm font-semibold ${within ? 'text-emerald-300' : 'text-rose-300'}`}>
            {within ? `${money((budget.limit ?? 0) - total, budget.currency)} to spare` : `Over by ${money(total - (budget.limit ?? 0), budget.currency)}`}
          </div>
          <div className="text-xs text-slate-400">limit {money(budget.limit, budget.currency)}</div>
        </div>
      </div>

      <ul className="mt-5 space-y-3">
        {entries.map(([category, value], i) => {
          const share = total ? value / total : 0
          return (
            <li key={category}>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300 capitalize">{category}</span>
                <span className="text-slate-400 tabular-nums">
                  {money(value, budget.currency)} · {Math.round(share * 100)}%
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
                <motion.div
                  className="h-full w-full origin-left rounded-full"
                  style={{ background: BUDGET_COLORS[i % BUDGET_COLORS.length] }}
                  initial={{ scaleX: 0 }}
                  whileInView={{ scaleX: share }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.9, ease: easeOutExpo, delay: 0.2 + i * 0.08 }}
                />
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
        <Info className="size-3" /> Costs are estimates by the LLM, not live prices. The total is computed by the calculator tool.
      </p>
    </div>
  )
}
