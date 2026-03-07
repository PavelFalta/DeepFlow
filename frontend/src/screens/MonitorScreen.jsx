import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { WifiStatusIcon } from '../icons/WifiStatusIcon'
import { listBeds, getReceiverWsBase } from '../api/receiver'
import { UPlotSignalChart } from '../components/UPlotSignalChart'
import { SettingsIcon } from '../icons/SettingsIcon'
import { UserIcon } from '../icons/UserIcon'

const WS_CHUNK_SIZE_SECONDS = 10
const PLAYBACK_CUSHION_SECONDS = 1
const PLAYBACK_PREBUFFER_SECONDS = WS_CHUNK_SIZE_SECONDS + PLAYBACK_CUSHION_SECONDS

const ALERT_CONFIRM_MS = 5000
const HR_ALERT_HI = 150
const HR_ALERT_LO = 40
const MAP_ALERT_HI = 140
const MAP_ALERT_LO = 55
const ICP_ALERT_HI = 25
const CPP_ALERT_LO = 50

function mean(arr) {
  if (!Array.isArray(arr) || !arr.length) return 0
  let s = 0
  let n = 0
  for (let i = 0; i < arr.length; i++) {
    const v = Number(arr[i])
    if (!Number.isFinite(v)) continue
    s += v
    n += 1
  }
  return n ? s / n : 0
}

function stddev(arr) {
  if (!Array.isArray(arr) || arr.length < 2) return 0
  let s = 0
  let n = 0
  for (let i = 0; i < arr.length; i++) {
    const v = Number(arr[i])
    if (!Number.isFinite(v)) continue
    s += v
    n += 1
  }
  if (n < 2) return 0
  const mu = s / n
  let ss = 0
  for (let i = 0; i < arr.length; i++) {
    const v = Number(arr[i])
    if (!Number.isFinite(v)) continue
    const d = v - mu
    ss += d * d
  }
  return Math.round(Math.sqrt(ss / n))
}

function estimateHeartRateFromAbp(buf, sampleRateHz) {
  const sr = Number(sampleRateHz)
  if (!Array.isArray(buf) || buf.length < 20 || !Number.isFinite(sr) || sr <= 0) return 0

  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < buf.length; i++) {
    const v = Number(buf[i])
    if (!Number.isFinite(v)) continue
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi - lo < 5) return 0

  const thr = lo + (hi - lo) * 0.6
  const refractory = Math.max(1, Math.floor(sr * 0.3))
  let peaks = 0
  let lastPeakIdx = -refractory

  for (let i = 1; i < buf.length - 1; i++) {
    const a = Number(buf[i - 1])
    const b = Number(buf[i])
    const c = Number(buf[i + 1])
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) continue
    if (b < thr) continue
    if (b > a && b >= c && i - lastPeakIdx >= refractory) {
      peaks += 1
      lastPeakIdx = i
    }
  }

  const seconds = buf.length / sr
  if (!Number.isFinite(seconds) || seconds <= 0) return 0
  const bpm = Math.round((peaks / seconds) * 60)
  if (!Number.isFinite(bpm)) return 0
  return Math.max(0, Math.min(240, bpm))
}

function LoadingOverlay({ title, quotes, isActive }) {
  const [idx, setIdx] = useState(0)

  useEffect(() => {
    if (!isActive) return
    const t = window.setInterval(() => {
      setIdx((i) => (i + 1) % quotes.length)
    }, 2300)
    return () => window.clearInterval(t)
  }, [isActive, quotes.length])

  if (!isActive) return null

  return (
    <div className="chart-loading" aria-label={title}>
      <div className="chart-loading-inner">
        <div className="chart-loading-spinner" aria-hidden="true" />
        <div className="chart-loading-title">{title}</div>
        <div className="chart-loading-quote" key={idx}>
          {quotes[idx]}
        </div>
      </div>
    </div>
  )
}

