import React, { useState, useEffect, useRef } from 'react'
import './PresentationModal.css'

import comic1 from '../assets/comic_1_trimmed.png'
import comic2 from '../assets/comic_2_trimmed.png'
import comic3 from '../assets/comic_3_trimmed.png'

const PresentationModal = ({ isOpen, onClose, t }) => {
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0)
  const [isFading, setIsFading] = useState(false)
  const timeoutRef = useRef(null)

  const slides = [
    {
      image: comic1,
      alt: t('comic1Alt'),
      text: t('presentationParagraph1'),
    },
    {
      image: comic2,
      alt: t('comic2Alt'),
      text: t('presentationParagraph2'),
    },
    {
      image: comic3,
      alt: t('comic3Alt'),
      text: t('presentationParagraph3'),
    },
  ]

  const currentSlide = slides[currentSlideIndex]

  const fadeDuration = 250 // milliseconds

  const handleSlideChange = (newIndex) => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
    }
    setIsFading(true)
    timeoutRef.current = setTimeout(() => {
      setCurrentSlideIndex(newIndex)
      setIsFading(false)
    }, fadeDuration)
  }

  const goToNextSlide = () => {
    const newIndex = (currentSlideIndex + 1) % slides.length
    handleSlideChange(newIndex)
  }

  const goToPreviousSlide = () => {
    const newIndex = (currentSlideIndex - 1 + slides.length) % slides.length
    handleSlideChange(newIndex)
  }

  // Reset slide index and fading state when modal is closed and then reopened
  useEffect(() => {
    if (isOpen) {
      setCurrentSlideIndex(0)
      setIsFading(false)
    }
  }, [isOpen])

  // Clear timeout on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [])

  const progressPct = Math.round(((currentSlideIndex + 1) / slides.length) * 100)

  return (
    <div className={`modal-overlay ${isOpen ? 'open' : ''}`} onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className={`modal-body ${isFading ? 'fade-out' : ''}`}>
          <img src={currentSlide.image} alt={currentSlide.alt} className="comic-illustration" />
          <p>{currentSlide.text}</p>
        </div>
        <div className="modal-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPct}>
          <div className="modal-progress__fill" style={{ width: `${progressPct}%` }} />
        </div>
        <div className="modal-navigation">
          <button onClick={goToPreviousSlide} disabled={isFading || currentSlideIndex === 0}>
            {t('presentationPrev')}
          </button>
          <span>{currentSlideIndex + 1} / {slides.length}</span>
          <button onClick={goToNextSlide} disabled={isFading || currentSlideIndex === slides.length - 1}>
            {t('presentationNext')}
          </button>
        </div>
      </div>
    </div>
  )
}

export default PresentationModal
