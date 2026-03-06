export function ImportScreen({ t }) {
  return (
    <div className="screen">
      <h1 className="screen-h1">{t('importTitle')}</h1>
      <p className="screen-lead">{t('importDesc')}</p>
      <div className="screen-note">{t('comingSoon')}</div>
    </div>
  )
}

