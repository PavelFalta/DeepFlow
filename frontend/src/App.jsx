import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import '@theme-toggles/react/css/Classic.css'
import { Classic } from '@theme-toggles/react'
import { ChevronDown, Home } from 'lucide-react'
import { MonitorScreen } from './screens/MonitorScreen'
import { ImportScreen } from './screens/ImportScreen'
import PresentationModal from './components/PresentationModal'
import { ActivityAnimatedIcon } from './icons/ActivityAnimatedIcon'
import { ImportAnimatedIcon } from './icons/ImportAnimatedIcon'
import { BrainIcon } from './icons/BrainIcon'
import { CctvIcon } from './icons/CctvIcon'
import { ChartColumnDecreasingIcon } from './icons/ChartColumnDecreasingIcon'
import { ChartSplineAnimatedIcon } from './icons/ChartSplineAnimatedIcon'
import { CircleHelpAnimatedIcon } from './icons/CircleHelpAnimatedIcon'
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

function getScreenFromPathname(pathname) {
  const normalized = (pathname || '/').replace(/\/+$/, '') || '/'
  if (normalized === '/monitor') return 'monitor'
  if (normalized === '/import') return 'import'
  if (normalized === '/presentation') return 'presentation'
  return 'home'
}

function getPathForScreen(screen) {
  if (screen === 'monitor') return '/monitor'
  if (screen === 'import') return '/import'
  if (screen === 'presentation') return '/presentation'
  return '/'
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
    brandSubtitle: 'Deep learning for clinical signal cleaning and reconstruction.',
    startTitle: 'Start The Analysis',
    startHint: 'Choose how you want to bring data into DeepFlow.',
    referencesTitle: 'References',
    importTitle: 'Import data',
    importDesc: 'Upload files for offline review and analysis.',
    importUploadTitle: 'Upload',
    importUploadPick: 'Choose .hdf5 file',
    importDropHint: 'Upload an HDF5 file to analyze using our deep learning models',
    importUploadStart: 'Start import',
    importUploadStartDesc: 'Upload and stream progressive metrics.',
    importUploadUploading: 'Uploading…',
    importUploadProcessing: 'Processing…',
    importUploadFinalizing: 'Finalizing report…',
    importUploadResetAria: 'Reset import',
    importResetLabel: 'Reset',
    importChartsTitle: 'Charts',
    importChartsShow: 'Show',
    importChartsHide: 'Hide',
    importProgressLabel: 'Progress',
    importMetaFile: 'Patient',
    importMetaWindows: 'Windows',
    importMetaWindowLen: 'Window len',
    importLiveTitle: 'Live metrics',
    importLivePreview: 'Preview',
    importLiveFinal: 'Final',
    importMetricMap: 'MAP (10s)',
    importMetricMeanIcp: 'Mean ICP (10s)',
    importMetricCpp: 'CPP (10s)',
    importMetricPrx: 'PRx',
    importMetricCppopt: 'CPPopt',
    importPdfAutoNote: 'Downloading PDF…',
    importPdfDownload: 'Download PDF',
    importPdfDownloadDesc: 'Saves a report file to your computer.',
    importPdfPrint: 'Print',
    importPdfPrintDesc: 'Use browser print dialog.',
    importErrorPrefix: 'Error',
    importReportTitle: 'CPPopt figure',
    importReportToggleShow: 'Show charts',
    importReportToggleHide: 'Hide charts',
    importChartMap: 'MAP over time',
    importChartIcp: 'ICP (10s) over time',
    importChartPrx: 'PRx over time',
    importChartCpp: 'CPP (10s) over time',
    importChartHr: 'Heart rate over time',
    importChartSysDia: 'Systolic / diastolic over time',
    importChartMapInfo: 'Mean arterial pressure (10s window mean, reconstructed ABP).',
    importChartIcpInfo: 'Mean intracranial pressure (10s window mean, reconstructed ICP).',
    importChartPrxInfo: 'PRx: Pearson correlation over the last 5 minutes of 10s means (MAP vs ICP).',
    importChartCppInfo: 'CPP = MAP − ICP (10s). Dashed line shows CPPopt reference.',
    importChartHrInfo: 'Heart rate estimate from ABP peaks (10s). May be unavailable when signal quality is low.',
    importChartSysDiaInfo: 'ABP systolic/diastolic per 10s window (95th/5th percentiles).',
    importChartCppoptInfo: 'Scatter: PRx vs CPP (5-min aligned). Curve: quadratic fit. Vertical line marks CPPopt.',
    importReportFilePill: 'Patient',
    importReportCppoptPill: 'CPPopt',
    importPdfInfoTitle: 'Report info',
    importPdfInfoGeneratedAt: 'Generated at',
    importPdfInfoSoftware: 'Software',
    importPdfInfoPatient: 'Patient',
    importPdfInfoSource: 'Source file',
    importPdfInfoModelsTitle: 'Models used',
    importPdfInfoModelsBody:
      'Signals are processed in 10s windows using the DeepFlow receiver pipeline (masking + imputation models) to reconstruct ABP/ICP. Derived metrics are then computed from the reconstructed signals.',
    importPdfInfoDisclaimerTitle: 'Professional disclaimer',
    importPdfInfoDisclaimerBody:
      'For research and educational use only. Not a medical device. Do not use this report for diagnosis, treatment decisions, or patient management without appropriate clinical validation and oversight.',
    importDonePoints: 'Generated',
    serviceAiModels: 'AI models',
    servicePatientSimulator: 'Patient simulator',
    serviceChartingEngine: 'Charting engine',
    monitorTitle: 'Connect to monitor',
    monitorDesc: 'Stream measurements in real time from a bedside device.',
    monitorScreenTitle: 'Realtime Monitoring',
    monitorAria: 'Live monitor graphs',
    chartAbp: 'ABP',
    chartIcp: 'ICP',
    chartLive: 'Live',
    statsTitle: 'Signal summary',
    statSys: 'Systolic',
    statDia: 'Diastolic',
    statMap: 'MAP',
    statHr: 'Heart rate',
    statCpp: 'CPP',
    statCppopt: 'CPPopt',
    setCppopt: 'Set CPPopt',
    bedPickerOpen: 'Select bed',
    bedPickerTitle: 'Select bed',
    bedPickerSearchPlaceholder: 'Search…',
    statNow: 'Now',
    statAvg10s: '10s avg',
    unitMmhg: 'mmHg',
    unitBpm: 'bpm',
    comingSoon: 'Coming soon.',
    presentationTitle: 'Presentation',
    presentationLead: 'A quick overview of DeepFlow — use arrows or space to move through slides.',
    presentationHint: 'Tip: Arrow keys / Space / Page Up/Down all work. Click to advance.',
    presentationNavAria: 'Slide navigation',
    presentationPrev: 'Previous',
    presentationNext: 'Next',
    presentationSlideAria: 'Slide',
    presentationSlide1Bullet1: 'Import files for offline review and analysis.',
    presentationSlide1Bullet2: 'Connect to a bedside device for live streaming.',
    presentationSlide1Bullet3: 'Keep the UI clean, readable, and fast.',
    presentationSlide2Title: 'Import workflow',
    presentationSlide2Lead: 'Drop in data and review signals with consistent layout and styling.',
    presentationSlide2Bullet1: 'Files → validation → charts.',
    presentationSlide2Bullet2: 'Designed for quick exploration.',
    presentationSlide2Bullet3: 'Ready to extend with processing steps.',
    presentationSlide3Title: 'Live monitoring',
    presentationSlide3Lead: 'Connect to a receiver and view live ABP / ICP traces with summary stats.',
    presentationSlide3Bullet1: 'WebSocket streaming with lightweight UI.',
    presentationSlide3Bullet2: 'Per-signal panels and summary stats.',
    presentationSlide3Bullet3: 'Connection indicator for quick status.',
    presentationSlide4Title: 'Next steps',
    presentationSlide4Lead: 'Iterate: add more slides and wire your presenter controls as needed.',
    presentationSlide4Bullet1: 'Add speaker notes / remote control hooks.',
    presentationSlide4Bullet2: 'Export to a standalone deck later if desired.',
    presentationSlideComicsTitle: 'DeepFlow in practice',
    presentationSlideComicsLead: 'A short story: signals → anomalies → real-time correction.',
    loadingTitle: 'Preparing live monitor',
    loadingQuote1: 'Establishing secure connection…',
    loadingQuote2: 'Connecting to bedside monitor…',
    loadingQuote3: 'Warming up stream buffers…',
    loadingQuote4: 'Loading model weights…',
    loadingQuote5: 'Synchronizing processed trace…',
    presentationParagraph1: 'In clinical practice, doctors rely on parameters computed from ICP and ABP signals for formulating treatment strategy.',
    presentationParagraph2: 'Anomalies in these signals can render the computed parameters compromised.',
    presentationParagraph3: 'DeepFlow provides automatic anomaly detection and removal in ICP and ABP signals in real time using deep learning.',
    comic1Alt: 'Comic 1',
    comic2Alt: 'Comic 2',
    comic3Alt: 'Comic 3',
    closeButtonAria: 'Close modal',
  },
  cs: {
    brandSubtitle: 'Hluboké učení pro čištění a rekonstrukci klinických signálů.',
    startTitle: 'Začít Analýzu',
    startHint: 'Zvolte, jak chcete data do DeepFlow přivést.',
    referencesTitle: 'Zdroje',
    importTitle: 'Importovat data',
    importDesc: 'Nahrajte soubory pro offline kontrolu a analýzu.',
    importUploadTitle: 'Nahrát',
    importUploadPick: 'Vyberte soubor .hdf5',
    importDropHint: 'Nahrajte soubor HDF5 k analýze modely hlubokého učení',
    importUploadStart: 'Spustit import',
    importUploadStartDesc: 'Nahraje soubor a průběžně posílá metriky.',
    importUploadUploading: 'Nahrávám…',
    importUploadProcessing: 'Zpracovávám…',
    importUploadFinalizing: 'Dokončuji report…',
    importUploadResetAria: 'Resetovat import',
    importResetLabel: 'Reset',
    importChartsTitle: 'Grafy',
    importChartsShow: 'Zobrazit',
    importChartsHide: 'Skrýt',
    importProgressLabel: 'Průběh',
    importMetaFile: 'Pacient',
    importMetaWindows: 'Okna',
    importMetaWindowLen: 'Délka okna',
    importLiveTitle: 'Živé metriky',
    importLivePreview: 'Náhled',
    importLiveFinal: 'Finální',
    importMetricMap: 'MAP (10s)',
    importMetricMeanIcp: 'Průměr ICP (10s)',
    importMetricCpp: 'CPP (10s)',
    importMetricPrx: 'PRx',
    importMetricCppopt: 'CPPopt',
    importPdfAutoNote: 'Stahuji PDF…',
    importPdfDownload: 'Stáhnout PDF',
    importPdfDownloadDesc: 'Uloží report do počítače.',
    importPdfPrint: 'Tisk',
    importPdfPrintDesc: 'Otevře dialog tisku v prohlížeči.',
    importErrorPrefix: 'Chyba',
    importReportTitle: 'Graf CPPopt',
    importReportToggleShow: 'Zobrazit grafy',
    importReportToggleHide: 'Skrýt grafy',
    importChartMap: 'MAP v čase',
    importChartIcp: 'ICP (10s) v čase',
    importChartPrx: 'PRx v čase',
    importChartCpp: 'CPP (10s) v čase',
    importChartHr: 'Srdeční frekvence v čase',
    importChartSysDia: 'Systolický / diastolický v čase',
    importChartMapInfo: 'Střední arteriální tlak (průměr za 10s okno, rekonstruované ABP).',
    importChartIcpInfo: 'Střední intrakraniální tlak (průměr za 10s okno, rekonstruované ICP).',
    importChartPrxInfo: 'PRx: Pearsonova korelace za posledních 5 minut z 10s průměrů (MAP vs ICP).',
    importChartCppInfo: 'CPP = MAP − ICP (10s). Přerušovaná čára je reference CPPopt.',
    importChartHrInfo: 'Odhad srdeční frekvence z vrcholů ABP (10s). Při nízké kvalitě signálu může chybět.',
    importChartSysDiaInfo: 'ABP systolický/diastolický v každém 10s okně (95./5. percentil).',
    importChartCppoptInfo: 'Body: PRx vs CPP (zarovnáno na 5 min). Křivka: kvadratický fit. Svislá čára označuje CPPopt.',
    importReportFilePill: 'Pacient',
    importReportCppoptPill: 'CPPopt',
    importPdfInfoTitle: 'Informace o reportu',
    importPdfInfoGeneratedAt: 'Vygenerováno',
    importPdfInfoSoftware: 'Software',
    importPdfInfoPatient: 'Pacient',
    importPdfInfoSource: 'Zdrojový soubor',
    importPdfInfoModelsTitle: 'Použité modely',
    importPdfInfoModelsBody:
      'Signály se zpracovávají v 10s oknech pomocí DeepFlow receiver pipeline (modely pro maskování + imputaci) pro rekonstrukci ABP/ICP. Následně se z rekonstruovaných signálů počítají odvozené metriky.',
    importPdfInfoDisclaimerTitle: 'Odborné upozornění',
    importPdfInfoDisclaimerBody:
      'Pouze pro výzkumné a vzdělávací účely. Nejedná se o zdravotnický prostředek. Nepoužívejte tento report pro diagnostiku, rozhodování o léčbě ani řízení péče o pacienta bez odpovídající klinické validace a odborného dohledu.',
    importDonePoints: 'Vygenerováno',
    serviceAiModels: 'AI modely',
    servicePatientSimulator: 'Simulátor pacienta',
    serviceChartingEngine: 'Engine grafů',
    monitorTitle: 'Připojit monitor',
    monitorDesc: 'Streamujte měření v reálném čase z přístroje u lůžka.',
    monitorScreenTitle: 'Monitoring v reálném čase',
    monitorAria: 'Živé grafy monitoru',
    chartAbp: 'ABP',
    chartIcp: 'ICP',
    chartLive: 'Živě',
    statsTitle: 'Souhrn signálů',
    statSys: 'Systolický',
    statDia: 'Diastolický',
    statMap: 'MAP',
    statHr: 'Srdeční frekvence',
    statCpp: 'CPP',
    statCppopt: 'CPPopt',
    setCppopt: 'Nastavit CPPopt',
    bedPickerOpen: 'Vybrat lůžko',
    bedPickerTitle: 'Vybrat lůžko',
    bedPickerSearchPlaceholder: 'Hledat…',
    statNow: 'Teď',
    statAvg10s: 'Průměr 10s',
    unitMmhg: 'mmHg',
    unitBpm: 'bpm',
    comingSoon: 'Již brzy.',
    presentationTitle: 'Prezentace',
    presentationLead: 'Rychlý přehled DeepFlow — použijte šipky nebo mezerník pro posun.',
    presentationHint: 'Tip: fungují šipky / mezerník / Page Up/Down. Kliknutím přejdete dál.',
    presentationNavAria: 'Navigace snímků',
    presentationPrev: 'Zpět',
    presentationNext: 'Další',
    presentationSlideAria: 'Snímek',
    presentationSlide1Bullet1: 'Importujte soubory pro offline kontrolu a analýzu.',
    presentationSlide1Bullet2: 'Připojte zařízení u lůžka pro živý stream.',
    presentationSlide1Bullet3: 'Čisté, čitelné a rychlé UI.',
    presentationSlide2Title: 'Import workflow',
    presentationSlide2Lead: 'Načtěte data a prohlížejte signály v konzistentním rozložení.',
    presentationSlide2Bullet1: 'Soubory → validace → grafy.',
    presentationSlide2Bullet2: 'Navrženo pro rychlou exploraci.',
    presentationSlide2Bullet3: 'Připravené na další zpracování.',
    presentationSlide3Title: 'Živý monitoring',
    presentationSlide3Lead: 'Připojte receiver a sledujte ABP / ICP v reálném čase se statistikami.',
    presentationSlide3Bullet1: 'WebSocket stream + lehké UI.',
    presentationSlide3Bullet2: 'Panely po signálech a souhrn.',
    presentationSlide3Bullet3: 'Indikátor připojení pro rychlý status.',
    presentationSlide4Title: 'Další kroky',
    presentationSlide4Lead: 'Iterujte: přidejte více snímků a napojte presenter ovládání dle potřeby.',
    presentationSlide4Bullet1: 'Poznámky řečníka / hooky pro dálkové ovládání.',
    presentationSlide4Bullet2: 'Později export do samostatného decku.',
    presentationSlideComicsTitle: 'DeepFlow v praxi',
    presentationSlideComicsLead: 'Krátký příběh: signály → anomálie → oprava v reálném čase.',
    loadingTitle: 'Příprava živého monitoru',
    loadingQuote1: 'Navazuji bezpečné spojení…',
    loadingQuote2: 'Připojuji se k monitoru u lůžka…',
    loadingQuote3: 'Zahřívám stream buffery…',
    loadingQuote4: 'Načítám váhy modelu…',
    loadingQuote5: 'Synchronizuji zpracovanou křivku…',
    presentationParagraph1: 'V klinické praxi se lékaři spoléhají na parametry vypočítané ze signálů ICP a ABP při formulaci léčebné strategie.',
    presentationParagraph2: 'Anomálie v těchto signálech mohou ohrozit správnost vypočítaných parametrů.',
    presentationParagraph3: 'DeepFlow umožňuje automatickou detekci a odstranění anomálií v signálech ICP a ABP v reálném čase pomocí hlubokého učení.',
    comic1Alt: 'Komiks 1',
    comic2Alt: 'Komiks 2',
    comic3Alt: 'Komiks 3',
    closeButtonAria: 'Zavřít modální okno',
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
  const [showPresentationModal, setShowPresentationModal] = useState(false)
  const [screen, setScreen] = useState(() => getScreenFromPathname(window.location.pathname))
  const [trayState, setTrayState] = useState({ collapsed: false, reason: null })
  const scrollStateRef = useRef({ lastY: 0 })
  const trayInteractionRef = useRef({ suppressUntil: 0, lastManualOpenY: 0 })
  const trayStateRef = useRef(trayState)
  const autoCollapseRef = useRef({ atY: 0, atTime: 0 })
  const brandIconRef = useRef(null)
  const importIconRef = useRef(null)
  const activityIconRef = useRef(null)
  const helpIconRef = useRef(null)
  const brainIconRef = useRef(null)
  const cctvIconRef = useRef(null)
  const chartingIconRef = useRef(null)

  const [servicePings, setServicePings] = useState({
    ai: 14,
    sim: 22,
    chart: 9,
  })

  useEffect(() => {

    const ids = {
      ai: { t: 0 },
      sim: { t: 0 },
      chart: { t: 0 },
    }

    const schedule = (key) => {
      const nextDelay = 2000 + Math.round(Math.random() * 1000)
      ids[key].t = window.setTimeout(() => {
        const base = key === 'ai' ? 16 : key === 'sim' ? 26 : 12
        const jitter = key === 'sim' ? 18 : 12
        const next = Math.max(4, Math.round(base + (Math.random() - 0.5) * jitter))
        setServicePings((p) => ({ ...p, [key]: next }))
        schedule(key)
      }, nextDelay)
    }

    schedule('ai')
    schedule('sim')
    schedule('chart')

    return () => {
      window.clearTimeout(ids.ai.t)
      window.clearTimeout(ids.sim.t)
      window.clearTimeout(ids.chart.t)
    }
  }, [])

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
  const [langSwapIsHidden, setLangSwapIsHidden] = useState(false)
  const langSwapTimeoutRef = useRef({ swap: 0 })
  const popNavTimeoutRef = useRef({ id: 0 })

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
    return () => {
      window.clearTimeout(langSwapTimeoutRef.current.swap)
      window.clearTimeout(popNavTimeoutRef.current.id)
    }
  }, [])

  useEffect(() => {
    const onPopState = () => {
      const next = getScreenFromPathname(window.location.pathname)
      if (next === screen) return

      window.clearTimeout(popNavTimeoutRef.current.id)

      if (fadeDurationMs === 0) {
        setScreen(next)
        return
      }

      setContentIsHidden(true)
      popNavTimeoutRef.current.id = window.setTimeout(() => {
        setScreen(next)
        setContentIsHidden(false)
      }, fadeDurationMs)
    }

    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [fadeDurationMs, screen])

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

  const switchLanguageWithFade = (nextLang) => {
    if (nextLang === lang) return

    const durationMs = fadeDurationMs
    window.clearTimeout(langSwapTimeoutRef.current.swap)

    if (durationMs === 0) {
      setLang(nextLang)
      return
    }

    setLangSwapIsHidden(true)
    langSwapTimeoutRef.current.swap = window.setTimeout(() => {
      setLang(nextLang)
      setLangSwapIsHidden(false)
    }, durationMs)
  }

  const navigateWithWipe = (nextScreen) => {
    if (!navOverlay.isInteractive) return
    const durationMs = motionDurationMs

    setContentIsHidden(true)

    const startSweep = () => {
      setNavOverlay((s) => ({ isActive: true, isInteractive: false, runId: s.runId + 1 }))

      const halfway = window.setTimeout(
        () => {
          setScreen(nextScreen)
          window.history.pushState({}, '', getPathForScreen(nextScreen))
        },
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
        window.history.pushState({}, '', getPathForScreen(nextScreen))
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
                className="icon-button"
                aria-label="Open presentation"
                onMouseEnter={() => helpIconRef.current?.startAnimation?.()}
                onMouseLeave={() => helpIconRef.current?.stopAnimation?.()}
                onClick={() => setShowPresentationModal(true)}
              >
                <CircleHelpAnimatedIcon ref={helpIconRef} size={18} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="lang-toggle"
                aria-label={lang === 'en' ? 'Switch to Czech' : 'Switch to English'}
                onClick={() => {
                  const next = lang === 'en' ? 'cs' : 'en'
                  switchLanguageWithFade(next)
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
        className={contentIsHidden || langSwapIsHidden ? 'app-content app-content--hidden' : 'app-content'}
        style={{ '--content-fade-duration': `${fadeDurationMs}ms` }}
      >
        {screen === 'home' ? (
          <main className="landing" aria-label="Start">
            <h1 className="landing-title">{t('startTitle')}</h1>
            <p className="landing-hint">{t('startHint')}</p>

            <div className="action-grid" role="group" aria-label="Data source">
              <button
                type="button"
                className="action-card action-card--import"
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
                className="action-card action-card--monitor"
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
        ) : screen === 'import' ? (
          <main className="import" aria-label={t('importTitle')}>
            <ImportScreen t={t} />
          </main>
        ) : null}
        <footer className="app-footer">
          <div className="footer-text">
            {screen === 'home' ? (
              <section className="footer-references" aria-label={t('referencesTitle')}>
                <div className="footer-references__title">{t('referencesTitle')}</div>
                <ol className="footer-references__list">
                  <li>
                    ROZANEK, Martin; SKOLA, Josef; HORAKOVA, Lenka a TRUKHAN, Valeriia. Effect of artifacts upon the
                    pressure reactivity index. Online. Scientific Reports. 2022, vol. 12, no. 1. ISSN 2045-2322.
                    Dostupné z:{' '}
                    <a href="https://doi.org/10.1038/s41598-022-19101-y" target="_blank" rel="noreferrer">
                      https://doi.org/10.1038/s41598-022-19101-y
                    </a>
                    . [cit. 2026-03-07].
                  </li>
                  <li>
                    LUZIUS A. STEINER; CZOSNYKA, Marek; STEFAN K. PIECHNIK; SMIELEWSKI, Peter; DORIS A. CHATFIELD et
                    al. Continuous monitoring of cerebrovascular pressure reactivity allows determination of optimal
                    cerebral perfusion pressure in patients with traumatic brain injury. Online. Critical Care Medicine.
                    2002, vol. 30, no. 4, s. 733-738. ISSN 0090-3493. Dostupné z:{' '}
                    <a href="https://doi.org/10.1097/00003246-200204000-00002" target="_blank" rel="noreferrer">
                      https://doi.org/10.1097/00003246-200204000-00002
                    </a>
                    . [cit. 2026-03-07].
                  </li>
                  <li>
                    TAS, Jeanette; BEQIRI, Erta; RUUD CR VAN KAAM; CZOSNYKA, Marek; JOSEPH E. DONNELLY et al. Targeting
                    Autoregulation-Guided Cerebral Perfusion Pressure after Traumatic Brain Injury (COGiTATE): A
                    Feasibility Randomized Controlled Clinical Trial. Online. Journal of Neurotrauma. 2021, vol. 38, no.
                    20, s. 2790-2800. ISSN 0897-7151. Dostupné z:{' '}
                    <a href="https://doi.org/10.1089/neu.2021.0197" target="_blank" rel="noreferrer">
                      https://doi.org/10.1089/neu.2021.0197
                    </a>
                    . [cit. 2026-03-07].
                  </li>
                </ol>
              </section>
            ) : null}
            <div className="footer-row">
              <span>
                DeepFlow © {new Date().getFullYear()}
              </span>
              <div className="service-statuses" aria-label="Service statuses">
                <div className="service-statuses__grid" role="list">
                  <div
                    className="service-status"
                    role="listitem"
                    onMouseEnter={() => brainIconRef.current?.startAnimation?.()}
                    onMouseLeave={() => brainIconRef.current?.stopAnimation?.()}
                    aria-label={`${t('serviceAiModels')} ${servicePings.ai} ms`}
                  >
                    <span className="service-dot" aria-hidden="true" />
                    <span className="service-icon" aria-hidden="true">
                      <BrainIcon ref={brainIconRef} size={16} />
                    </span>
                    <span className="service-label">{t('serviceAiModels')}</span>
                    <span className="service-ping">{servicePings.ai} ms</span>
                  </div>

                  <div
                    className="service-status"
                    role="listitem"
                    onMouseEnter={() => cctvIconRef.current?.startAnimation?.()}
                    onMouseLeave={() => cctvIconRef.current?.stopAnimation?.()}
                    aria-label={`${t('servicePatientSimulator')} ${servicePings.sim} ms`}
                  >
                    <span className="service-dot" aria-hidden="true" />
                    <span className="service-icon" aria-hidden="true">
                      <CctvIcon ref={cctvIconRef} size={16} />
                    </span>
                    <span className="service-label">{t('servicePatientSimulator')}</span>
                    <span className="service-ping">{servicePings.sim} ms</span>
                  </div>

                  <div
                    className="service-status"
                    role="listitem"
                    onMouseEnter={() => chartingIconRef.current?.startAnimation?.()}
                    onMouseLeave={() => chartingIconRef.current?.stopAnimation?.()}
                    aria-label={`${t('serviceChartingEngine')} ${servicePings.chart} ms`}
                  >
                    <span className="service-dot" aria-hidden="true" />
                    <span className="service-icon" aria-hidden="true">
                      <ChartColumnDecreasingIcon ref={chartingIconRef} size={16} />
                    </span>
                    <span className="service-label">{t('serviceChartingEngine')}</span>
                    <span className="service-ping">{servicePings.chart} ms</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </footer>
      </div>

      <PresentationModal isOpen={showPresentationModal} onClose={() => setShowPresentationModal(false)} t={t} lang={lang} />
      <ThemeOverlay state={overlayState} />
      {navOverlay.isActive ? (
        <NavOverlay runId={navOverlay.runId} durationMs={motionDurationMs} />
      ) : null}
    </div>
  )
}

export default App
