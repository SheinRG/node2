// One day of the itinerary: theme, animated weather and a vertical timeline whose connecting line
// draws itself as the card scrolls into view. Numbers match the numbered stops on the map.
import { motion, useScroll, useSpring } from 'motion/react'
import { MapPin, Wallet } from 'lucide-react'
import { useRef } from 'react'
import type { Day } from '../api'
import { money, prettyDate, stopNumbers } from '../lib/format'
import { spring, trackPointer } from '../lib/motion'
import WeatherIcon from './WeatherIcon'

type Props = { day: Day; index: number; currency: string | null; selected: boolean; onSelect: () => void }

export default function DayCard({ day, index, currency, selected, onSelect }: Props) {
  const timeline = useRef<HTMLOListElement>(null)
  const { scrollYProgress } = useScroll({ target: timeline, offset: ['start 90%', 'end 60%'] })
  const lineScale = useSpring(scrollYProgress, { stiffness: 300, damping: 28 })
  const w = day.weather
  const numbers = stopNumbers(day.activities)

  return (
    <motion.article
      initial={{ opacity: 0, x: -40 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ ...spring, delay: 0.15 + index * 0.12 }}
      whileHover={{ y: -2 }}
      onClick={onSelect}
      onPointerMove={trackPointer}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`Day ${day.day}: ${day.theme}. Show on the map`}
      className={`glass glass-lit cursor-pointer rounded-3xl p-5 transition-[border-color,background-color,box-shadow] duration-300 ease-out sm:p-6 ${
        selected ? 'border-sunset-400/60 bg-white/[0.08] shadow-[0_0_0_1px_rgba(255,138,76,.25),0_20px_60px_-20px_rgba(255,94,126,.35)]' : 'hover:border-white/20'
      }`}
    >
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-xs font-semibold tracking-widest text-sunset-400 uppercase">
            Day {day.day} {day.date && <span className="text-slate-400">· {prettyDate(day.date)}</span>}
          </div>
          <h3 className="font-display mt-1 text-xl font-bold text-white sm:text-2xl">{day.theme}</h3>
        </div>
        <div className="flex items-center gap-2 text-right">
          <div>
            <div className="text-sm font-semibold text-white">
              {w.max != null ? `${Math.round(w.min ?? 0)}° / ${Math.round(w.max)}°` : 'No forecast'}
            </div>
            <div className="text-xs text-slate-400">
              {w.rain_chance != null ? `${w.rain_chance}% rain` : w.description ?? ''}
            </div>
          </div>
          <WeatherIcon code={w.code} />
        </div>
      </header>

      {w.note && <p className="mt-3 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-slate-400">{w.note}</p>}

      <ol ref={timeline} className="relative mt-5 space-y-4 pl-9">
        <div className="absolute top-2 bottom-2 left-[13px] w-px bg-white/10" />
        <motion.div
          className="absolute top-2 bottom-2 left-[13px] w-px origin-top bg-linear-to-b from-sunset-400 to-sunset-600"
          style={{ scaleY: lineScale }}
        />
        {day.activities.map((a, i) => {
          const n = numbers[i]
          const onMap = n != null
          return (
            <motion.li
              key={i}
              initial={{ opacity: 0, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ ...spring, delay: i * 0.05 }}
              className="group/stop relative"
            >
              <span
                className={`absolute top-0.5 -left-9 grid size-[27px] place-items-center rounded-full text-[11px] font-bold transition-transform duration-300 ease-pop group-hover/stop:scale-110 ${
                  n
                    ? 'bg-linear-to-br from-sunset-400 to-sunset-600 text-night-950 shadow-[0_0_0_4px_rgba(10,15,36,.9),0_0_14px_rgba(255,110,90,.35)]'
                    : 'bg-night-800 text-slate-400 shadow-[0_0_0_4px_rgba(10,15,36,.9)] ring-1 ring-white/10'
                }`}
              >
                {n ?? '·'}
              </span>
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <span className="mr-2 text-xs text-slate-400 tabular-nums">{a.time}</span>
                  <span className="font-medium text-slate-100">{a.name}</span>
                </div>
                <span className={`shrink-0 text-sm tabular-nums ${a.cost ? 'text-slate-200' : 'text-emerald-300'}`}>
                  {a.cost ? money(a.cost, currency) : 'Free'}
                </span>
              </div>
              <p className="mt-0.5 text-sm leading-snug text-slate-400">{a.why}</p>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                <span className="rounded-full bg-white/5 px-2 py-0.5">{a.type}</span>
                {onMap && (
                  <span className="flex items-center gap-1">
                    <MapPin className="size-3" /> on the map
                  </span>
                )}
              </div>
            </motion.li>
          )
        })}
      </ol>

      <footer className="mt-5 flex items-center justify-between border-t border-white/10 pt-4 text-sm">
        <span className="flex items-center gap-2 text-slate-400">
          <Wallet className="size-4" /> Day total (activities)
        </span>
        <span className="font-semibold text-white tabular-nums">{money(day.day_total, currency)}</span>
      </footer>
    </motion.article>
  )
}
