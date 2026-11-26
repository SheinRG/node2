// Screen 3: the final itinerary. Day cards on the left; a sticky column with the route map for the
// selected day, the budget breakdown, the agent's revisions, issues, the boarding pass and a JSON download.
import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, ArrowRight, Download, Info, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { TripResult } from '../api'
import { money, stopNumbers } from '../lib/format'
import { fade, press, riseIn, spring, trackPointer } from '../lib/motion'
import BoardingPass from './BoardingPass'
import BudgetBars from './BudgetBars'
import DayCard from './DayCard'
import LiveMap from './LiveMap'
import type { RouteStop } from './LiveMap'

function downloadJson(result: TripResult) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `trippilot-${(result.trip.city ?? 'trip').toLowerCase()}-${result.run_id}.json`
  a.click()
  URL.revokeObjectURL(url)
}

export default function Itinerary({ result }: { result: TripResult }) {
  const [selected, setSelected] = useState(0)
  const t = result.trip
  const currency = t.currency

  const route: RouteStop[] = useMemo(() => {
    const activities = result.days[selected]?.activities ?? []
    const numbers = stopNumbers(activities)
    return activities.flatMap((a, i) => {
      const n = numbers[i]
      return n != null && a.lat != null && a.lon != null ? [{ name: a.name, lat: a.lat, lon: a.lon, n }] : []
    })
  }, [result, selected])

  const center = t.lat != null && t.lon != null ? { lat: t.lat, lon: t.lon } : null

  return (
    <div className="mx-auto grid w-full max-w-7xl gap-6 px-4 pt-4 pb-16 lg:grid-cols-[minmax(0,1fr)_420px] lg:px-6">
      {/* ---------- left: summary + days ---------- */}
      <div className="min-w-0 space-y-5">
        <motion.header variants={riseIn} initial="hidden" animate="show" className="space-y-3">
          <div className="text-xs font-semibold tracking-widest text-sunset-400 uppercase">Your itinerary</div>
          <h1 className="font-display text-4xl font-extrabold text-white sm:text-5xl">
            {t.city}
            <span className="text-slate-500">, {t.country}</span>
          </h1>
          <p className="max-w-2xl text-slate-300">{result.summary}</p>
          <div className="flex flex-wrap gap-2 text-xs">
            {[`${t.days} days`, `${t.people} ${t.people === 1 ? 'traveller' : 'travellers'}`, `budget ${money(t.budget, currency)}`, ...t.interests].map(
              (chip) => (
                <span key={chip} className="rounded-full bg-white/5 px-3 py-1 text-slate-300 ring-1 ring-white/10">
                  {chip}
                </span>
              ),
            )}
            <span className="flex items-center gap-1 rounded-full bg-amber-400/10 px-3 py-1 text-amber-200 ring-1 ring-amber-400/20">
              <Info className="size-3" /> costs are estimates
            </span>
          </div>
        </motion.header>

        {result.days.map((day, i) => (
          <DayCard
            key={day.day}
            day={day}
            index={i}
            currency={currency}
            selected={i === selected}
            onSelect={() => setSelected(i)}
          />
        ))}

        {result.trip_costs.length > 0 && (
          <motion.section variants={riseIn} initial="hidden" whileInView="show" viewport={{ once: true }} className="glass rounded-3xl p-5">
            <h2 className="font-display text-lg font-bold text-white">Whole-trip costs</h2>
            <ul className="mt-3 divide-y divide-white/5 text-sm">
              {result.trip_costs.map((c) => (
                <li key={c.label} className="flex justify-between gap-4 py-2">
                  <span className="text-slate-300">
                    {c.label} <span className="text-xs text-slate-500">· {c.category}</span>
                  </span>
                  <span className="text-slate-100 tabular-nums">{money(c.cost, currency)}</span>
                </li>
              ))}
            </ul>
          </motion.section>
        )}

        {(result.issues.length > 0 || result.assumptions.length > 0) && (
          <motion.section variants={riseIn} initial="hidden" whileInView="show" viewport={{ once: true }} className="grid gap-4 md:grid-cols-2">
            {result.issues.length > 0 && (
              <div className="rounded-3xl border border-amber-400/25 bg-amber-400/[0.06] p-5">
                <h2 className="flex items-center gap-2 font-semibold text-amber-200">
                  <AlertTriangle className="size-4" /> Issues the agent reported
                </h2>
                <ul className="mt-2 space-y-1.5 text-sm text-amber-100/80">
                  {result.issues.map((x) => <li key={x}>• {x}</li>)}
                </ul>
              </div>
            )}
            <div className="glass rounded-3xl p-5">
              <h2 className="flex items-center gap-2 font-semibold text-slate-200">
                <Info className="size-4" /> Assumptions
              </h2>
              <ul className="mt-2 space-y-1.5 text-sm text-slate-400">
                {result.assumptions.map((x) => <li key={x}>• {x}</li>)}
              </ul>
            </div>
          </motion.section>
        )}
      </div>

      {/* ---------- right: sticky side column ---------- */}
      {/* Sticky with its own scroll, so the map stays in view while the page scrolls. */}
      <aside className="scroll-thin space-y-5 lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-92px)] lg:self-start lg:overflow-y-auto lg:pr-1 lg:pb-2">
        <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={spring} className="glass overflow-hidden rounded-3xl">
          <div className="flex gap-1 overflow-x-auto p-2">
            {result.days.map((d, i) => (
              <button
                key={d.day}
                onClick={() => setSelected(i)}
                aria-pressed={i === selected}
                className={`relative shrink-0 rounded-xl px-3 py-1.5 text-sm transition-colors duration-200 ${i === selected ? 'text-white' : 'text-slate-400 hover:text-slate-200'}`}
              >
                {i === selected && (
                  <motion.span layoutId="day-pill" transition={spring} className="absolute inset-0 rounded-xl bg-white/10 ring-1 ring-sunset-400/40" />
                )}
                <span className="relative">Day {d.day}</span>
              </button>
            ))}
          </div>
          <div className="relative h-[320px] lg:h-[340px]">
            <LiveMap center={center} route={route} routeKey={`day-${selected}`} />
            <AnimatePresence mode="wait">
              <motion.div
                key={selected}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={fade}
                className="glass pointer-events-none absolute bottom-3 left-3 z-[500] rounded-xl bg-night-950/70 px-3 py-1.5 text-xs text-slate-300"
              >
                {route.length} stops on day {result.days[selected]?.day}
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.div>

        <BudgetBars budget={result.budget} />

        {result.revisions.length > 0 && (
          <motion.section variants={riseIn} initial="hidden" animate="show" className="glass rounded-3xl p-5">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white">
              <RefreshCw className="size-4 text-amber-300" /> What the agent changed
            </h2>
            {result.revisions.map((rev) => (
              <div key={rev.round} className="mt-4">
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-slate-400">Round {rev.round}:</span>
                  <span className="text-rose-300 tabular-nums">{money(rev.total_before, currency)}</span>
                  <ArrowRight className="size-3.5 text-slate-500" />
                  <span className="text-emerald-300 tabular-nums">{money(rev.total_after, currency)}</span>
                </div>
                <ul className="mt-2 space-y-2.5">
                  {rev.changes.map((c, i) => (
                    <motion.li
                      key={i}
                      initial={{ opacity: 0, x: 12 }}
                      whileInView={{ opacity: 1, x: 0 }}
                      viewport={{ once: true }}
                      transition={{ ...spring, delay: i * 0.05 }}
                    >
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="rounded-full bg-rose-500/10 px-2.5 py-1 text-rose-200 line-through decoration-rose-400/60 ring-1 ring-rose-500/20">
                          {c.before}
                        </span>
                        <ArrowRight className="size-3 text-slate-500" />
                        <span className="rounded-full bg-emerald-400/10 px-2.5 py-1 text-emerald-200 ring-1 ring-emerald-400/20">
                          {c.after}
                        </span>
                      </div>
                      <p className="mt-1 pl-1 text-[11px] text-slate-400">{c.reason}</p>
                    </motion.li>
                  ))}
                </ul>
              </div>
            ))}
          </motion.section>
        )}

        <BoardingPass result={result} />

        <motion.button
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.97 }}
          transition={press}
          onPointerMove={trackPointer}
          onClick={() => downloadJson(result)}
          className="group glass glass-lit flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold text-white transition-[border-color,box-shadow] duration-300 hover:border-sunset-400/50 hover:shadow-[0_12px_32px_-14px_rgba(255,110,90,.6)]"
        >
          <Download className="size-4 transition-transform duration-300 ease-spring group-hover:translate-y-0.5" /> Download JSON
        </motion.button>
        <p className="text-center text-[11px] text-slate-400">
          {result.stats.llm_calls} LLM calls · {result.stats.tokens.toLocaleString()} tokens · {result.stats.tool_calls} tool calls ·{' '}
          {result.stats.recoveries} recoveries · {result.stats.json_repairs} JSON repairs · {result.stats.models.join(', ')}
        </p>
      </aside>
    </div>
  )
}
