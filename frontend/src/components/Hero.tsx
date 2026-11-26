// Screen 1: headline, flying plane, goal box, example chips, failure picker and the start button.
// The brand pill and the goal card carry layoutIds, so when a run starts they glide into the top bar.
import { motion, useReducedMotion } from 'motion/react'
import { ArrowRight, FlaskConical, Plane } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FailureMode } from '../api'
import { spring } from '../lib/motion'
import ExampleChips from './ExampleChips'
import PaperPlane from './PaperPlane'

const LINES = [
  { text: 'Plan the trip.', accent: false },
  { text: 'Keep the budget.', accent: true },
]

// Accent letters fade from sunset orange to pink. (A CSS gradient on the parent breaks once
// every letter is its own transformed span, so each letter gets its own color instead.)
function accentColor(i: number, n: number): string {
  const t = n > 1 ? i / (n - 1) : 0
  const mix = (a: number, b: number) => Math.round(a + (b - a) * t)
  return `rgb(${mix(255, 255)}, ${mix(179, 94)}, ${mix(107, 126)})`
}

function Headline() {
  let index = 0
  return (
    <h1
      aria-label={LINES.map((l) => l.text).join(' ')}
      className="font-display text-[2.4rem] leading-[1.05] font-extrabold tracking-tight sm:text-6xl lg:text-7xl"
    >
      {LINES.map((line) => {
        const letters = line.text.length
        let pos = 0
        return (
          <span key={line.text} aria-hidden className="block">
            {line.text.split(' ').map((word, wi) => (
              <span key={wi} className="mr-[0.22em] inline-block whitespace-nowrap">
                {[...word].map((ch, ci) => {
                  const delay = 0.15 + index++ * 0.035
                  const color = line.accent ? accentColor(pos++, letters) : undefined
                  return (
                    <motion.span
                      key={ci}
                      className="inline-block"
                      style={{ color }}
                      initial={{ opacity: 0, y: '0.5em', rotate: 6 }}
                      animate={{ opacity: 1, y: 0, rotate: 0 }}
                      transition={{ ...spring, delay }}
                    >
                      {ch}
                    </motion.span>
                  )
                })}
              </span>
            ))}
          </span>
        )
      })}
    </h1>
  )
}

type Props = { onSubmit: (goal: string, failure: FailureMode) => void }

