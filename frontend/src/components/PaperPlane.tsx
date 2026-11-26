// A paper plane flying along a dotted curve. The trail draws itself (pathLength on a mask, because
// the dotted line already uses stroke-dasharray). The plane is an HTML element on top of the SVG:
// its x, y and rotation come from the real path geometry each frame and are applied as a CSS
// transform, which the browser composites without repainting (unlike transforms inside an SVG).
import { animate, motion, useMotionValue, useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'

const PATH = 'M 24 128 C 130 18, 250 160, 352 78 S 520 14, 578 46'
const VIEW_W = 600

export default function PaperPlane() {
  const reduce = useReducedMotion()
  const svgRef = useRef<SVGSVGElement>(null)
  const pathRef = useRef<SVGPathElement>(null)
  const progress = useMotionValue(0)
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const rotate = useMotionValue(0)

  useEffect(() => {
    const path = pathRef.current
    const svg = svgRef.current
    if (!path || !svg) return
    const length = path.getTotalLength()
    const place = (p: number) => {
      const scale = svg.clientWidth / VIEW_W // SVG units -> CSS pixels
      const a = path.getPointAtLength(p * length)
      const b = path.getPointAtLength(Math.min(p * length + 1, length))
      x.set(a.x * scale)
      y.set(a.y * scale)
      rotate.set((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI)
    }
    if (reduce) {
      place(0.6)
      return
    }
    place(0)
    const unsubscribe = progress.on('change', place)
    const flight = animate(progress, [0, 1], {
      duration: 6.5,
      ease: 'easeInOut',
      repeat: Infinity,
      repeatDelay: 1,
      delay: 1.4,
    })
    return () => {
      unsubscribe()
      flight.stop()
    }
  }, [reduce, progress, x, y, rotate])

  return (
    <div className="relative w-full" aria-hidden>
      <svg ref={svgRef} viewBox="0 0 600 160" className="block h-auto w-full overflow-visible">
        <defs>
          <linearGradient id="trail-gradient" x1="0" x2="1">
            <stop offset="0" stopColor="#ffb36b" stopOpacity="0.25" />
            <stop offset="1" stopColor="#ff5e7e" />
          </linearGradient>
          <mask id="trail-mask">
            <motion.path
              d={PATH}
              fill="none"
              stroke="white"
              strokeWidth="8"
              initial={{ pathLength: reduce ? 1 : 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1.8, ease: 'easeInOut', delay: 0.3 }}
            />
          </mask>
        </defs>
        <path
          ref={pathRef}
          d={PATH}
          fill="none"
          stroke="url(#trail-gradient)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray="0.5 9"
          mask="url(#trail-mask)"
        />
        <circle cx="24" cy="128" r="4" fill="#ffb36b" />
        <circle cx="578" cy="46" r="10" fill="#ff5e7e" fillOpacity="0.2" />
        <circle cx="578" cy="46" r="4.5" fill="#ff5e7e" />
      </svg>

      {/* the plane: a 30x20 box whose center rides the path */}
      <motion.div className="absolute top-0 left-0 -mt-[10px] -ml-[15px] h-5 w-[30px]" style={{ x, y, rotate }}>
        <svg viewBox="-15 -10 30 20" className="size-full overflow-visible">
          <path d="M -13 -9 L 15 0 L -13 9 L -7 0 Z" fill="white" />
          <path d="M -7 0 L 15 0" stroke="#c7d2fe" strokeWidth="1.2" />
          <path d="M -13 9 L -7 0" fill="none" stroke="#c7d2fe" strokeWidth="1" />
        </svg>
      </motion.div>
    </div>
  )
}
