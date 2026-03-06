import { useEffect, useMemo, useRef, useState } from 'react'
import { WifiStatusIcon } from '../icons/WifiStatusIcon'
import { listBeds, getReceiverWsBase } from '../api/receiver'
import { UPlotSignalChart } from '../components/UPlotSignalChart'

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
    icp: [],
    max: 500,
  })
  const statsThrottleRef = useRef({ lastAbpAt: 0, lastIcpAt: 0 })

  const [abp, setAbp] = useState({ sys: 0, dia: 0, map: 0 })
  const [icp, setIcp] = useState({ icp: 0 })
  const [beds, setBeds] = useState([])
  const [selectedBedId, setSelectedBedId] = useState('')
  const [activeBedId, setActiveBedId] = useState('')
  const [connection, setConnection] = useState({ status: 'disconnected', error: '' })
  const [abpHasData, setAbpHasData] = useState(false)
  const [icpHasData, setIcpHasData] = useState(false)

  const wifiStatus = connection.status === 'connected' ? 'connected' : 'connecting'

  const bedOptions = useMemo(() => beds.map((b) => ({ id: String(b), label: String(b) })), [beds])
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
    buffersRef.current.icp = []
    statsThrottleRef.current.lastAbpAt = 0
    statsThrottleRef.current.lastIcpAt = 0
    setAbp({ sys: 0, dia: 0, map: 0 })
    setIcp({ icp: 0 })
    abpChartRef.current?.reset?.()
    icpChartRef.current?.reset?.()
  }

  useEffect(() => {
    const ac = new AbortController()
    listBeds({ signal: ac.signal })
      .then((list) => {
        setBeds(list)
        if (list.length) {
          const first = String(list[0])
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
        const now = performance.now()
        if (now - statsThrottleRef.current.lastIcpAt > 220) {
          statsThrottleRef.current.lastIcpAt = now
          setIcp({ icp: Math.round(icpRaw) })
        }
      }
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
    const ws = new WebSocket(`${wsBase}/ws/bed/${encodeURIComponent(activeBedId)}?chunk_size=10`)
    ws.binaryType = 'arraybuffer'
    wsRef.current = ws

    ws.onopen = () => setConnection({ status: 'connected', error: '' })
    ws.onerror = () => setConnection((s) => ({ ...s, status: 'error', error: s.error || 'WebSocket error' }))
    ws.onclose = () => {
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

    ws.onmessage = (event) => {
      const data = event?.data

      if (typeof data === 'string') {
        try {
          const meta = JSON.parse(data)
          streamMetaRef.current = meta
          const sr = Number(meta?.sample_rate_hz)
          if (Number.isFinite(sr) && sr > 0) {
            playbackRef.current.samplePeriodMs = 1000 / sr
          }
          startPlayback()
        } catch {
          // ignore non-JSON text frames
        }
        return
      }

      if (data instanceof ArrayBuffer) {
        handleBinaryFrame(data)
        startPlayback()
        return
      }

      // Some browsers may deliver binary frames as Blob.
      if (typeof Blob !== 'undefined' && data instanceof Blob) {
        data
          .arrayBuffer()
          .then(handleBinaryFrame)
          .then(startPlayback)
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
    }
  }, [activeBedId])

  return (
    <div className="screen">
      <div className="monitor-toolbar">
        <div className="monitor-toolbar-left">
          <div className="monitor-toolbar-label">{t('monitorScreenTitle')}</div>
        </div>
        <div className="monitor-toolbar-right">
          <label className="bed-picker">
            <span className="bed-picker-label">Bed</span>
            <select
              className="bed-picker-select"
              value={selectedBedId}
              onChange={(e) => connectToBed(e.target.value)}
              aria-label="Select bed"
            >
              {bedOptions.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="monitor-rows" aria-label={t('monitorAria')}>
        <div className="signal-row">
          <section className="panel" aria-label={t('chartAbp')}>
            <div className="panel-header">
              <div className="panel-title">{t('chartAbp')}</div>
              <div className="panel-meta" aria-label={connection.status}>
                <WifiStatusIcon status={wifiStatus} />
              </div>
            </div>
            <div className="panel-body">
              <UPlotSignalChart
                ref={abpChartRef}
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

          <aside className="stats-card stats-card--abp" aria-label={t('statsTitle')}>
            <div className="stats-header">
              <div className="stats-title">ABP</div>
              <div className="stats-unit">{t('unitMmhg')}</div>
            </div>
            <div className="stats-main">
              <div className="stats-big">
                <span className="stats-big-value">{abp.sys}</span>
                <span className="stats-big-sep">/</span>
                <span className="stats-big-value">{abp.dia}</span>
              </div>
              <div className="stats-subrow">
                <div className="stat">
                  <div className="stat-label">{t('statMap')}</div>
                  <div className="stat-value">{abp.map}</div>
                </div>
              </div>
            </div>
          </aside>
        </div>

        <div className="signal-row">
          <section className="panel" aria-label={t('chartIcp')}>
            <div className="panel-header">
              <div className="panel-title">{t('chartIcp')}</div>
              <div className="panel-meta" aria-label={connection.status}>
                <WifiStatusIcon status={wifiStatus} />
              </div>
            </div>
            <div className="panel-body">
              <UPlotSignalChart
                ref={icpChartRef}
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

          <aside className="stats-card stats-card--icp" aria-label={t('statsTitle')}>
            <div className="stats-header">
              <div className="stats-title">ICP</div>
              <div className="stats-unit">{t('unitMmhg')}</div>
            </div>
            <div className="stats-main">
              <div className="stat">
                <div className="stat-label">{t('statNow')}</div>
                <div className="stat-value stat-value--large">{icp.icp}</div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}

