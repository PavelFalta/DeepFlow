import { useEffect, useMemo, useRef, useState } from 'react'
import { WifiStatusIcon } from '../icons/WifiStatusIcon'
import { listBeds, getReceiverWsBase } from '../api/receiver'
import { UPlotSignalChart } from '../components/UPlotSignalChart'

export function MonitorScreen({ t }) {
  const abpChartRef = useRef(null)
  const icpChartRef = useRef(null)
  const wsRef = useRef(null)
  const sampleXRef = useRef(0)
  const buffersRef = useRef({
    abp: [],
    icp: [],
    max: 500,
  })
  const statsThrottleRef = useRef({ lastAbpAt: 0, lastIcpAt: 0 })
  const hoverRef = useRef({ abpX: null, icpX: null })

  const [abp, setAbp] = useState({ sys: 0, dia: 0, map: 0 })
  const [icp, setIcp] = useState({ icp: 0 })
  const [beds, setBeds] = useState([])
  const [selectedBedId, setSelectedBedId] = useState('')
  const [activeBedId, setActiveBedId] = useState('')
  const [connection, setConnection] = useState({ status: 'disconnected', error: '' })
  const [hasData, setHasData] = useState(false)
  const [sharedHoverX, setSharedHoverX] = useState(null)
  const [quoteIndex, setQuoteIndex] = useState(0)

  const wifiStatus = connection.status === 'connected' && hasData ? 'connected' : 'connecting'

  const bedOptions = useMemo(() => beds.map((b) => ({ id: String(b), label: String(b) })), [beds])
  const connectToBed = (nextBedId) => {
    setSelectedBedId(nextBedId)
    setActiveBedId(nextBedId)
    setConnection({ status: 'connecting', error: '' })
    setHasData(false)
    setSharedHoverX(null)
    hoverRef.current.abpX = null
    hoverRef.current.icpX = null
    sampleXRef.current = 0
    buffersRef.current.abp = []
    buffersRef.current.icp = []
    statsThrottleRef.current.lastAbpAt = 0
    statsThrottleRef.current.lastIcpAt = 0
    setAbp({ sys: 0, dia: 0, map: 0 })
    setIcp({ icp: 0 })
    abpChartRef.current?.reset?.()
    icpChartRef.current?.reset?.()
  }

  const loadingQuotes = useMemo(
    () => [
      'Establishing secure connection…',
      'Connecting to bedside monitor…',
      'Synchronizing sampling clock…',
      'Loading model weights…',
      'Warming up inference pipeline…',
      'Preparing real‑time rendering…',
    ],
    []
  )

  const isLoading = connection.status !== 'error' && !hasData

  useEffect(() => {
    if (!isLoading) return
    const id = window.setInterval(() => setQuoteIndex((i) => (i + 1) % loadingQuotes.length), 1700)
    return () => window.clearInterval(id)
  }, [isLoading, loadingQuotes.length])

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

    const wsBase = getReceiverWsBase()
    const ws = new WebSocket(`${wsBase}/ws/bed-analysis/${encodeURIComponent(activeBedId)}`)
    wsRef.current = ws

    ws.onopen = () => setConnection({ status: 'connected', error: '' })
    ws.onerror = () => setConnection((s) => ({ ...s, status: 'error', error: s.error || 'WebSocket error' }))
    ws.onclose = () => {
      setConnection((s) => (s.status === 'error' ? s : { status: 'disconnected', error: '' }))
    }

    ws.onmessage = (event) => {
      let msg
      try {
        msg = JSON.parse(event.data)
      } catch {
        return
      }

      const x = sampleXRef.current++
      const abpRaw = Number(msg.abp)
      const abpProcessed = msg.abp_completed == null ? null : Number(msg.abp_completed)
      const icpRaw = Number(msg.icp)
      const icpProcessed = msg.icp_completed == null ? null : Number(msg.icp_completed)

      abpChartRef.current?.appendSample?.({
        x,
        raw: Number.isFinite(abpRaw) ? abpRaw : null,
        processed: Number.isFinite(abpProcessed) ? abpProcessed : null,
      })
      icpChartRef.current?.appendSample?.({
        x,
        raw: Number.isFinite(icpRaw) ? icpRaw : null,
        processed: Number.isFinite(icpProcessed) ? icpProcessed : null,
      })

      if (!hasData && (Number.isFinite(abpRaw) || Number.isFinite(icpRaw))) {
        setHasData(true)
      }

      if (Number.isFinite(abpRaw)) {
        const buf = buffersRef.current.abp
        buf.push(abpRaw)
        if (buf.length > buffersRef.current.max) buf.splice(0, buf.length - buffersRef.current.max)
        const now = performance.now()
        if (now - statsThrottleRef.current.lastAbpAt > 220) {
          statsThrottleRef.current.lastAbpAt = now
          let sys = -Infinity
          let dia = Infinity
          for (let i = 0; i < buf.length; i++) {
            const v = buf[i]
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
        const buf = buffersRef.current.icp
        buf.push(icpRaw)
        if (buf.length > buffersRef.current.max) buf.splice(0, buf.length - buffersRef.current.max)
        const now = performance.now()
        if (now - statsThrottleRef.current.lastIcpAt > 220) {
          statsThrottleRef.current.lastIcpAt = now
          setIcp({ icp: Math.round(icpRaw) })
        }
      }
    }

    return () => {
      try {
        ws.close()
      } catch {
        // ignore
      }
    }
  }, [activeBedId])

  const setHoverFrom = (source, x) => {
    if (source === 'abp') hoverRef.current.abpX = x
    if (source === 'icp') hoverRef.current.icpX = x
    const next = hoverRef.current.abpX ?? hoverRef.current.icpX ?? null
    setSharedHoverX(next)
  }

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
                hoverX={sharedHoverX}
                onHoverX={(x) => setHoverFrom('abp', x)}
                loading={isLoading}
                loadingTitle={`ABP • ${activeBedId || ''}`}
                loadingQuote={loadingQuotes[quoteIndex % loadingQuotes.length]}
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
                hoverX={sharedHoverX}
                onHoverX={(x) => setHoverFrom('icp', x)}
                loading={isLoading}
                loadingTitle={`ICP • ${activeBedId || ''}`}
                loadingQuote={loadingQuotes[quoteIndex % loadingQuotes.length]}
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