export function MonitorScreen({ t }) {
  const abpChartRef = useRef(null)
  const icpChartRef = useRef(null)
  const wsRef = useRef(null)
  const streamMetaRef = useRef(null)
  const playbackRef = useRef({
    running: false,
    raf: 0,
    lastT: 0,
    samplePeriodMs: 10, // default 100Hz
    q: [],
    head: 0,
  })
  const hasDataRef = useRef({ abp: false, icp: false })
  const buffersRef = useRef({
    abp: [],
    abpProc: [],
    icp: [],
    icpProc: [],
    max: 2000,
  })
  const statsThrottleRef = useRef({ lastAbpAt: 0, lastIcpAt: 0 })
  const metricHistRef = useRef({ hr: [], cpp: [] })
  const cppStdRef = useRef({ lastAt: 0 })

  const [abp, setAbp] = useState({ sys: 0, dia: 0, map: 0 })
  const [icp, setIcp] = useState({ avg10s: 0 })
  const [hr, setHr] = useState({ bpm: 0, std: 0 })
  const [abpStd, setAbpStd] = useState(0)
  const [icpStd, setIcpStd] = useState(0)
  const [cppStd, setCppStd] = useState(0)
  const alarmStateRef = useRef({
    hr: { since: null, active: false },
    map: { since: null, active: false },
    icp: { since: null, active: false },
    cpp: { since: null, active: false },
  })
  const [activeAlerts, setActiveAlerts] = useState([])
  const [cppopt, setCppopt] = useState(() => {
    const raw = localStorage.getItem('deepflow-cppopt')
    const v = Number(raw)
    return Number.isFinite(v) ? v : 70
  })
  const [cppoptOpen, setCppoptOpen] = useState(false)
  const settingsRef = useRef(null)
  const cppoptInputRef = useRef(null)
  const [beds, setBeds] = useState([])
  const [selectedBedId, setSelectedBedId] = useState('')
  const [activeBedId, setActiveBedId] = useState('')
  const [connection, setConnection] = useState({ status: 'disconnected', error: '' })
  const [abpHasData, setAbpHasData] = useState(false)
  const [icpHasData, setIcpHasData] = useState(false)
  const [clock, setClock] = useState(() => {
    try {
      return new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    } catch {
      return ''
    }
  })

  // Show green only once we receive actual data (per signal), not just WS open.
  const wifiAbp =
    connection.status === 'connected' && abpHasData ? 'connected' : 'connecting'
  const wifiIcp =
    connection.status === 'connected' && icpHasData ? 'connected' : 'connecting'
  const sampleRateHz = useMemo(() => {
    const per = Number(playbackRef.current.samplePeriodMs) || 10
    if (!Number.isFinite(per) || per <= 0) return 100
    return 1000 / per
  }, [activeBedId])
  const cpp = useMemo(() => Math.round((Number(abp.map) || 0) - (Number(icp.avg10s) || 0)), [abp.map, icp.avg10s])

  const cppColor = useMemo(() => {
    const v = Number(cpp)
    const opt = Number(cppopt)
    if (!Number.isFinite(v) || !Number.isFinite(opt) || opt === 0) return 'var(--text)'
    const dist = Math.abs(v - opt)
    const t01 = Math.max(0, Math.min(1, dist / 30))
    const c1 = [34, 197, 94] // green
    const c2 = [245, 158, 11] // orange
    const c3 = [239, 68, 68] // red
    const lerp = (a, b, tt) => a + (b - a) * tt
    const mix = (a, b, tt) => [
      Math.round(lerp(a[0], b[0], tt)),
      Math.round(lerp(a[1], b[1], tt)),
      Math.round(lerp(a[2], b[2], tt)),
    ]
    const rgb = t01 <= 0.5 ? mix(c1, c2, t01 / 0.5) : mix(c2, c3, (t01 - 0.5) / 0.5)
    return `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`
  }, [cpp, cppopt])

  useEffect(() => {
    const nowMs = performance.now()
    const st = alarmStateRef.current
    const next = []

    const evalAlert = ({ id, bad, confirmMs, title, valueText, tone }) => {
      const a = st[id] || { since: null, active: false }
      if (!bad) {
        a.since = null
        a.active = false
        st[id] = a
        return
      }
      if (a.since == null) a.since = nowMs
      const active = confirmMs <= 0 ? true : nowMs - a.since >= confirmMs
      a.active = active
      st[id] = a
      if (active) next.push({ id, title, valueText, tone })
    }

    const hrVal = Number(hr.bpm)
    const mapVal = Number(abp.map)
    const icpVal = Number(icp.avg10s)
    const cppVal = Number(cpp)

    const hrBad = abpHasData && Number.isFinite(hrVal) && (hrVal > HR_ALERT_HI || hrVal < HR_ALERT_LO)
    const hrDir = hrVal > HR_ALERT_HI ? 'HIGH' : 'LOW'
    evalAlert({
      id: 'hr',
      bad: hrBad,
      confirmMs: ALERT_CONFIRM_MS,
      title: `HR ${hrDir}`,
      valueText: `${Number.isFinite(hrVal) ? Math.round(hrVal) : '—'} bpm`,
      tone: 'danger',
    })

    const mapBad = abpHasData && Number.isFinite(mapVal) && (mapVal > MAP_ALERT_HI || mapVal < MAP_ALERT_LO)
    const mapDir = mapVal > MAP_ALERT_HI ? 'HIGH' : 'LOW'
    evalAlert({
      id: 'map',
      bad: mapBad,
      confirmMs: ALERT_CONFIRM_MS,
      title: `MAP ${mapDir}`,
      valueText: `${Number.isFinite(mapVal) ? Math.round(mapVal) : '—'} mmHg`,
      tone: 'danger',
    })

    const icpBad = icpHasData && Number.isFinite(icpVal) && icpVal > ICP_ALERT_HI
    evalAlert({
      id: 'icp',
      bad: icpBad,
      confirmMs: ALERT_CONFIRM_MS,
      title: 'ICP HIGH',
      valueText: `${Number.isFinite(icpVal) ? Math.round(icpVal) : '—'} mmHg`,
      tone: 'danger',
    })

    const cppBad = icpHasData && abpHasData && Number.isFinite(cppVal) && cppVal < CPP_ALERT_LO
    evalAlert({
      id: 'cpp',
      bad: cppBad,
      confirmMs: 0,
      title: 'CPP LOW',
      valueText: `${Number.isFinite(cppVal) ? Math.round(cppVal) : '—'} mmHg`,
      tone: 'danger',
    })

    const order = { hr: 1, map: 2, icp: 3, cpp: 4 }
    next.sort((a, b) => (order[a.id] || 99) - (order[b.id] || 99))
    setActiveAlerts(next)
  }, [abpHasData, icpHasData, hr.bpm, abp.map, icp.avg10s, cpp])

  const alarmActive = activeAlerts.length > 0
  const primaryAlert = activeAlerts[0] || null
  const hasAlert = useMemo(() => {
    const s = new Set(activeAlerts.map((a) => a.id))
    return {
      hr: s.has('hr'),
      map: s.has('map'),
      icp: s.has('icp'),
      cpp: s.has('cpp'),
    }
  }, [activeAlerts])

  useEffect(() => {
    if (!cppoptOpen) return
    const id = window.setTimeout(() => cppoptInputRef.current?.focus?.(), 0)
    return () => window.clearTimeout(id)
  }, [cppoptOpen])

  const [bedModalOpen, setBedModalOpen] = useState(false)
  const [bedQuery, setBedQuery] = useState('')
  const bedSearchRef = useRef(null)
  const userIconRefs = useRef(new Map())

  const getBedName = useCallback(
    (b) => {
      const lang = String(document?.documentElement?.lang || 'en')
      const isCs = lang.toLowerCase().startsWith('cs')
      return String((isCs ? b?.name_cs : b?.name_en) || b?.name_en || b?.name_cs || b?.id || '')
    },
    []
  )

  const selectedBed = useMemo(() => beds.find((b) => String(b?.id) === String(selectedBedId)) || null, [beds, selectedBedId])

  const filteredBeds = useMemo(() => {
    const q = bedQuery.trim().toLowerCase()
    if (!q) return beds
    return beds.filter((b) => {
      const id = String(b?.id || '').toLowerCase()
      const en = String(b?.name_en || '').toLowerCase()
      const cs = String(b?.name_cs || '').toLowerCase()
      return id.includes(q) || en.includes(q) || cs.includes(q)
    })
  }, [bedQuery, beds])

  useEffect(() => {
    if (!bedModalOpen) return
    const id = window.setTimeout(() => bedSearchRef.current?.focus?.(), 0)
    return () => window.clearTimeout(id)
  }, [bedModalOpen])

  const loadingQuotes = useMemo(
    () => [t('loadingQuote1'), t('loadingQuote2'), t('loadingQuote3'), t('loadingQuote4'), t('loadingQuote5')],
    [t]
  )
  const connectToBed = (nextBedId) => {
    setSelectedBedId(nextBedId)
    setActiveBedId(nextBedId)
    setConnection({ status: 'connecting', error: '' })
    streamMetaRef.current = null
    playbackRef.current.lastT = 0
    playbackRef.current.samplePeriodMs = 10
    playbackRef.current.q = []
    playbackRef.current.head = 0
    hasDataRef.current.abp = false
    hasDataRef.current.icp = false
    setAbpHasData(false)
    setIcpHasData(false)
    buffersRef.current.abp = []
    buffersRef.current.abpProc = []
    buffersRef.current.icp = []
    buffersRef.current.icpProc = []
    statsThrottleRef.current.lastAbpAt = 0
    statsThrottleRef.current.lastIcpAt = 0
    setAbp({ sys: 0, dia: 0, map: 0 })
    setIcp({ avg10s: 0 })
    setHr({ bpm: 0, std: 0 })
    setAbpStd(0)
    setIcpStd(0)
    setCppStd(0)
    metricHistRef.current.hr = []
    metricHistRef.current.cpp = []
    abpChartRef.current?.reset?.()
    icpChartRef.current?.reset?.()
  }

  useEffect(() => {
    const id = window.setInterval(() => {
      try {
        setClock(new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }))
      } catch {
        // ignore
      }
    }, 1000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    const ac = new AbortController()
    listBeds({ signal: ac.signal })
      .then((list) => {
        setBeds(Array.isArray(list) ? list : [])
        if (list.length) {
          const first = String(list[0]?.id || list[0])
          setSelectedBedId((curr) => curr || first)
          setActiveBedId((curr) => curr || first)
          setConnection((curr) => (curr.status === 'disconnected' ? { status: 'connecting', error: '' } : curr))
        }
      })
      .catch((e) => {
        if (ac.signal.aborted) return
        setConnection({ status: 'error', error: String(e?.message || e) })
      })
    return () => ac.abort()
  }, [])

  useEffect(() => {
    if (!activeBedId) return
    try {
      wsRef.current?.close()
    } catch {
      // ignore
    }

    // Stop any previous playback loop.
    playbackRef.current.running = false
    if (playbackRef.current.raf) {
      window.cancelAnimationFrame(playbackRef.current.raf)
      playbackRef.current.raf = 0
    }
    playbackRef.current.lastT = 0
    playbackRef.current.samplePeriodMs = 10
    playbackRef.current.q = []
    playbackRef.current.head = 0

    const pushSample = (s) => {
      const p = playbackRef.current
      p.q.push(s)
      // Trim queue occasionally to keep memory bounded.
      if (p.head > 2048) {
        p.q = p.q.slice(p.head)
        p.head = 0
      }
      // Backpressure safety: if we fall behind too far, drop oldest.
      const maxBuffered = 5000
      const buffered = p.q.length - p.head
      if (buffered > maxBuffered) {
        p.head = p.q.length - Math.floor(maxBuffered * 0.6)
      }
    }

    const consumeSample = (s) => {
      const abpRaw = s?.abpRaw
      const abpProcessed = s?.abpProcessed
      const icpRaw = s?.icpRaw
      const icpProcessed = s?.icpProcessed

      if (Number.isFinite(abpRaw)) {
        if (!hasDataRef.current.abp) {
          hasDataRef.current.abp = true
          setAbpHasData(true)
        }
        abpChartRef.current?.appendSample?.({ raw: abpRaw, processed: abpProcessed })
        const bufAbp = buffersRef.current.abp
        bufAbp.push(abpRaw)
        if (bufAbp.length > buffersRef.current.max) bufAbp.splice(0, bufAbp.length - buffersRef.current.max)
        if (Number.isFinite(abpProcessed)) {
          const bufProc = buffersRef.current.abpProc
          bufProc.push(abpProcessed)
          if (bufProc.length > buffersRef.current.max) bufProc.splice(0, bufProc.length - buffersRef.current.max)
        }
        const now = performance.now()
        if (now - statsThrottleRef.current.lastAbpAt > 220) {
          statsThrottleRef.current.lastAbpAt = now
          let sys = -Infinity
          let dia = Infinity
          for (let j = 0; j < bufAbp.length; j++) {
            const v = bufAbp[j]
            if (v > sys) sys = v
            if (v < dia) dia = v
          }
          sys = Math.round(sys)
          dia = Math.round(dia)
          const map = Math.round(dia + (sys - dia) / 3)
          setAbp({ sys, dia, map })

          const tailProc = buffersRef.current.abpProc.slice(
            -Math.min(buffersRef.current.abpProc.length, Math.max(1, Math.floor(sampleRateHz * 10)))
          )
          setAbpStd(stddev(tailProc))

          const bpm = estimateHeartRateFromAbp(
            bufAbp.slice(-Math.min(bufAbp.length, Math.floor(sampleRateHz * 12))),
            sampleRateHz
          )
          const h = metricHistRef.current.hr
          h.push(bpm)
          if (h.length > 24) h.splice(0, h.length - 24)
          setHr({ bpm, std: stddev(h) })
        }
      }

      if (Number.isFinite(icpRaw)) {
        if (!hasDataRef.current.icp) {
          hasDataRef.current.icp = true
          setIcpHasData(true)
        }
        icpChartRef.current?.appendSample?.({ raw: icpRaw, processed: icpProcessed })
        const bufIcp = buffersRef.current.icp
        bufIcp.push(icpRaw)
        if (bufIcp.length > buffersRef.current.max) bufIcp.splice(0, bufIcp.length - buffersRef.current.max)
        if (Number.isFinite(icpProcessed)) {
          const bufProc = buffersRef.current.icpProc
          bufProc.push(icpProcessed)
          if (bufProc.length > buffersRef.current.max) bufProc.splice(0, bufProc.length - buffersRef.current.max)
        }
        const now = performance.now()
        if (now - statsThrottleRef.current.lastIcpAt > 220) {
          statsThrottleRef.current.lastIcpAt = now
          const win = Math.max(1, Math.floor(sampleRateHz * 10))
          const tail = bufIcp.slice(-Math.min(bufIcp.length, win))
          setIcp({ avg10s: Math.round(mean(tail)) })

          const tailProc = buffersRef.current.icpProc.slice(
            -Math.min(buffersRef.current.icpProc.length, Math.max(1, Math.floor(sampleRateHz * 10)))
          )
          setIcpStd(stddev(tailProc))
        }
      }
    }

    const getBufferedSeconds = () => {
      const st = playbackRef.current
      const per = Number(st.samplePeriodMs) || 10
      const bufferedSamples = Math.max(0, st.q.length - st.head)
      return (bufferedSamples * per) / 1000
    }

    const startPlayback = () => {
      const p = playbackRef.current
      if (p.running) return
      p.running = true

      const tick = (tNow) => {
        const st = playbackRef.current
        if (!st.running) return

        if (!st.lastT) st.lastT = tNow
        const elapsed = tNow - st.lastT
        const per = st.samplePeriodMs || 10
        let n = Math.floor(elapsed / per)
        if (n <= 0) {
          st.raf = window.requestAnimationFrame(tick)
          return
        }

        // Prevent a long-tab-pause from causing a huge burst.
        n = Math.min(n, 25)
        st.lastT += n * per

        for (let i = 0; i < n; i++) {
          if (st.head >= st.q.length) break
          consumeSample(st.q[st.head++])
        }

        st.raf = window.requestAnimationFrame(tick)
      }

      p.raf = window.requestAnimationFrame(tick)
    }

    const wsBase = getReceiverWsBase()
    const ws = new WebSocket(
      `${wsBase}/ws/bed/${encodeURIComponent(activeBedId)}?chunk_size=${encodeURIComponent(String(WS_CHUNK_SIZE_SECONDS))}`
    )
    ws.binaryType = 'arraybuffer'
    wsRef.current = ws

    const isCurrent = () => wsRef.current === ws

    ws.onopen = () => {
      if (!isCurrent()) return
      setConnection({ status: 'connected', error: '' })
    }
    ws.onerror = () => {
      if (!isCurrent()) return
      setConnection((s) => ({ ...s, status: 'error', error: s.error || 'WebSocket error' }))
    }
    ws.onclose = () => {
      if (!isCurrent()) return
      setConnection((s) => (s.status === 'error' ? s : { status: 'disconnected', error: '' }))
    }

    const handleBinaryFrame = (buf) => {
      if (!(buf instanceof ArrayBuffer)) return
      if (buf.byteLength === 0) return
      // 4 channels per sample, each float32 => 16 bytes/sample.
      if (buf.byteLength % 16 !== 0) return

      const dv = new DataView(buf)
      const samples = buf.byteLength / 16
      for (let i = 0; i < samples; i++) {
        const base = i * 16
        pushSample({
          abpRaw: dv.getFloat32(base + 0, true), // raw_art
          icpRaw: dv.getFloat32(base + 4, true), // raw_icp
          abpProcessed: dv.getFloat32(base + 8, true), // completed_art
          icpProcessed: dv.getFloat32(base + 12, true), // completed_icp
        })
      }
    }

    const maybeStartPlayback = () => {
      const st = playbackRef.current
      if (st.running) return
      if (getBufferedSeconds() < PLAYBACK_PREBUFFER_SECONDS) return
      startPlayback()
    }

    ws.onmessage = (event) => {
      if (!isCurrent()) return
      const data = event?.data

      if (typeof data === 'string') {
        try {
          const meta = JSON.parse(data)
          streamMetaRef.current = meta
          const sr = Number(meta?.sample_rate_hz)
          if (Number.isFinite(sr) && sr > 0) {
            playbackRef.current.samplePeriodMs = 1000 / sr
          }
          maybeStartPlayback()
        } catch {
          // ignore non-JSON text frames
        }
        return
      }

      if (data instanceof ArrayBuffer) {
        handleBinaryFrame(data)
        maybeStartPlayback()
        return
      }

      // Some browsers may deliver binary frames as Blob.
      if (typeof Blob !== 'undefined' && data instanceof Blob) {
        data
          .arrayBuffer()
          .then(handleBinaryFrame)
          .then(maybeStartPlayback)
          .catch(() => {
            // ignore
          })
      }
    }

    return () => {
      playbackRef.current.running = false
      if (playbackRef.current.raf) {
        window.cancelAnimationFrame(playbackRef.current.raf)
        playbackRef.current.raf = 0
      }
      try {
        ws.close()
      } catch {
        // ignore
      }
      if (wsRef.current === ws) wsRef.current = null
    }
  }, [activeBedId])

  useEffect(() => {
    const now = performance.now()
    if (now - cppStdRef.current.lastAt < 220) return
    cppStdRef.current.lastAt = now
    const v = Number(cpp)
    if (!Number.isFinite(v)) return
    const h = metricHistRef.current.cpp
    h.push(v)
    if (h.length > 24) h.splice(0, h.length - 24)
    setCppStd(stddev(h))
  }, [cpp])

  return (
    <div className={alarmActive ? 'screen screen--alarm' : 'screen'} data-alarm={alarmActive ? 'true' : 'false'}>
      {alarmActive && primaryAlert ? (
        <div className="monitor-alarm-overlay" role="status" aria-live="assertive">
          <div className="monitor-alarm-banner" data-tone={primaryAlert.tone || 'danger'}>
            <div className="monitor-alarm-left">
              <div className="monitor-alarm-kicker">ALARM</div>
              <div className="monitor-alarm-title">
                <span className="monitor-alarm-title__stat">{primaryAlert.title}</span>
                <span className="monitor-alarm-title__sep" aria-hidden="true">
                  ·
                </span>
                <span className="monitor-alarm-title__value">{primaryAlert.valueText}</span>
              </div>
              {activeAlerts.length > 1 ? (
                <div className="monitor-alarm-more">{`+${activeAlerts.length - 1} more`}</div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <AnimatePresence>
        {bedModalOpen ? (
          <motion.div
            className="bed-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label={t('bedPickerTitle')}
            onClick={() => setBedModalOpen(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setBedModalOpen(false)
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            <motion.div
              className="bed-modal"
              onClick={(e) => e.stopPropagation()}
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 260, damping: 24 }}
            >
              <div className="bed-modal-header">
                <div className="bed-modal-title">{t('bedPickerTitle')}</div>
                <input
                  ref={bedSearchRef}
                  className="bed-modal-search"
                  type="text"
                  value={bedQuery}
                  onChange={(e) => setBedQuery(e.target.value)}
                  placeholder={t('bedPickerSearchPlaceholder')}
                  aria-label={t('bedPickerSearchPlaceholder')}
                />
              </div>

              <motion.div className="bed-tiles" layout role="list">
                <AnimatePresence mode="popLayout">
                  {filteredBeds.map((b) => {
                    const id = String(b?.id || '')
                    const name = getBedName(b)
                    const isSelected = id && id === String(selectedBedId)
                    const setRef = (node) => {
                      if (!id) return
                      if (node) userIconRefs.current.set(id, node)
                      else userIconRefs.current.delete(id)
                    }
                    return (
                      <motion.button
                        layout
                        key={id || name}
                        type="button"
                        className={isSelected ? 'bed-tile bed-tile--selected' : 'bed-tile'}
                        role="listitem"
                        initial={{ opacity: 0, scale: 0.98, y: 6 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.98, y: 6 }}
                        transition={{ duration: 0.16 }}
                        onMouseEnter={() => userIconRefs.current.get(id)?.startAnimation?.()}
                        onMouseLeave={() => userIconRefs.current.get(id)?.stopAnimation?.()}
                        onClick={() => {
                          if (!id) return
                          setBedModalOpen(false)
                          setBedQuery('')
                          connectToBed(id)
                        }}
                        aria-label={name || id}
                      >
                        <span className="bed-tile-icon" aria-hidden="true">
                          <UserIcon ref={setRef} size={18} />
                        </span>
                        <span className="bed-tile-name">{name || '—'}</span>
                      </motion.button>
                    )
                  })}
                </AnimatePresence>

                {!filteredBeds.length ? <div className="bed-empty">—</div> : null}
              </motion.div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="monitor-toolbar">
        <div className="monitor-toolbar-left">
          <div className="monitor-toolbar-label">{t('monitorScreenTitle')}</div>
        </div>
        <div className="monitor-toolbar-center" aria-label="Time">
          {clock}
        </div>
        <div className="monitor-toolbar-right">
          <button
            type="button"
            className="bed-pill"
            aria-label={t('bedPickerOpen')}
            onClick={() => setBedModalOpen(true)}
          >
            <span className="bed-pill-name">{selectedBed ? getBedName(selectedBed) : '—'}</span>
          </button>
        </div>
      </div>

      <div className="monitor-rows" aria-label={t('monitorAria')}>
        <div className="signal-row">
          <section className="panel" aria-label={t('chartAbp')}>
            <div className="panel-header">
              <div className="panel-title">
                {t('chartAbp')} <span className="panel-title-unit">{t('unitMmhg')}</span>
              </div>
              <div className="panel-meta" aria-label={connection.status}>
                <WifiStatusIcon status={wifiAbp} />
              </div>
            </div>
            <div className="panel-body">
              <UPlotSignalChart
                ref={abpChartRef}
                signalName={t('chartAbp')}
                sampleRateHz={sampleRateHz}
                yMin={0}
                yMax={250}
                yPad={10}
                colorRaw="#D97706"
                colorProcessed="#9A3412"
                labelRaw="Raw"
                labelProcessed="Model"
              />
              <LoadingOverlay
                key={`abp-${activeBedId}`}
                title={t('loadingTitle')}
                quotes={loadingQuotes}
                isActive={!abpHasData}
              />
            </div>
          </section>

          <div className="stats-stack" aria-label={t('statsTitle')}>
            <aside
              className={hasAlert.map ? 'stats-card stats-card--abp stats-card--alarm' : 'stats-card stats-card--abp'}
              aria-label={t('statsTitle')}
            >
              <div className="stats-header">
                <div className="stats-title">ABP</div>
                <div className="stats-unit">{t('unitMmhg')}</div>
              </div>
              <div className="stats-main">
                <div className="stats-big">
                  <span className="stats-big-value">{abpHasData ? abp.sys : '—'}</span>
                  <span className="stats-big-sep">/</span>
                  <span className="stats-big-value">{abpHasData ? abp.dia : '—'}</span>
                </div>
                <div className="stats-subrow">
                  <div className="stat">
                    <div className="stat-label">{t('statMap')}</div>
                    <div className="stat-value stat-value--with-std">
                      <span>{abpHasData ? abp.map : '—'}</span>
                      <span className="stat-std" aria-label="Standard deviation">
                        <span className="pm-stack" aria-hidden="true">
                          <span>+</span>
                          <span>−</span>
                        </span>
                        <span className="stat-std__value">{abpHasData ? abpStd : '—'}</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </aside>

            <aside className={hasAlert.hr ? 'stats-card stats-card--alarm' : 'stats-card'} aria-label={t('statHr')}>
              <div className="stats-header">
                <div className="stats-title">{t('statHr')}</div>
                <div className="stats-unit">{t('unitBpm')}</div>
              </div>
              <div className="stats-main">
                <div className="stat">
                  <div className="stat-value stat-value--large stat-value--with-std">
                    <span>{abpHasData ? hr.bpm : '—'}</span>
                    <span className="stat-std" aria-label="Standard deviation">
                      <span className="pm-stack" aria-hidden="true">
                        <span>+</span>
                        <span>−</span>
                      </span>
                      <span className="stat-std__value">{abpHasData ? hr.std : '—'}</span>
                    </span>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>

        <div className="signal-row">
          <section className="panel" aria-label={t('chartIcp')}>
            <div className="panel-header">
              <div className="panel-title">
                {t('chartIcp')} <span className="panel-title-unit">{t('unitMmhg')}</span>
              </div>
              <div className="panel-meta" aria-label={connection.status}>
                <WifiStatusIcon status={wifiIcp} />
              </div>
            </div>
            <div className="panel-body">
              <UPlotSignalChart
                ref={icpChartRef}
                signalName={t('chartIcp')}
                sampleRateHz={sampleRateHz}
                yMin={0}
                yMax={50}
                yPad={2}
                colorRaw="#0EA5A5"
                colorProcessed="#0B5FFF"
                labelRaw="Raw"
                labelProcessed="Model"
              />
              <LoadingOverlay
                key={`icp-${activeBedId}`}
                title={t('loadingTitle')}
                quotes={loadingQuotes}
                isActive={!icpHasData}
              />
            </div>
          </section>

          <div className="stats-stack" aria-label={t('statsTitle')}>
            <aside
              className={hasAlert.icp ? 'stats-card stats-card--icp stats-card--alarm' : 'stats-card stats-card--icp'}
              aria-label={t('chartIcp')}
            >
              <div className="stats-header">
                <div className="stats-title">ICP</div>
                <div className="stats-unit">{t('unitMmhg')}</div>
              </div>
              <div className="stats-main">
                <div className="stat">
                  <div className="stat-label">{t('statAvg10s')}</div>
                  <div className="stat-value stat-value--large stat-value--with-std">
                    <span>{icpHasData ? icp.avg10s : '—'}</span>
                    <span className="stat-std" aria-label="Standard deviation">
                      <span className="pm-stack" aria-hidden="true">
                        <span>+</span>
                        <span>−</span>
                      </span>
                      <span className="stat-std__value">{icpHasData ? icpStd : '—'}</span>
                    </span>
                  </div>
                </div>
              </div>
            </aside>

            <aside className={hasAlert.cpp ? 'stats-card stats-card--alarm' : 'stats-card'} aria-label={t('statCpp')}>
              <div className="stats-header">
                <div className="stats-title">{t('statCpp')}</div>
                <div className="stats-unit">{t('unitMmhg')}</div>
              </div>
              <div className="stats-main">
                <div className="stat">
                  <div className="stat-value stat-value--large stat-value--with-std">
                    <span className="cpp-value" style={{ color: icpHasData && abpHasData ? cppColor : 'var(--text)' }}>
                      {icpHasData && abpHasData ? cpp : '—'}
                    </span>
                    <span className="stat-std" aria-label="Standard deviation">
                      <span className="pm-stack" aria-hidden="true">
                        <span>+</span>
                        <span>−</span>
                      </span>
                      <span className="stat-std__value">{icpHasData && abpHasData ? cppStd : '—'}</span>
                    </span>
                  </div>
                </div>
                <div className="cppopt-row">
                  <div
                    className="cppopt-morph"
                    data-open={cppoptOpen ? 'true' : 'false'}
                    role="group"
                    aria-label={t('setCppopt')}
                    onMouseEnter={() => settingsRef.current?.startAnimation?.()}
                    onMouseLeave={() => settingsRef.current?.stopAnimation?.()}
                    onClick={() => {
                      if (cppoptOpen) return
                      setCppoptOpen(true)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        if (!cppoptOpen) setCppoptOpen(true)
                      }
                      if (e.key === 'Escape') {
                        setCppoptOpen(false)
                      }
                    }}
                    tabIndex={0}
                  >
                    <span className="cppopt-morph__icon" aria-hidden="true">
                      <SettingsIcon ref={settingsRef} size={16} aria-hidden="true" />
                    </span>
                    <span className="cppopt-morph__label">{t('setCppopt')}</span>
                    <input
                      ref={cppoptInputRef}
                      className="cppopt-morph__input"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      placeholder="0"
                      value={Number.isFinite(Number(cppopt)) ? String(cppopt) : ''}
                      onChange={(e) => {
                        const cleaned = String(e.target.value).replace(/[^\d.-]/g, '')
                        // allow empty while editing
                        if (cleaned === '') {
                          setCppopt(0)
                          localStorage.setItem('deepflow-cppopt', '0')
                          return
                        }
                        const v = Number(cleaned)
                        if (!Number.isFinite(v)) return
                        setCppopt(v)
                        localStorage.setItem('deepflow-cppopt', String(v))
                      }}
                      onBlur={() => setCppoptOpen(false)}
                      aria-label={t('statCppopt')}
                    />
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  )
}

