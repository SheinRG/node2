// Shared motion settings. Rules: animate only transform, opacity and SVG pathLength;
// springs for movement, short ease-outs for fades; background loops stay slow.
import type { Transition, Variants } from 'motion/react'
import type React from 'react'

export const spring: Transition = { type: 'spring', stiffness: 300, damping: 28 }
export const softSpring: Transition = { type: 'spring', stiffness: 80, damping: 18 }
export const fade: Transition = { duration: 0.2, ease: 'easeOut' }
/** The house curve for entrances and counters; same as --ease-out-expo in index.css. */
export const easeOutExpo = [0.16, 1, 0.3, 1] as const
/** Snappy press feedback for buttons and chips. */
export const press: Transition = { type: 'spring', stiffness: 500, damping: 15 }

/** Rise into place. Pass `custom={index}` to stagger a list. */
export const riseIn: Variants = {
  hidden: { opacity: 0, y: 16 },
  show: (i: number = 0) => ({ opacity: 1, y: 0, transition: { ...spring, delay: i * 0.07 } }),
  exit: { opacity: 0, y: -8, transition: fade },
}

/** Drop in from above, used for plan steps. */
export const dropIn: Variants = {
  hidden: { opacity: 0, y: -14 },
  show: (i: number = 0) => ({ opacity: 1, y: 0, transition: { ...spring, delay: i * 0.08 } }),
  shake: { x: [0, -7, 7, -4, 4, 0], transition: { duration: 0.45 } },
}

/** Slide in from the right, used for the activity feed. */
export const slideIn: Variants = {
  hidden: { opacity: 0, x: 28 },
  show: { opacity: 1, x: 0, transition: spring },
  shake: { opacity: 1, x: [28, 0, -7, 7, -4, 0], transition: { duration: 0.6 } },
}

/** Container that staggers its children. */
export const stagger = (gap = 0.08, delay = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: gap, delayChildren: delay } },
})

/** Sets --mx / --my on the element under the pointer, for the `glass-lit` light. */
export function trackPointer(e: React.PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
}
