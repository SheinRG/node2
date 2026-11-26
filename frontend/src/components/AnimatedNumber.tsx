// A number that counts up (or down) to its new value.
import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { useEffect } from 'react'

type Props = { value: number; format: (n: number) => string; duration?: number; className?: string }

export default function AnimatedNumber({ value, format, duration = 1.1, className }: Props) {
  const mv = useMotionValue(0)
  const text = useTransform(mv, (v) => format(v))

  useEffect(() => {
    const controls = animate(mv, value, { duration, ease: [0.16, 1, 0.3, 1] })
    return () => controls.stop()
  }, [mv, value, duration])

  return <motion.span className={className}>{text}</motion.span>
}
