// Night sky: a slowly drifting gradient, soft glowing orbs and a faint star field.
// Everything moves with transform only, on long loops (14 to 22s).
import { motion, useReducedMotion } from 'motion/react'

const ORBS = [
  { className: 'left-[-10%] top-[-10%] size-[42rem] bg-indigo-600/25', x: [0, 80, 0], y: [0, 60, 0], duration: 20 },
  { className: 'right-[-12%] top-[10%] size-[34rem] bg-sunset-600/20', x: [0, -70, 0], y: [0, 90, 0], duration: 18 },
  { className: 'bottom-[-15%] left-[25%] size-[38rem] bg-sunset-500/15', x: [0, 60, 0], y: [0, -70, 0], duration: 22 },
  { className: 'bottom-[5%] right-[5%] size-[22rem] bg-fuchsia-600/15', x: [0, -40, 0], y: [0, -50, 0], duration: 14 },
]

export default function Background() {
  const reduce = useReducedMotion()
  const loop = (duration: number) =>
    reduce ? { duration: 0 } : { duration, repeat: Infinity, ease: 'easeInOut' as const }

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-night-950">
      {/* drifting gradient wash */}
      <motion.div
        className="absolute -inset-1/2 opacity-80"
        style={{
          background:
            'radial-gradient(40% 35% at 30% 30%, rgba(79,70,229,.35), transparent 70%),' +
            'radial-gradient(35% 30% at 70% 60%, rgba(255,94,126,.18), transparent 70%),' +
            'radial-gradient(45% 40% at 50% 90%, rgba(255,138,76,.12), transparent 70%)',
        }}
        animate={reduce ? undefined : { rotate: [0, 8, 0], x: ['0%', '4%', '0%'], y: ['0%', '-3%', '0%'] }}
        transition={loop(22)}
      />

      {/* glowing orbs */}
      {ORBS.map((orb, i) => (
        <motion.div
          key={i}
          className={`absolute rounded-full blur-3xl ${orb.className}`}
          animate={reduce ? undefined : { x: orb.x, y: orb.y }}
          transition={loop(orb.duration)}
        />
      ))}

      {/* star field: two layers of tiny dots, one twinkling */}
      <div
        className="absolute inset-0 opacity-50"
        style={{
          backgroundImage:
            'radial-gradient(1px 1px at 20px 30px, white, transparent), radial-gradient(1px 1px at 120px 80px, white, transparent),' +
            'radial-gradient(1px 1px at 200px 150px, white, transparent), radial-gradient(1.5px 1.5px at 60px 190px, white, transparent)',
          backgroundSize: '240px 240px',
        }}
      />
      <motion.div
        className="absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(1.5px 1.5px at 90px 40px, #ffd09e, transparent), radial-gradient(1px 1px at 170px 210px, white, transparent)',
          backgroundSize: '310px 310px',
        }}
        animate={reduce ? undefined : { opacity: [0.2, 0.7, 0.2] }}
        transition={loop(6)}
      />

      {/* vignette so content stays readable */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(5,7,15,.85))]" />
    </div>
  )
}