export default function Hero({ onSubmit }: Props) {
  const [goal, setGoal] = useState('')
  const [failure, setFailure] = useState<FailureMode>(null)
  const typing = useRef<number | null>(null)
  const reduce = useReducedMotion()

  const stopTyping = () => {
    if (typing.current) window.clearInterval(typing.current)
    typing.current = null
  }
  useEffect(() => stopTyping, [])

  // Typewriter effect for the example chips.
  const typeIn = (text: string) => {
    stopTyping()
    if (reduce) return setGoal(text)
    let i = 0
    setGoal('')
    typing.current = window.setInterval(() => {
      i += 2
      setGoal(text.slice(0, i))
      if (i >= text.length) stopTyping()
    }, 16)
  }

  const canSubmit = goal.trim().length >= 5
  const submit = () => {
    if (!canSubmit) return
    stopTyping()
    onSubmit(goal.trim(), failure)
  }

  return (
    <section className="mx-auto flex min-h-screen w-full max-w-5xl flex-col items-center justify-center gap-5 px-4 py-10 text-center">
      <motion.div
        layoutId="brand"
        className="glass flex items-center gap-2 rounded-full px-4 py-1.5 text-sm text-slate-300"
      >
        <Plane className="size-4 text-sunset-400" />
        <span className="font-display font-bold text-white">TripPilot</span>
        <span className="text-slate-500">·</span>
        <span>budget travel agent</span>
      </motion.div>

      <Headline />

      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5, delay: 0.9 }}
        className="max-w-xl text-base text-slate-400 sm:text-lg"
      >
        Describe your trip in plain words. The agent makes a plan, calls live tools, recovers when one
        fails, and checks its own math against your budget.
      </motion.p>

      <div className="-my-3 w-full max-w-lg"><PaperPlane /></div>

      <motion.div layoutId="goal-card" className="group relative w-full max-w-2xl rounded-3xl">
        {/* glowing focus ring */}
        <div className="pointer-events-none absolute -inset-0.5 rounded-3xl bg-linear-to-r from-sunset-400 via-sunset-600 to-violet-500 opacity-0 blur-md transition-opacity duration-300 group-focus-within:opacity-60" />
        <div className="glass relative rounded-3xl bg-night-900/70 p-3 text-left transition-[border-color] duration-300 group-focus-within:border-sunset-400/40">
          <label htmlFor="goal" className="sr-only">
            Your trip goal
          </label>
          <textarea
            id="goal"
            value={goal}
            onChange={(e) => {
              stopTyping()
              setGoal(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit()
            }}
            rows={3}
            maxLength={500}
            placeholder="e.g. 3 days in Jaipur for 2 people under ₹25,000. We love food and history."
            className="w-full resize-none bg-transparent px-3 py-2 text-base text-white caret-sunset-400 placeholder:text-slate-500 focus:outline-none sm:text-lg"
          />
          <div className="flex flex-col gap-3 border-t border-white/10 px-1 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-center gap-2 text-xs text-slate-400">
              <FlaskConical className="size-4 text-amber-400" />
              Simulate a failure
              <select
                value={failure ?? ''}
                onChange={(e) => setFailure((e.target.value || null) as FailureMode)}
                className="cursor-pointer rounded-lg border border-white/10 bg-night-800 px-2 py-1 text-xs text-slate-200 transition-colors duration-200 hover:border-white/20 focus:border-sunset-400 focus:outline-none"
              >
                <option value="">None</option>
                <option value="weather_down">Weather API times out</option>
                <option value="bad_json">LLM returns broken JSON</option>
              </select>
            </label>

            <div className="flex items-center gap-3 self-end sm:self-auto">
            <span className={`text-[11px] tabular-nums transition-colors duration-200 ${goal.length > 450 ? 'text-amber-200' : 'text-slate-400'}`}>
              {goal.length} / 500
            </span>
            <motion.button
              type="button"
              onClick={submit}
              disabled={!canSubmit}
              whileHover={canSubmit ? { scale: 1.03 } : undefined}
              whileTap={canSubmit ? { scale: 0.94 } : undefined}
              transition={{ type: 'spring', stiffness: 500, damping: 15 }}
              className="group/btn relative overflow-hidden rounded-2xl bg-linear-to-r from-sunset-500 to-sunset-600 px-6 py-3 font-semibold text-night-950 shadow-[0_10px_30px_-8px_rgba(255,110,90,.7)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {/* shimmer sweep */}
              <span className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -translate-x-full -skew-x-12 bg-linear-to-r from-transparent via-white/70 to-transparent transition-transform duration-700 ease-out group-hover/btn:translate-x-[350%]" />
              <span className="relative flex items-center justify-center gap-2">
                Plan my trip <ArrowRight className="size-4 transition-transform duration-300 ease-spring group-hover/btn:translate-x-0.5" />
              </span>
            </motion.button>
            </div>
          </div>
        </div>
      </motion.div>

      <ExampleChips onPick={typeIn} />
      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5, delay: 1.4 }}
        className="flex flex-wrap items-center justify-center gap-1.5 text-xs text-slate-400"
      >
        <kbd className="rounded-md bg-white/10 px-1.5 py-0.5 font-sans text-[10px] font-medium text-slate-200 shadow-[inset_0_-1px_0_rgba(255,255,255,.1)]">Ctrl</kbd>
        <span>+</span>
        <kbd className="rounded-md bg-white/10 px-1.5 py-0.5 font-sans text-[10px] font-medium text-slate-200 shadow-[inset_0_-1px_0_rgba(255,255,255,.1)]">Enter</kbd>
        <span>to start</span>
        <span className="text-slate-500">·</span>
        <span>all costs are LLM estimates</span>
      </motion.p>
    </section>
  )
}
