import React from 'react';
import './PresentationModal.css'; // We'll create this CSS file later

import comic1 from '../assets/comic_1_trimmed.png';
import comic2 from '../assets/comic_2_trimmed.png';
import comic3 from '../assets/comic_3_trimmed.png';

const PresentationModal = ({ isOpen, onClose, t }) => {
  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close-button" onClick={onClose} aria-label={t('closeButtonAria')}>
          &times;
        </button>
        <div className="modal-body">
          <img src={comic1} alt={t('comic1Alt')} className="comic-illustration" />
          <p>{t('presentationParagraph1')}</p>
          <img src={comic2} alt={t('comic2Alt')} className="comic-illustration" />
          <p>{t('presentationParagraph2')}</p>
          <img src={comic3} alt={t('comic3Alt')} className="comic-illustration" />
          <p>{t('presentationParagraph3')}</p>
        </div>
      </div>
    </div>
  );
};

export default PresentationModal;
