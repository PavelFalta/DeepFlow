import { forwardRef, useCallback, useImperativeHandle, useRef } from 'react'
import { motion, useAnimation } from 'motion/react'

const MotionPath = motion.path

const VARIANTS = {
  normal: {
    opacity: 1,
    pathLength: 1,
    pathOffset: 0,
    transition: {
      duration: 0.35,
      opacity: { duration: 0.1 },
    },
  },
  animate: {
    opacity: [0, 1],
    pathLength: [0, 1],
    pathOffset: [1, 0],
    transition: {
      duration: 0.55,
      ease: 'linear',
      opacity: { duration: 0.1 },
    },
  },
}

export const ImportAnimatedIcon = forwardRef(function ImportAnimatedIcon(
  { size = 20, className, onMouseEnter, onMouseLeave, ...props },
  ref
) {
  const controls = useAnimation()
  const isControlledRef = useRef(false)

  useImperativeHandle(ref, () => {
    isControlledRef.current = true
    return {
      startAnimation: () => controls.start('animate'),
      stopAnimation: () => controls.start('normal'),
    }
  })

  const handleMouseEnter = useCallback(
    (e) => {
      if (isControlledRef.current) {
        onMouseEnter?.(e)
      } else {
        controls.start('animate')
      }
    },
    [controls, onMouseEnter]
  )

  const handleMouseLeave = useCallback(
    (e) => {
      if (isControlledRef.current) {
        onMouseLeave?.(e)
      } else {
        controls.start('normal')
      }
    },
    [controls, onMouseLeave]
  )

  return (
    <svg
      className={className}
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width={size}
      xmlns="http://www.w3.org/2000/svg"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      {...props}
    >
      <MotionPath
        animate={controls}
        d="M12 3v10"
        initial="normal"
        variants={VARIANTS}
      />
      <MotionPath
        animate={controls}
        d="M8.5 10.5 12 13.95l3.5-3.45"
        initial="normal"
        variants={VARIANTS}
      />
      <MotionPath
        animate={controls}
        d="M4 20h16"
        initial="normal"
        variants={VARIANTS}
      />
    </svg>
  )
})

