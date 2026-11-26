// Example goals that float gently. Clicking one types it into the goal box.
import { motion } from 'motion/react'

const EXAMPLES = [
  { label: 'Jaipur, food and history', text: 'Plan a 3-day trip to Jaipur for 2 people under ₹25,000. We love food and history.' },
  { label: 'Jaipur on a tight budget', text: '3 days in Jaipur for 2 people, total budget ₹7,000. We love history and street food.' },
  { label: 'Lisbon in dollars', text: '4 days in Lisbon for 2 people under $1500. We like museums and seafood.' },
  { label: 'Udaipur lakes', text: '2 days in Udaipur for 2 people under ₹15,000, we like lakes and palaces.' },
]

export default function ExampleChips({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="flex flex-wrap justify-center gap-2.5">
      {EXAMPLES.map((ex, i) => (
        <motion.button
          key={ex.label}
          type="button"
          onClick={() => onPick(ex.text)}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: [0, -5, 0] }}
          transition={{
            opacity: { duration: 0.3, delay: 1.1 + i * 0.08 },
            y: { duration: 3.2 + i * 0.7, repeat: Infinity, ease: 'easeInOut', delay: i * 0.4 },
          }}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          className="glass rounded-full px-4 py-2 text-sm text-slate-300 transition-[color,border-color,box-shadow] duration-200 hover:border-sunset-400/50 hover:text-white hover:shadow-[0_8px_24px_-10px_rgba(255,138,76,.6)]"
        >
          {ex.label}
        </motion.button>
      ))}
    </div>
  )
}
