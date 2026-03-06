import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'

import exampleImage from '../assets/image.png'
import deepflowComicsImage from '../assets/deepflow_comics.jpg'

const MotionDiv = motion.div
const MotionSection = motion.section

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function getInitialSlideIndex({ slideCount }) {
  try {
    const url = new URL(window.location.href)
    const fromParam = Number(url.searchParams.get('slide'))
    if (Number.isFinite(fromParam) && fromParam > 0) {
      return clamp(Math.floor(fromParam) - 1, 0, slideCount - 1)
    }
  } catch {
    // ignore
  }
  return 0
}

export function PresentationScreen({ t }) {
  const slides = useMemo(
    () => [
      {
        title: 'DeepFlow',
        lead: t('presentationLead'),
        bullets: [t('presentationSlide1Bullet1'), t('presentationSlide1Bullet2'), t('presentationSlide1Bullet3')],
        transitionAxis: 'x',
      },
      {
        title: t('presentationSlide2Title'),
        lead: t('presentationSlide2Lead'),
        bullets: [t('presentationSlide2Bullet1'), t('presentationSlide2Bullet2'), t('presentationSlide2Bullet3')],
        transitionAxis: 'y',
        media: {
          src: exampleImage,
          alt: 'Example image',
          fit: 'contain',
        },
      },
      {
        title: t('presentationSlide3Title'),
        lead: t('presentationSlide3Lead'),
        bullets: [t('presentationSlide3Bullet1'), t('presentationSlide3Bullet2'), t('presentationSlide3Bullet3')],
        transitionAxis: 'x',
      },
      {
        title: t('presentationSlide4Title'),
        lead: t('presentationSlide4Lead'),
        bullets: [t('presentationSlide4Bullet1'), t('presentationSlide4Bullet2')],
        transitionAxis: 'y',
      },
      {
        title: t('presentationSlideComicsTitle'),
        lead: t('presentationSlideComicsLead'),
        bullets: [],
        transitionAxis: 'y',
        layout: 'media',
        media: {
          src: deepflowComicsImage,
          alt: 'DeepFlow comics: signals, anomalies, and real-time correction',
          fit: 'contain',
        },
      },
    ],
    [t]
  )

  const [index, setIndex] = useState(() => getInitialSlideIndex({ slideCount: slides.length }))
  const [direction, setDirection] = useState(1)
  const [hoverIntent, setHoverIntent] = useState(null)

  const safeIndex = clamp(index, 0, slides.length - 1)
  const canGoPrev = safeIndex > 0
  const canGoNext = safeIndex < slides.length - 1

  const tiltDeg =
    hoverIntent === 'right' && canGoNext ? -1.8 : hoverIntent === 'left' && canGoPrev ? 1.8 : 0

  useEffect(() => {
    try {
      const url = new URL(window.location.href)
      url.searchParams.set('slide', String(safeIndex + 1))
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    } catch {
      // ignore
    }
  }, [safeIndex])

  const goPrev = useCallback(() => {
    if (!canGoPrev) return
    setDirection(-1)
    setIndex((i) => clamp(i - 1, 0, slides.length - 1))
  }, [canGoPrev, slides.length])

  const goNext = useCallback(() => {
    if (!canGoNext) return
    setDirection(1)
    setIndex((i) => clamp(i + 1, 0, slides.length - 1))
  }, [canGoNext, slides.length])

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return

      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault()
        goNext()
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault()
        goPrev()
      } else if (e.key === 'Home') {
        e.preventDefault()
        setIndex(0)
      } else if (e.key === 'End') {
        e.preventDefault()
        setIndex(slides.length - 1)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [goNext, goPrev, slides.length])

  const slide = slides[safeIndex]
  const transitionAxis = slide?.transitionAxis === 'y' ? 'y' : 'x'

  return (
    <div className="presentation">
      <div className="presentation-deck" aria-label={t('presentationTitle')}>
        <button
          type="button"
          className="deck-zone deck-zone--left"
          aria-label="Previous slide"
          onMouseEnter={() => setHoverIntent('left')}
          onMouseLeave={() => setHoverIntent(null)}
          onFocus={() => setHoverIntent('left')}
          onBlur={() => setHoverIntent(null)}
          onClick={goPrev}
          disabled={!canGoPrev}
        />
        <div
          className="deck-zone deck-zone--safe"
          onMouseEnter={() => setHoverIntent(null)}
          onMouseLeave={() => setHoverIntent(null)}
          aria-hidden="true"
        />
        <button
          type="button"
          className="deck-zone deck-zone--right"
          aria-label="Next slide"
          onMouseEnter={() => setHoverIntent('right')}
          onMouseLeave={() => setHoverIntent(null)}
          onFocus={() => setHoverIntent('right')}
          onBlur={() => setHoverIntent(null)}
          onClick={goNext}
          disabled={!canGoNext}
        />

        <MotionDiv
          className="deck-card"
          animate={{ rotateZ: tiltDeg }}
          transition={{ type: 'spring', stiffness: 280, damping: 22, mass: 0.6 }}
        >
          <AnimatePresence mode="wait" initial={false} custom={{ direction, axis: transitionAxis }}>
            <MotionSection
              key={safeIndex}
              className="slide"
              aria-label={`${t('presentationSlideAria')} ${safeIndex + 1}`}
              custom={{ direction, axis: transitionAxis }}
              initial="enter"
              animate="center"
              exit="exit"
              variants={{
                enter: ({ direction: dir, axis }) =>
                  axis === 'y'
                    ? { y: dir > 0 ? 70 : -70, opacity: 0, scale: 0.985 }
                    : { x: dir > 0 ? 90 : -90, opacity: 0, scale: 0.985 },
                center: { x: 0, y: 0, opacity: 1, scale: 1 },
                exit: ({ direction: dir, axis }) =>
                  axis === 'y'
                    ? { y: dir > 0 ? -70 : 70, opacity: 0, scale: 0.985 }
                    : { x: dir > 0 ? -90 : 90, opacity: 0, scale: 0.985 },
              }}
              transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <div
                className={
                  slide.layout === 'media'
                    ? 'slide-grid slide-grid--media'
                    : slide.media
                      ? 'slide-grid'
                      : 'slide-grid slide-grid--text'
                }
              >
                <div className="slide-text">
                  <h1 className="slide-title">{slide.title}</h1>
                  {slide.lead ? <p className="slide-lead">{slide.lead}</p> : null}
                  {slide.bullets?.length ? (
                    <ul className="slide-bullets">
                      {slide.bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                {slide.media ? (
                  <figure className="slide-media">
                    <img
                      className="slide-media-img"
                      src={slide.media.src}
                      alt={slide.media.alt}
                      style={{ objectFit: slide.media.fit || 'contain' }}
                    />
                  </figure>
                ) : null}
              </div>
            </MotionSection>
          </AnimatePresence>
        </MotionDiv>

        <div className="presentation-counter presentation-counter--bottom" aria-hidden="true">
          {safeIndex + 1} / {slides.length}
        </div>
      </div>
    </div>
  )
}

