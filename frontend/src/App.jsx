import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import '@theme-toggles/react/css/Classic.css'
import { Classic } from '@theme-toggles/react'
import { ChevronDown, Home } from 'lucide-react'
import { MonitorScreen } from './screens/MonitorScreen'
import { ImportScreen } from './screens/ImportScreen'
import { ActivityAnimatedIcon } from './icons/ActivityAnimatedIcon'
import { ImportAnimatedIcon } from './icons/ImportAnimatedIcon'
import { ChartSplineAnimatedIcon } from './icons/ChartSplineAnimatedIcon'
import './App.css'

const THEME_STORAGE_KEY = 'deepflow-theme'
const LANG_STORAGE_KEY = 'deepflow-lang'
const THEME_TOGGLE_DURATION_MS = 750

function getSystemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light'
}

function getReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
}

function ThemeOverlay({ state }) {
  const overlayRoot = document.getElementById('overlay')
  if (!overlayRoot) return null

  const className = [
    'theme-overlay',
    state.isPreviewing ? 'theme-overlay--preview' : '',
    !state.isPreviewing && state.isToggled ? 'theme-overlay--toggled' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return createPortal(<div className={className} aria-hidden="true" />, overlayRoot)
}

function NavOverlay({ runId, durationMs }) {
  const overlayRoot = document.getElementById('overlay')
  if (!overlayRoot) return null

  return createPortal(
    <div
      key={runId}
      className="nav-overlay"
      style={{ '--nav-overlay-duration': `${durationMs}ms` }}
      aria-hidden="true"
    />,
    overlayRoot
  )
}

const STRINGS = {
  en: {
    brandSubtitle: 'Medical data workflows for analysis and monitoring.',
    startTitle: 'Start a session',
    startHint: 'Choose how you want to bring data into DeepFlow.',
    importTitle: 'Import data',
    importDesc: 'Upload files for offline review and analysis.',
    monitorTitle: 'Connect to monitor',
    monitorDesc: 'Stream measurements in real time from a bedside device.',
    monitorScreenTitle: 'Monitor',
    monitorAria: 'Live monitor graphs',
    chartAbp: 'ABP',
    chartIcp: 'ICP',
    chartLive: 'Live',
    statsTitle: 'Signal summary',
    statSys: 'Systolic',
    statDia: 'Diastolic',
    statMap: 'MAP',
    statNow: 'Now',
    unitMmhg: 'mmHg',
    comingSoon: 'Coming soon.',
  },
  cs: {
    brandSubtitle: 'Pracovní postupy pro lékařská data: analýza a monitoring.',
    startTitle: 'Začít relaci',
    startHint: 'Zvolte, jak chcete data do DeepFlow přivést.',
    importTitle: 'Importovat data',
    importDesc: 'Nahrajte soubory pro offline kontrolu a analýzu.',
    monitorTitle: 'Připojit monitor',
    monitorDesc: 'Streamujte měření v reálném čase z přístroje u lůžka.',
    monitorScreenTitle: 'Monitor',
    monitorAria: 'Živé grafy monitoru',
    chartAbp: 'ABP',
    chartIcp: 'ICP',
    chartLive: 'Živě',
    statsTitle: 'Souhrn signálů',
    statSys: 'Systolický',
    statDia: 'Diastolický',
    statMap: 'MAP',
    statNow: 'Teď',
    unitMmhg: 'mmHg',
    comingSoon: 'Již brzy.',
  },
}

function App() {
  const initial = useMemo(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') {
      return { theme: saved, isUserSelected: true }
    }
    return { theme: getSystemTheme(), isUserSelected: false }
  }, [])

  const [theme, setTheme] = useState(initial.theme)
  const [isUserSelectedTheme, setIsUserSelectedTheme] = useState(initial.isUserSelected)
  const [lang, setLang] = useState(() => {
    const saved = localStorage.getItem(LANG_STORAGE_KEY)
    return saved === 'cs' ? 'cs' : 'en'
  })
  const [screen, setScreen] = useState('home')
  const [trayState, setTrayState] = useState({ collapsed: false, reason: null })
  const scrollStateRef = useRef({ lastY: 0 })
  const trayInteractionRef = useRef({ suppressUntil: 0, lastManualOpenY: 0 })
  const trayStateRef = useRef(trayState)
  const autoCollapseRef = useRef({ atY: 0, atTime: 0 })
  const brandIconRef = useRef(null)
  const importIconRef = useRef(null)
  const activityIconRef = useRef(null)

  const [overlayState, setOverlayState] = useState({
    isToggled: initial.theme === 'dark',
    isPreviewing: false,
    isInteractive: true,
  })

  const [navOverlay, setNavOverlay] = useState({
    isActive: false,
    isInteractive: true,
    runId: 0,
  })
  const [contentIsHidden, setContentIsHidden] = useState(false)

  const motionDurationMs = useMemo(
    () => (getReducedMotion() ? 0 : THEME_TOGGLE_DURATION_MS),
    []
  )

  const fadeDurationMs = motionDurationMs === 0 ? 0 : 140
  const fadeBeforeSweepMs = motionDurationMs === 0 ? 0 : 110

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    if (isUserSelectedTheme) {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } else {
      localStorage.removeItem(THEME_STORAGE_KEY)
    }
  }, [theme, isUserSelectedTheme])

  useEffect(() => {
    document.documentElement.lang = lang === 'cs' ? 'cs' : 'en'
    localStorage.setItem(LANG_STORAGE_KEY, lang)
  }, [lang])

  useEffect(() => {
    if (isUserSelectedTheme) return
    const mql = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mql) return

    const handler = (event) => {
      const next = event.matches ? 'dark' : 'light'
      setTheme(next)
      setOverlayState((s) => ({ ...s, isToggled: next === 'dark' }))
    }
    if (mql.addEventListener) {
      mql.addEventListener('change', handler)
      return () => mql.removeEventListener('change', handler)
    }

    mql.addListener?.(handler)
    return () => mql.removeListener?.(handler)
  }, [isUserSelectedTheme])

  const isDark = theme === 'dark'
  const t = (key) => STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key

  const navigateWithWipe = (nextScreen) => {
    if (!navOverlay.isInteractive) return
    const durationMs = motionDurationMs

    setContentIsHidden(true)

    const startSweep = () => {
      setNavOverlay((s) => ({ isActive: true, isInteractive: false, runId: s.runId + 1 }))

      const halfway = window.setTimeout(
        () => setScreen(nextScreen),
        Math.max(0, durationMs * 0.35)
      )

      const reveal = window.setTimeout(() => {
        setContentIsHidden(false)
      }, Math.max(0, durationMs * 0.55))

      const done = window.setTimeout(() => {
        setNavOverlay((s) => ({ ...s, isActive: false, isInteractive: true }))
        window.clearTimeout(halfway)
        window.clearTimeout(reveal)
      }, durationMs)

      if (durationMs === 0) {
        window.clearTimeout(halfway)
        window.clearTimeout(reveal)
        window.clearTimeout(done)
        setScreen(nextScreen)
        setNavOverlay((s) => ({ ...s, isActive: false, isInteractive: true }))
        setContentIsHidden(false)
      }
    }

    if (fadeBeforeSweepMs === 0) {
      startSweep()
    } else {
      window.setTimeout(startSweep, fadeBeforeSweepMs)
    }
  }

  useEffect(() => {
    trayStateRef.current = trayState
  }, [trayState])

  useEffect(() => {
    const onScroll = () => {
      const now = performance.now()
      if (now < trayInteractionRef.current.suppressUntil) {
        scrollStateRef.current.lastY = window.scrollY || 0
        return
      }

      const y = window.scrollY || 0
      const { lastY } = scrollStateRef.current
      const delta = y - lastY
      scrollStateRef.current.lastY = y

      if (Math.abs(delta) < 10) return

      const currentTray = trayStateRef.current

      // Collapse on scroll down past a small threshold
      const isEligibleToAutoCollapse =
        currentTray.reason !== 'manual' &&
        y > 24 &&
        y - (trayInteractionRef.current.lastManualOpenY || 0) > 40

      if (delta > 0 && isEligibleToAutoCollapse && !currentTray.collapsed) {
        autoCollapseRef.current = { atY: y, atTime: now }
        trayInteractionRef.current.suppressUntil = now + 350
        setTrayState({ collapsed: true, reason: 'auto' })
        return
      }

      // Re-open only if it was auto-collapsed
      if (delta < 0 && currentTray.collapsed && currentTray.reason === 'auto') {
        const movedUp = autoCollapseRef.current.atY - y
        const ageMs = now - autoCollapseRef.current.atTime
        if (movedUp > 24 && ageMs > 120) {
          trayInteractionRef.current.suppressUntil = now + 350
          setTrayState({ collapsed: false, reason: null })
        }
      }
    }

    scrollStateRef.current.lastY = window.scrollY || 0
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const isTrayCollapsed = trayState.collapsed

  return (
    <div className="app-shell">
      <header className={isTrayCollapsed ? 'app-header app-header--collapsed' : 'app-header'} aria-label="DeepFlow">
        <div
          className={isTrayCollapsed ? 'tray tray--collapsed' : 'tray'}
          onMouseEnter={() => brandIconRef.current?.startAnimation?.()}
          onMouseLeave={() => brandIconRef.current?.stopAnimation?.()}
        >
          <div className="header-row">
            <div className="brand">
              <div className="brand-mark" aria-hidden="true">
                <ChartSplineAnimatedIcon
                  ref={brandIconRef}
                  className="brand-mark-icon"
                  size={20}
                  aria-hidden="true"
                />
              </div>
              <div className="brand-text">
                <div className="brand-title">DeepFlow</div>
                <div className="brand-subtitle">{t('brandSubtitle')}</div>
              </div>
            </div>

            <div className="tray-actions" aria-label="Preferences">
              {screen !== 'home' ? (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Go to home"
                  onClick={() => navigateWithWipe('home')}
                >
                  <Home size={18} aria-hidden="true" />
                </button>
              ) : null}

              <button
                type="button"
                className="lang-toggle"
                aria-label={lang === 'en' ? 'Switch to Czech' : 'Switch to English'}
                onClick={() => {
                  const next = lang === 'en' ? 'cs' : 'en'
                  setLang(next)
                }}
              >
                <span className="lang-pill" data-lang={lang} aria-hidden="true" />
                <span className="lang-label" data-active={lang === 'en' ? 'true' : 'false'}>
                  EN
                </span>
                <span className="lang-label" data-active={lang === 'cs' ? 'true' : 'false'}>
                  CZ
                </span>
              </button>

              <Classic
                className="theme-switch"
                duration={motionDurationMs}
                toggled={isDark}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                onMouseEnter={() => {
                  if (!overlayState.isInteractive) return
                  setOverlayState((s) => ({ ...s, isPreviewing: true }))
                }}
                onMouseLeave={() => {
                  setOverlayState((s) => ({ ...s, isPreviewing: false }))
                }}
                onToggle={(toggled) => {
                  if (!overlayState.isInteractive) return
                  setOverlayState((s) => ({
                    ...s,
                    isPreviewing: false,
                    isToggled: toggled,
                  }))
                  setIsUserSelectedTheme(true)
                  setTheme(toggled ? 'dark' : 'light')
                }}
              />
            </div>
          </div>
        </div>

        <button
          type="button"
          className="tray-retractor"
          aria-label={isTrayCollapsed ? 'Expand tray' : 'Collapse tray'}
          onClick={() => {
            setTrayState((s) => {
              const nextCollapsed = !s.collapsed
              const now = performance.now()
              trayInteractionRef.current.suppressUntil = now + 500
              if (!nextCollapsed) {
                trayInteractionRef.current.lastManualOpenY = window.scrollY || 0
              }
              return { collapsed: nextCollapsed, reason: nextCollapsed ? 'manual' : null }
            })
          }}
        >
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={isTrayCollapsed ? 'tray-retractor__icon' : 'tray-retractor__icon tray-retractor__icon--open'}
          />
        </button>
      </header>

      <div
        className={contentIsHidden ? 'app-content app-content--hidden' : 'app-content'}
        style={{ '--content-fade-duration': `${fadeDurationMs}ms` }}
      >
        {screen === 'home' ? (
          <main className="landing" aria-label="Start">
            <h1 className="landing-title">{t('startTitle')}</h1>
            <p className="landing-hint">{t('startHint')}</p>

            <div className="action-grid" role="group" aria-label="Data source">
              <button
                type="button"
                className="action-card"
                onMouseEnter={() => importIconRef.current?.startAnimation?.()}
                onMouseLeave={() => importIconRef.current?.stopAnimation?.()}
                onClick={() => navigateWithWipe('import')}
              >
                <span className="action-icon" aria-hidden="true">
                  <ImportAnimatedIcon
                    ref={importIconRef}
                    className="action-icon-svg"
                    size={20}
                    aria-hidden="true"
                  />
                </span>
                <span className="action-content">
                  <span className="action-title">{t('importTitle')}</span>
                  <span className="action-desc">{t('importDesc')}</span>
                </span>
              </button>

              <button
                type="button"
                className="action-card"
                onMouseEnter={() => activityIconRef.current?.startAnimation?.()}
                onMouseLeave={() => activityIconRef.current?.stopAnimation?.()}
                onClick={() => navigateWithWipe('monitor')}
              >
                <span className="action-icon" aria-hidden="true">
                  <ActivityAnimatedIcon
                    ref={activityIconRef}
                    className="action-icon-svg"
                    size={20}
                    aria-hidden="true"
                  />
                </span>
                <span className="action-content">
                  <span className="action-title">{t('monitorTitle')}</span>
                  <span className="action-desc">{t('monitorDesc')}</span>
                </span>
              </button>
            </div>
          </main>
        ) : screen === 'monitor' ? (
          <main className="monitor" aria-label={t('monitorAria')}>
            <MonitorScreen t={t} />
          </main>
        ) : (
          <main className="import" aria-label={t('importTitle')}>
            <ImportScreen t={t} />
          </main>
        )}
        <footer className="app-footer">
          <span className="footer-text">DeepFlow</span>
        </footer>
      </div>

      <ThemeOverlay state={overlayState} />
      {navOverlay.isActive ? (
        <NavOverlay runId={navOverlay.runId} durationMs={motionDurationMs} />
      ) : null}
    </div>
  )
}

export default App
