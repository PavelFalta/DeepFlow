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

      const abpRaw = Number(msg.abp)
      const abpProcessed = msg.abp_completed == null ? null : Number(msg.abp_completed)
      const icpRaw = Number(msg.icp)
      const icpProcessed = msg.icp_completed == null ? null : Number(msg.icp_completed)

      if (Number.isFinite(abpRaw)) {
        if (!hasDataRef.current.abp) {
          hasDataRef.current.abp = true
          setAbpHasData(true)
        }
        abpChartRef.current?.appendSample?.({ raw: abpRaw, processed: abpProcessed })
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
        if (!hasDataRef.current.icp) {
          hasDataRef.current.icp = true
          setIcpHasData(true)
        }
        icpChartRef.current?.appendSample?.({ raw: icpRaw, processed: icpProcessed })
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

