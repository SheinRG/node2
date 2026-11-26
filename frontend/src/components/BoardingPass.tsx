// A boarding-pass summary card with a subtle 3D tilt that follows the mouse (rotateX / rotateY).
import { motion, useMotionValue, useSpring, useTransform } from 'motion/react'
import { Plane } from 'lucide-react'
import type { TripResult } from '../api'
import { money, prettyDate } from '../lib/format'

function Barcode({ seed }: { seed: string }) {
  // Deterministic stripes from the run id, so every pass looks different.
  const bars = Array.from({ length: 42 }, (_, i) => (seed.charCodeAt(i % seed.length) * (i + 7)) % 4)
  return (
    <div className="flex h-10 items-stretch gap-[2px]">
      {bars.map((b, i) => (
        <span key={i} className="bg-slate-200" style={{ width: b + 1, opacity: b === 0 ? 0.35 : 0.9 }} />
      ))}
    </div>
  )
}

export default function BoardingPass({ result }: { result: TripResult }) {
  const mx = useMotionValue(0)
  const my = useMotionValue(0)
  const rotateX = useSpring(useTransform(my, [-0.5, 0.5], [9, -9]), { stiffness: 300, damping: 28 })
  const rotateY = useSpring(useTransform(mx, [-0.5, 0.5], [-11, 11]), { stiffness: 300, damping: 28 })

  const t = result.trip
  const code = (t.city ?? 'TRP').replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase()
  const firstDate = result.days[0]?.date ?? null

  return (
    <div style={{ perspective: 900 }}>
      <motion.div
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          mx.set((e.clientX - r.left) / r.width - 0.5)
          my.set((e.clientY - r.top) / r.height - 0.5)
          // the sheen follows the pointer
          e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
          e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
        }}
        onMouseLeave={() => {
          mx.set(0)
          my.set(0)
        }}
        style={{ rotateX, rotateY, transformStyle: 'preserve-3d' }}
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 28, delay: 0.4 }}
        className="group relative overflow-hidden rounded-3xl bg-linear-to-br from-[#1b2350] via-[#241a4a] to-[#3a1838] p-5 shadow-[0_30px_80px_-30px_rgba(255,94,126,.5)] ring-1 ring-white/15"
      >
        {/* soft light that follows the pointer */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{ background: 'radial-gradient(240px circle at var(--mx, 30%) var(--my, 0%), rgba(255,255,255,.1), transparent 65%)' }}
        />
        <div className="flex items-center justify-between text-[10px] font-semibold tracking-[0.25em] text-sunset-300 uppercase">
          <span>Boarding pass</span>
          <span>TripPilot</span>
        </div>

        <div className="mt-4 flex items-center justify-between">
          <div>
            <div className="font-display text-3xl font-extrabold text-white">YOU</div>
            <div className="text-[11px] text-slate-400">anywhere</div>
          </div>
          <div className="flex flex-1 items-center px-3">
            <span className="h-px flex-1 border-t border-dashed border-white/30" />
            <Plane className="mx-2 size-5 text-sunset-400 transition-transform duration-700 ease-spring group-hover:translate-x-1.5 group-hover:rotate-[8deg]" />
            <span className="h-px flex-1 border-t border-dashed border-white/30" />
          </div>
          <div className="text-right">
            <div className="font-display text-3xl font-extrabold text-white">{code}</div>
            <div className="text-[11px] text-slate-400">{t.city}, {t.country}</div>
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-3 gap-3 text-xs">
          {[
            ['Departs', prettyDate(firstDate) || 'Soon'],
            ['Days', String(t.days)],
            ['Passengers', String(t.people)],
            ['Budget', money(t.budget, t.currency)],
            ['Estimated', money(result.budget.total, t.currency)],
            ['Gate', `TP-${result.run_id.slice(-4).toUpperCase()}`],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-[10px] tracking-wider text-slate-400 uppercase">{k}</dt>
              <dd className="font-semibold text-slate-100">{v}</dd>
            </div>
          ))}
        </dl>

        {/* perforation */}
        <div className="relative my-4 border-t border-dashed border-white/20">
          <span className="absolute -top-3 -left-8 size-6 rounded-full bg-night-950" />
          <span className="absolute -top-3 -right-8 size-6 rounded-full bg-night-950" />
        </div>

        <div className="flex items-end justify-between gap-4">
          <Barcode seed={result.run_id} />
          <div className="text-right text-[10px] text-slate-400">
            {result.stats.tool_calls} tool calls
            <br />
            {result.stats.duration_s}s planning
          </div>
        </div>
      </motion.div>
    </div>
  )
}
