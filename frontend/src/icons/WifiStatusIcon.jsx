import { motion, useAnimation } from 'motion/react'
import { useEffect, useRef } from 'react'

const WIFI_LEVELS = [
  { d: 'M12 20h.01', initialOpacity: 1, delay: 0 },
  { d: 'M8.5 16.429a5 5 0 0 1 7 0', initialOpacity: 1, delay: 0.1 },
  { d: 'M5 12.859a10 10 0 0 1 14 0', initialOpacity: 1, delay: 0.2 },
  { d: 'M2 8.82a15 15 0 0 1 20 0', initialOpacity: 1, delay: 0.3 },
]

export function WifiStatusIcon({ status = 'connected', size = 16, className }) {
  const controls = useAnimation()
  const runRef = useRef(false)
  const MotionPath = motion.path

  useEffect(() => {
    runRef.current = status === 'connecting'

    const run = async () => {
      // initial state
      await controls.start('fadeIn')
      while (runRef.current) {
        await controls.start('fadeOut')
        if (!runRef.current) break
        await controls.start('fadeIn')
      }
    }

    run()
    return () => {
      runRef.current = false
      controls.start('fadeIn')
    }
  }, [controls, status])

  const colorClass = status === 'connecting' ? 'wifi wifi--connecting' : 'wifi wifi--connected'

  return (
    <svg
      className={[className, 'wifi', colorClass].filter(Boolean).join(' ')}
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width={size}
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {WIFI_LEVELS.map((level, index) => (
        <MotionPath
          key={index}
          animate={controls}
          d={level.d}
          initial={{ opacity: level.initialOpacity }}
          variants={{
            fadeOut: {
              opacity: index === 0 ? 1 : 0,
              transition: { duration: 0.2 },
            },
            fadeIn: {
              opacity: 1,
              transition: {
                type: 'spring',
                stiffness: 300,
                damping: 20,
                delay: level.delay,
              },
            },
          }}
        />
      ))}
    </svg>
  )
}

