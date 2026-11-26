// Small animated weather icons, picked from the WMO weather code.
// Sun rays turn slowly, clouds drift, rain and snow fall, storms flash.
//
// Every moving part is its own HTML layer (a motion.div holding a static SVG). Animating
// transforms *inside* an SVG is not composited by the browser: it repaints the whole layer the
// icon sits in (here a large glass card) on every frame. Transforms on HTML elements are cheap.
import { motion } from 'motion/react'
import type { ReactNode } from 'react'

type Kind = 'sun' | 'partly' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm' | 'unknown'

function kindFor(code: number | null): Kind {
  if (code == null) return 'unknown'
  if (code <= 1) return 'sun'
  if (code === 2) return 'partly'
  if (code === 3) return 'cloud'
  if (code === 45 || code === 48) return 'fog'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 95) return 'storm'
  return 'rain'
}

const loop = (duration: number, delay = 0) => ({ duration, repeat: Infinity, ease: 'easeInOut' as const, delay })
const CLOUD = 'M18 40h28a10 10 0 0 0 0-20 14 14 0 0 0-27-3A9 9 0 0 0 18 40z'

/** One full-size layer of the icon. All layers share the same 64x64 coordinate system. */
function Layer({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 64 64" className="absolute inset-0 size-full overflow-visible">
      {children}
    </svg>
  )
}

function Sun({ cx = 32, cy = 30, r = 9 }: { cx?: number; cy?: number; r?: number }) {
  return (
    <>
      <motion.div
        className="absolute inset-0"
        style={{ transformOrigin: `${(cx / 64) * 100}% ${(cy / 64) * 100}%` }}
        animate={{ rotate: 360 }}
        transition={{ duration: 18, repeat: Infinity, ease: 'linear' }}
      >
        <Layer>
          {Array.from({ length: 8 }, (_, i) => (
            <line key={i} x1={cx} y1={cy - r - 4} x2={cx} y2={cy - r - 9} stroke="#ffb36b" strokeWidth="3"
              strokeLinecap="round" transform={`rotate(${i * 45} ${cx} ${cy})`} />
          ))}
        </Layer>
      </motion.div>
      <Layer>
        <circle cx={cx} cy={cy} r={r} fill="#ffb36b" />
      </Layer>
    </>
  )
}

function Cloud({ fill = '#cbd5e1', drift = 3 }: { fill?: string; drift?: number }) {
  return (
    <motion.div className="absolute inset-0" animate={{ x: [0, drift, 0] }} transition={loop(5)}>
      <Layer>
        <path d={CLOUD} fill={fill} />
      </Layer>
    </motion.div>
  )
}

function Drops({ snow = false }: { snow?: boolean }) {
  return (
    <>
      {[22, 32, 42].map((x, i) => (
        <motion.div key={x} className="absolute inset-0" animate={{ y: [0, 8], opacity: [0, 1, 0] }}
          transition={{ ...loop(1.1, i * 0.3), ease: 'easeIn' }}>
          <Layer>
            {snow ? (
              <circle cx={x} cy={46} r="2.2" fill="#e0f2fe" />
            ) : (
              <line x1={x} y1={44} x2={x - 2} y2={50} stroke="#7dd3fc" strokeWidth="2.5" strokeLinecap="round" />
            )}
          </Layer>
        </motion.div>
      ))}
    </>
  )
}

export default function WeatherIcon({ code, size = 48 }: { code: number | null; size?: number }) {
  const kind = kindFor(code)
  let content: ReactNode
  switch (kind) {
    case 'sun':
      content = <Sun />
      break
    case 'partly':
      content = (
        <>
          <Sun cx={24} cy={22} r={8} />
          <Cloud drift={4} />
        </>
      )
      break
    case 'cloud':
      content = <Cloud />
      break
    case 'fog':
      content = (
        <>
          <Cloud fill="#94a3b8" />
          {[46, 52].map((y, i) => (
            <motion.div key={y} className="absolute inset-0" animate={{ x: [-3, 3, -3] }} transition={loop(4, i * 0.6)}>
              <Layer>
                <line x1="16" y1={y} x2="48" y2={y} stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round" />
              </Layer>
            </motion.div>
          ))}
        </>
      )
      break
    case 'rain':
    case 'snow':
      content = (
        <>
          <Cloud fill="#94a3b8" />
          <Drops snow={kind === 'snow'} />
        </>
      )
      break
    case 'storm':
      content = (
        <>
          <Cloud fill="#64748b" />
          <motion.div className="absolute inset-0" animate={{ opacity: [0, 1, 0, 0, 1, 0] }} transition={loop(2.4)}>
            <Layer>
              <path d="M33 40l-6 10h6l-4 9 10-13h-6l4-6z" fill="#fde047" />
            </Layer>
          </motion.div>
        </>
      )
      break
    default:
      content = (
        <Layer>
          <path d={CLOUD} fill="none" stroke="#64748b" strokeWidth="2" strokeDasharray="3 4" />
          <text x="32" y="36" textAnchor="middle" fontSize="12" fill="#64748b" fontWeight="700">?</text>
        </Layer>
      )
  }
  return (
    <div aria-hidden className="relative shrink-0" style={{ width: size, height: size }}>
      {content}
    </div>
  )
}
