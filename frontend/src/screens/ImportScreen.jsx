import { useEffect, useMemo, useRef, useState } from 'react'
import { getReceiverHttpBase, startImportHdf5 } from '../api/receiver'
import { UPlotCppoptChart } from '../components/UPlotCppoptChart'
import { UPlotTimeseriesChart } from '../components/UPlotTimeseriesChart'
import { jsPDF } from 'jspdf'

function clamp01(x) {
  if (!Number.isFinite(x)) return 0
  return Math.max(0, Math.min(1, x))
}

function formatPct01(x) {
  const pct = Math.round(clamp01(x) * 100)
  return `${pct}%`
}

export function ImportScreen({ t }) {
  const esRef = useRef(null)
  const abortRef = useRef(null)
  const cppoptChartRef = useRef(null)
  const mapChartRef = useRef(null)
  const icpChartRef = useRef(null)
  const prxChartRef = useRef(null)
  const cppChartRef = useRef(null)
  const hrChartRef = useRef(null)
  const sysDiaChartRef = useRef(null)
  const autoDownloadRef = useRef(false)
  const pollRef = useRef({ timer: 0, tries: 0 })

  const [file, setFile] = useState(null)
  const [status, setStatus] = useState({ state: 'idle', error: '' }) // idle | uploading | streaming | finalizing | done | error
  const [meta, setMeta] = useState(null)
  const [progress, setProgress] = useState({ processed: 0, total: 0, percent: 0 })
  const [jobInfo, setJobInfo] = useState(null) // { job_id, events_url, result_url }
  const [metrics, setMetrics] = useState({
    map_10s: [],
    mean_icp_10s: [],
    cpp_10s: [],
    prx_10s: [],
    hr_10s: [],
    sys_10s: [],
    dia_10s: [],
    cppopt_value: null,
  })
  const [final, setFinal] = useState(null)
  const [pdf, setPdf] = useState({ state: 'idle', error: '' }) // idle | downloading | done | error
  const [reportExpanded, setReportExpanded] = useState(false)

  const receiverBase = useMemo(() => getReceiverHttpBase(), [])

  const resetSession = () => {
    if (pollRef.current.timer) window.clearTimeout(pollRef.current.timer)
    pollRef.current = { timer: 0, tries: 0 }
    try {
      esRef.current?.close?.()
    } catch {
      // ignore
    }
    esRef.current = null
    abortRef.current?.abort?.()
    abortRef.current = null
    autoDownloadRef.current = false
    setStatus({ state: 'idle', error: '' })
    setMeta(null)
    setProgress({ processed: 0, total: 0, percent: 0 })
    setJobInfo(null)
    setMetrics({
      map_10s: [],
      mean_icp_10s: [],
      cpp_10s: [],
      prx_10s: [],
      hr_10s: [],
      sys_10s: [],
      dia_10s: [],
      cppopt_value: null,
    })
    setFinal(null)
    setPdf({ state: 'idle', error: '' })
    setReportExpanded(false)
  }

  useEffect(() => {
    return () => {
      try {
        esRef.current?.close?.()
      } catch {
        // ignore
      }
      abortRef.current?.abort?.()
      if (pollRef.current.timer) window.clearTimeout(pollRef.current.timer)
    }
  }, [])

  const canStart = status.state === 'idle' && file
  const canReset = status.state !== 'idle'
  const canPrint = !!final
  const canDownload = !!final && pdf.state !== 'downloading'

  const filenameStem = useMemo(() => {
    const name = String(final?.filename || meta?.filename || file?.name || 'deepflow_report')
    const stem = name.replace(/\.(hdf5|h5|pdf)$/i, '') || 'deepflow_report'
    return stem.replace(/[^\w.-]+/g, '_').slice(0, 80)
  }, [final, meta, file])

  const patientDisplayName = useMemo(() => {
    const name = String(final?.filename || meta?.filename || file?.name || '—')
    return name.replace(/\.(hdf5|h5)$/i, '') || name
  }, [final, meta, file])

  const waitForChartExport = async (ref, { tries = 50, delayMs = 90 } = {}) => {
    for (let i = 0; i < tries; i++) {
      const img = ref?.current?.exportPng?.({ background: '#ffffff' })
      if (img?.dataUrl && img.width > 10 && img.height > 10 && String(img.dataUrl).length > 2000) {
        return img
      }
      await new Promise((r) => window.setTimeout(r, delayMs))
    }
    return null
  }

  const dataUrlToImage = (dataUrl) =>
    new Promise((resolve) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = String(dataUrl || '')
    })

  const makeTitledChartImage = async ({ title, subtitle, chartImg, titlePx = 84 }) => {
    const imgEl = await dataUrlToImage(chartImg?.dataUrl)
    if (!imgEl) return null
    const w = chartImg?.width || imgEl.naturalWidth || imgEl.width
    const h = chartImg?.height || imgEl.naturalHeight || imgEl.height
    if (!w || !h) return null

    const out = document.createElement('canvas')
    out.width = w
    out.height = h + titlePx
    const ctx = out.getContext('2d')
    if (!ctx) return null

    const drawWrapped = (text, x, y, maxW, lineH, maxLines = 2) => {
      const words = String(text || '').split(/\s+/).filter(Boolean)
      const lines = []
      let line = ''
      for (const word of words) {
        const test = line ? `${line} ${word}` : word
        if (ctx.measureText(test).width <= maxW) {
          line = test
        } else {
          if (line) lines.push(line)
          line = word
        }
      }
      if (line) lines.push(line)
      const clipped = lines.slice(0, maxLines)
      for (let i = 0; i < clipped.length; i++) {
        ctx.fillText(clipped[i], x, y + i * lineH)
      }
      if (lines.length > maxLines) {
        const last = clipped[maxLines - 1] || ''
        const ell = '…'
        let s = last
        while (s && ctx.measureText(`${s}${ell}`).width > maxW) s = s.slice(0, -1)
        ctx.fillText(`${s}${ell}`, x, y + (maxLines - 1) * lineH)
      }
    }

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.fillStyle = '#111827'
    ctx.textBaseline = 'alphabetic'
    ctx.font = '800 28px system-ui'
    ctx.fillText(String(title || ''), 18, 34)
    if (subtitle) {
      ctx.fillStyle = '#475569'
      ctx.font = '500 18px system-ui'
      drawWrapped(String(subtitle || ''), 18, 58, out.width - 36, 22, 2)
    }
    ctx.drawImage(imgEl, 0, titlePx)

    return { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height }
  }

  const makeInfoPageImage = ({ title, patient, source, generatedAt }) => {
    const w = 1800
    const h = 1200
    const out = document.createElement('canvas')
    out.width = w
    out.height = h
    const ctx = out.getContext('2d')
    if (!ctx) return null

    const roundRectPath = (x, y, rw, rh, r) => {
      const rr = Math.max(0, Math.min(r, rw / 2, rh / 2))
      ctx.beginPath()
      ctx.moveTo(x + rr, y)
      ctx.arcTo(x + rw, y, x + rw, y + rh, rr)
      ctx.arcTo(x + rw, y + rh, x, y + rh, rr)
      ctx.arcTo(x, y + rh, x, y, rr)
      ctx.arcTo(x, y, x + rw, y, rr)
      ctx.closePath()
    }

    const drawWrapped = (text, x, y, maxW, lineH, maxLines = 2) => {
      const words = String(text || '').split(/\s+/).filter(Boolean)
      const lines = []
      let line = ''
      for (const word of words) {
        const test = line ? `${line} ${word}` : word
        if (ctx.measureText(test).width <= maxW) {
          line = test
        } else {
          if (line) lines.push(line)
          line = word
        }
      }
      if (line) lines.push(line)
      const clipped = lines.slice(0, maxLines)
      for (let i = 0; i < clipped.length; i++) {
        ctx.fillText(clipped[i], x, y + i * lineH)
      }
      if (lines.length > maxLines) {
        const last = clipped[maxLines - 1] || ''
        const ell = '…'
        let s = last
        while (s && ctx.measureText(`${s}${ell}`).width > maxW) s = s.slice(0, -1)
        ctx.fillText(`${s}${ell}`, x, y + (maxLines - 1) * lineH)
      }
    }

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)

    ctx.fillStyle = '#0f172a'
    ctx.font = '800 56px system-ui'
    ctx.fillText(`DeepFlow — ${String(title || '')}`, 90, 130)

    ctx.fillStyle = '#334155'
    ctx.font = '500 26px system-ui'
    ctx.fillText(String(generatedAt || ''), 90, 190)

    const cardX = 90
    const cardY = 260
    const cardW = w - 180
    const cardH = 520
    ctx.fillStyle = '#f8fafc'
    ctx.strokeStyle = '#e2e8f0'
    ctx.lineWidth = 2
    roundRectPath(cardX, cardY, cardW, cardH, 28)
    ctx.fill()
    ctx.stroke()

    const row = (y, k, v) => {
      ctx.fillStyle = '#475569'
      ctx.font = '700 24px system-ui'
      ctx.fillText(String(k || ''), cardX + 40, y)
      ctx.fillStyle = '#0f172a'
      ctx.font = '600 28px system-ui'
      drawWrapped(String(v || '—'), cardX + 340, y - 14, cardW - 380, 34, 2)
    }

    row(cardY + 90, t('importPdfInfoPatient'), patient || '—')
    row(cardY + 170, t('importPdfInfoSource'), source || '—')
    row(cardY + 250, t('importPdfInfoGeneratedAt'), generatedAt || '—')
    row(cardY + 330, t('importPdfInfoSoftware'), 'DeepFlow (web UI) + DeepFlow Receiver')

    ctx.fillStyle = '#0f172a'
    ctx.font = '800 28px system-ui'
    ctx.fillText(String(t('importPdfInfoModelsTitle') || ''), 90, cardY + cardH + 80)
    ctx.fillStyle = '#475569'
    ctx.font = '500 22px system-ui'
    drawWrapped(String(t('importPdfInfoModelsBody') || ''), 90, cardY + cardH + 118, w - 180, 30, 4)

    ctx.fillStyle = '#0f172a'
    ctx.font = '800 28px system-ui'
    ctx.fillText(String(t('importPdfInfoDisclaimerTitle') || ''), 90, cardY + cardH + 260)
    ctx.fillStyle = '#475569'
    ctx.font = '500 22px system-ui'
    drawWrapped(String(t('importPdfInfoDisclaimerBody') || ''), 90, cardY + cardH + 298, w - 180, 30, 6)

    ctx.fillStyle = '#64748b'
    ctx.font = '500 18px system-ui'
    drawWrapped(`User agent: ${navigator.userAgent}`, 90, h - 74, w - 180, 24, 2)

    return { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height }
  }

  const attemptDownloadPdf = async (finalPayload) => {
    if (!finalPayload) return
    setPdf({ state: 'downloading', error: '' })

    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
      const pageW = doc.internal.pageSize.getWidth()
      const pageH = doc.internal.pageSize.getHeight()
      const margin = 36
      const contentW = pageW - margin * 2
      const contentH = pageH - margin * 2

      const sourceName = finalPayload?.filename || meta?.filename || file?.name || '—'
      const patientName = String(sourceName).replace(/\.(hdf5|h5)$/i, '') || String(sourceName || '—')
      const locale = document?.documentElement?.lang || undefined
      const generatedAt = new Date().toLocaleString(locale)

      // Page 1: info only (rendered as an image for robust diacritics)
      const infoImg = makeInfoPageImage({
        title: t('importPdfInfoTitle'),
        patient: patientName,
        source: sourceName,
        generatedAt,
      })
      if (!infoImg?.dataUrl) {
        setPdf({ state: 'error', error: 'PDF info page failed to render' })
        return
      }
      doc.addImage(infoImg.dataUrl, 'PNG', margin, margin, contentW, contentH, undefined, 'FAST')

      // Remaining pages: 2 charts per page, titles baked into the images.
      const chartDefs = [
        { key: 'cppopt', title: 'CPPopt', subtitle: t('importChartCppoptInfo'), ref: cppoptChartRef },
        { key: 'cpp', title: 'CPP', subtitle: t('importChartCppInfo'), ref: cppChartRef },
        { key: 'map', title: 'MAP', subtitle: t('importChartMapInfo'), ref: mapChartRef },
        { key: 'icp', title: 'ICP', subtitle: t('importChartIcpInfo'), ref: icpChartRef },
        { key: 'prx', title: 'PRx', subtitle: t('importChartPrxInfo'), ref: prxChartRef },
        { key: 'hr', title: 'HR', subtitle: t('importChartHrInfo'), ref: hrChartRef },
        { key: 'sysdia', title: 'Sys / Dia', subtitle: t('importChartSysDiaInfo'), ref: sysDiaChartRef },
      ]

      const readyCharts = []
      for (const c of chartDefs) {
        const raw = await waitForChartExport(c.ref, { tries: 70, delayMs: 90 })
        if (!raw?.dataUrl) continue
        const titled = await makeTitledChartImage({ title: c.title, subtitle: c.subtitle, chartImg: raw })
        if (titled?.dataUrl) readyCharts.push({ ...c, img: titled })
      }

      if (!readyCharts.length) {
        setPdf({ state: 'error', error: 'Charts not ready for export' })
        return
      }

      const gap = 16
      const slotH = (contentH - gap) / 2
      for (let i = 0; i < readyCharts.length; i += 2) {
        doc.addPage()
        for (let j = 0; j < 2; j++) {
          const c = readyCharts[i + j]
          if (!c) continue
          const img = c.img
          const maxW = contentW
          const maxH = slotH
          const scale = Math.min(maxW / img.width, maxH / img.height)
          const w = img.width * scale
          const h = img.height * scale
          const x = margin + (maxW - w) / 2
          const y = margin + j * (slotH + gap) + (maxH - h) / 2
          doc.addImage(img.dataUrl, 'PNG', x, y, w, h, undefined, 'FAST')
        }
      }

      doc.save(`${filenameStem}.pdf`)
      setPdf({ state: 'done', error: '' })
    } catch (e) {
      setPdf({ state: 'error', error: String(e?.message || e) })
    }
  }

  const handleFinal = (data) => {
    if (!data) return
    setFinal(data)
    const cppoptValue = data?.metrics?.cppopt?.value
    if (Number.isFinite(Number(cppoptValue))) {
      setMetrics((m) => ({ ...m, cppopt_value: Number(cppoptValue) }))
    }
    setStatus({ state: 'done', error: '' })
    try {
      esRef.current?.close?.()
    } catch {
      // ignore
    }
  }

  const start = async () => {
    if (!file) return
    resetSession()
    setStatus({ state: 'uploading', error: '' })
    const ac = new AbortController()
    abortRef.current = ac

    let job
    try {
      job = await startImportHdf5({ file, signal: ac.signal })
    } catch (e) {
      setStatus({ state: 'error', error: String(e?.message || e) })
      return
    }
    setJobInfo(job)

    const eventsUrl = String(job.events_url || '')
    const fullEventsUrl = eventsUrl.startsWith('http') ? eventsUrl : `${receiverBase}${eventsUrl}`
    const es = new EventSource(fullEventsUrl)
    esRef.current = es
    setStatus({ state: 'streaming', error: '' })

    const onError = () => {
      setStatus((s) => (s.state === 'done' ? s : { state: 'error', error: s.error || 'SSE connection error' }))
      try {
        es.close()
      } catch {
        // ignore
      }
    }

    const parse = (ev) => {
      try {
        return JSON.parse(ev.data)
      } catch {
        return null
      }
    }

    es.addEventListener('meta', (ev) => {
      const data = parse(ev)
      if (!data) return
      setMeta(data)
      setProgress((p) => ({
        processed: Number(data.total_windows) ? 0 : p.processed,
        total: Number(data.total_windows) || p.total,
        percent: 0,
      }))
    })

    es.addEventListener('progress', (ev) => {
      const data = parse(ev)
      if (!data) return
      const processed = Number(data.processed_windows) || 0
      const total = Number(data.total_windows) || 0
      const pct = total > 0 ? processed / total : clamp01(Number(data.percent) / 100)
      setProgress({ processed, total, percent: pct })
    })

    es.addEventListener('partial', (ev) => {
      const data = parse(ev)
      if (!data) return
      const mapV = Number(data.map_10s)
      const icpV = Number(data.mean_icp_10s)
      const cppV = Number(data.cpp_10s)
      const prxV = data.prx_10s == null ? null : Number(data.prx_10s)
      setMetrics((m) => {
        const next = {
          map_10s: m.map_10s.slice(),
          mean_icp_10s: m.mean_icp_10s.slice(),
          cpp_10s: m.cpp_10s.slice(),
          prx_10s: m.prx_10s.slice(),
          hr_10s: m.hr_10s.slice(),
          sys_10s: m.sys_10s.slice(),
          dia_10s: m.dia_10s.slice(),
          cppopt_value: m.cppopt_value,
        }
        if (Number.isFinite(mapV)) next.map_10s.push(mapV)
        if (Number.isFinite(icpV)) next.mean_icp_10s.push(icpV)
        if (Number.isFinite(cppV)) next.cpp_10s.push(cppV)
        next.prx_10s.push(Number.isFinite(prxV) ? prxV : null)

        const max = 600
        if (next.map_10s.length > max) next.map_10s.splice(0, next.map_10s.length - max)
        if (next.mean_icp_10s.length > max) next.mean_icp_10s.splice(0, next.mean_icp_10s.length - max)
        if (next.cpp_10s.length > max) next.cpp_10s.splice(0, next.cpp_10s.length - max)
        if (next.prx_10s.length > max) next.prx_10s.splice(0, next.prx_10s.length - max)
        if (next.hr_10s.length > max) next.hr_10s.splice(0, next.hr_10s.length - max)
        if (next.sys_10s.length > max) next.sys_10s.splice(0, next.sys_10s.length - max)
        if (next.dia_10s.length > max) next.dia_10s.splice(0, next.dia_10s.length - max)
        return next
      })
    })

    es.addEventListener('final', (ev) => {
      const data = parse(ev)
      if (!data) return
      handleFinal(data)
    })

    es.addEventListener('error', (ev) => {
      const data = parse(ev)
      const msg = data?.message ? String(data.message) : 'Import failed'
      setStatus({ state: 'error', error: msg })
      try {
        es.close()
      } catch {
        // ignore
      }
    })

    es.addEventListener('eof', () => {
      try {
        es.close()
      } catch {
        // ignore
      }
    })

    es.onerror = onError
  }

  // If the SSE stream drops the terminal event, fall back to polling the result endpoint once we hit 100%.
  useEffect(() => {
    if (final) return
    if (!jobInfo?.result_url) return
    if (!progress.total || progress.processed < progress.total) return
    if (status.state === 'error' || status.state === 'done') return

    setStatus((s) => (s.state === 'finalizing' ? s : { ...s, state: 'finalizing' }))

    const pollOnce = async () => {
      pollRef.current.tries += 1
      const url = `${receiverBase}${jobInfo.result_url}`
      try {
        const res = await fetch(url)
        if (res.status === 202) {
          // still running
        } else if (res.ok) {
          const data = await res.json()
          handleFinal(data)
          return
        } else {
          const txt = await res.text().catch(() => '')
          setStatus({ state: 'error', error: `${t('importErrorPrefix')}: ${res.status}${txt ? ` ${txt}` : ''}` })
          return
        }
      } catch (e) {
        // ignore a few transient network errors
      }

      if (pollRef.current.tries < 20 && !final) {
        pollRef.current.timer = window.setTimeout(pollOnce, 700)
      } else if (!final) {
        setStatus({ state: 'error', error: `${t('importErrorPrefix')}: ${t('importUploadFinalizing')}` })
      }
    }

    if (!pollRef.current.timer) {
      pollRef.current.timer = window.setTimeout(pollOnce, 350)
    }
    return () => {
      if (pollRef.current.timer) window.clearTimeout(pollRef.current.timer)
      pollRef.current.timer = 0
    }
  }, [final, jobInfo, progress.processed, progress.total, receiverBase, status.state, t])

  // Auto-download PDF once we have final.
  useEffect(() => {
    if (!final) return
    if (autoDownloadRef.current) return
    autoDownloadRef.current = true
    attemptDownloadPdf(final)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [final])

  const lastMap = metrics.map_10s.length ? metrics.map_10s[metrics.map_10s.length - 1] : null
  const lastIcp = metrics.mean_icp_10s.length ? metrics.mean_icp_10s[metrics.mean_icp_10s.length - 1] : null
  const lastCpp = metrics.cpp_10s.length ? metrics.cpp_10s[metrics.cpp_10s.length - 1] : null
  const lastPrx = metrics.prx_10s.length ? metrics.prx_10s[metrics.prx_10s.length - 1] : null

  const finalMetrics = final?.metrics || null
  const cppoptValue = finalMetrics?.cppopt?.value
  const cppoptPoly2 = finalMetrics?.cppopt?.poly2
  const cppoptCurveX = finalMetrics?.cppopt?.curve_x
  const cppoptCurveY = finalMetrics?.cppopt?.curve_y
  const cppoptBinnedX = finalMetrics?.cppopt?.binned_x
  const cppoptBinnedY = finalMetrics?.cppopt?.binned_y

  const xMinutes = useMemo(() => {
    const n = Number(finalMetrics?.map_10s?.length || metrics.map_10s.length || 0)
    const out = new Array(n)
    for (let i = 0; i < n; i++) out[i] = (i * 10) / 60
    return out
  }, [finalMetrics?.map_10s?.length, metrics.map_10s.length])

  const cppoptLine = useMemo(() => {
    const v = Number(cppoptValue)
    if (!Number.isFinite(v)) return null
    const n = xMinutes.length
    if (!n) return null
    const out = new Array(n)
    for (let i = 0; i < n; i++) out[i] = v
    return out
  }, [cppoptValue, xMinutes.length])

  const seriesFromFinal = (key) => (Array.isArray(finalMetrics?.[key]) ? finalMetrics[key] : metrics[key] || [])

  const formatSeries = (arr) => (Array.isArray(arr) ? arr.map((v) => (Number.isFinite(Number(v)) ? Number(v) : null)) : [])

  return (
    <div className="screen">
      <h1 className="screen-h1">{t('importTitle')}</h1>
      <p className="screen-lead">{t('importDesc')}</p>

      <div className="import-grid" role="group" aria-label="HDF5 import">
        <section className="import-card no-print" aria-label="Upload">
          <div className="import-card-header">
            <div className="import-card-title">{t('importUploadTitle')}</div>
            <div className="import-card-meta" aria-label={status.state}>
              {status.state === 'uploading'
                ? t('importUploadUploading')
                : status.state === 'finalizing'
                  ? t('importUploadFinalizing')
                  : status.state === 'streaming'
                    ? t('importUploadProcessing')
                    : status.state === 'done'
                      ? t('importLiveFinal')
                      : t('importLivePreview')}
            </div>
          </div>

          <div className="import-card-body">
            <label className="import-file">
              <input
                className="import-file-input"
                type="file"
                accept=".hdf5,.h5,application/x-hdf5"
                disabled={status.state === 'uploading' || status.state === 'streaming'}
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <span className="import-file-name">{file?.name || t('importUploadPick')}</span>
            </label>

            <div className="import-actions">
              <button type="button" className="action-card import-action" disabled={!canStart} onClick={start}>
                <span className="action-content">
                  <span className="action-title">{t('importUploadStart')}</span>
                  <span className="action-desc">
                    {status.state === 'uploading'
                      ? t('importUploadUploading')
                      : status.state === 'streaming'
                        ? t('importUploadProcessing')
                        : status.state === 'finalizing'
                          ? t('importUploadFinalizing')
                          : t('importUploadStartDesc')}
                  </span>
                </span>
              </button>

              <button
                type="button"
                className="icon-button"
                disabled={!canReset}
                aria-label={t('importUploadResetAria')}
                onClick={resetSession}
              >
                ↺
              </button>
            </div>

            <div className="import-progress" aria-label="Progress">
              <div className="import-progress-row">
                <div className="import-progress-label">{t('importProgressLabel')}</div>
                <div className="import-progress-meta">
                  {progress.total ? `${progress.processed}/${progress.total}` : '—'} ({formatPct01(progress.percent)})
                </div>
              </div>
              <div className="import-progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.percent * 100)}>
                <div className="import-progress-fill" style={{ width: formatPct01(progress.percent) }} />
              </div>
            </div>

            {status.state === 'error' ? (
              <div className="screen-note">
                {t('importErrorPrefix')}: {status.error}
              </div>
            ) : null}
            {status.state === 'done' && pdf.state === 'downloading' ? (
              <div className="screen-note">{t('importPdfAutoNote')}</div>
            ) : null}
            {status.state === 'done' && pdf.state === 'error' ? (
              <div className="screen-note">
                {t('importErrorPrefix')}: {pdf.error}
              </div>
            ) : null}
            {meta ? (
              <div className="screen-note">
                {t('importMetaFile')}: <b>{patientDisplayName}</b> · {t('importMetaWindows')}: <b>{meta.total_windows}</b> ·{' '}
                {t('importMetaWindowLen')}: <b>{meta.window_len}</b>
              </div>
            ) : null}
          </div>
        </section>

        <section className="import-card no-print" aria-label="Metrics preview">
          <div className="import-card-header">
            <div className="import-card-title">{t('importLiveTitle')}</div>
            <div className="import-card-meta">{status.state === 'done' ? t('importLiveFinal') : t('importLivePreview')}</div>
          </div>
          <div className="import-card-body">
            <div className="import-metrics">
              <div className="import-metric">
                <div className="import-metric-k">{t('importMetricMap')}</div>
                <div className="import-metric-v">{lastMap == null ? '—' : Number(lastMap).toFixed(2)}</div>
              </div>
              <div className="import-metric">
                <div className="import-metric-k">{t('importMetricMeanIcp')}</div>
                <div className="import-metric-v">{lastIcp == null ? '—' : Number(lastIcp).toFixed(2)}</div>
              </div>
              <div className="import-metric">
                <div className="import-metric-k">{t('importMetricCpp')}</div>
                <div className="import-metric-v">{lastCpp == null ? '—' : Number(lastCpp).toFixed(2)}</div>
              </div>
              <div className="import-metric">
                <div className="import-metric-k">{t('importMetricPrx')}</div>
                <div className="import-metric-v">
                  {lastPrx == null || !Number.isFinite(lastPrx) ? '—' : Number(lastPrx).toFixed(3)}
                </div>
              </div>
              <div className="import-metric">
                <div className="import-metric-k">{t('importMetricCppopt')}</div>
                <div className="import-metric-v">
                  {metrics.cppopt_value == null || !Number.isFinite(metrics.cppopt_value) ? '—' : Number(metrics.cppopt_value).toFixed(1)}
                </div>
              </div>
            </div>

            <div className="import-actions import-actions--bottom">
              <button
                type="button"
                className="action-card import-action"
                disabled={!canDownload}
                onClick={() => attemptDownloadPdf(final)}
              >
                <span className="action-content">
                  <span className="action-title">{t('importPdfDownload')}</span>
                  <span className="action-desc">{t('importPdfDownloadDesc')}</span>
                </span>
              </button>

              <button type="button" className="icon-button" disabled={!canPrint} aria-label={t('importPdfPrint')} onClick={() => window.print()}>
                ⎙
              </button>
            </div>
          </div>
        </section>
      </div>

      {final ? (
        <div className="import-report" aria-label="Report">
          <div className="import-report-header">
            <div className="import-report-title">{t('importReportTitle')}</div>
            <div className="import-report-meta">
              <span className="import-report-pill">
                {t('importReportFilePill')}: <b>{patientDisplayName}</b>
              </span>
              <span className="import-report-pill">
                {t('importReportCppoptPill')}: <b>{Number.isFinite(Number(cppoptValue)) ? Number(cppoptValue).toFixed(1) : '—'}</b>
              </span>
              <button
                type="button"
                className="import-report-toggle no-print"
                onClick={() => setReportExpanded((v) => !v)}
                aria-expanded={reportExpanded ? 'true' : 'false'}
              >
                {reportExpanded ? t('importReportToggleHide') : t('importReportToggleShow')}
              </button>
            </div>
          </div>

          <div className={pdf.state === 'downloading' ? 'pdf-export-stage' : ''}>
            {reportExpanded || pdf.state === 'downloading' ? (
              <div className="import-report-grid">
                <div className="import-report-card">
                  <UPlotCppoptChart
                    ref={cppoptChartRef}
                    scatterCpp={finalMetrics?.cpp_for_prx || finalMetrics?.cpp_10s || []}
                    scatterPrx={finalMetrics?.prx_10s || []}
                    curveX={cppoptCurveX || []}
                    curveY={cppoptCurveY || []}
                    poly2={cppoptPoly2 || null}
                    cppopt={cppoptValue}
                    binnedX={cppoptBinnedX || []}
                    binnedY={cppoptBinnedY || []}
                  />
                  <div className="import-report-caption">{t('importChartCppoptInfo')}</div>
                </div>

                <div className="import-report-card">
                  <UPlotTimeseriesChart
                    ref={mapChartRef}
                    x={xMinutes}
                    xLabel="min"
                    yLabel="mmHg"
                    series={[{ label: 'MAP', color: '#d97706', data: formatSeries(seriesFromFinal('map_10s')) }]}
                    height={220}
                  />
                  <div className="import-report-caption">{t('importChartMapInfo')}</div>
                </div>

                <div className="import-report-card">
                  <UPlotTimeseriesChart
                    ref={icpChartRef}
                    x={xMinutes}
                    xLabel="min"
                    yLabel="mmHg"
                    series={[{ label: 'ICP', color: '#0ea5a5', data: formatSeries(seriesFromFinal('mean_icp_10s')) }]}
                    height={220}
                  />
                  <div className="import-report-caption">{t('importChartIcpInfo')}</div>
                </div>

                <div className="import-report-card">
                  <UPlotTimeseriesChart
                    ref={prxChartRef}
                    x={xMinutes}
                    xLabel="min"
                    yLabel=""
                    series={[{ label: 'PRx', color: '#7c3aed', data: formatSeries(seriesFromFinal('prx_10s')) }]}
                    height={220}
                  />
                  <div className="import-report-caption">{t('importChartPrxInfo')}</div>
                </div>

                <div className="import-report-card">
                  <UPlotTimeseriesChart
                    ref={cppChartRef}
                    x={xMinutes}
                    xLabel="min"
                    yLabel="mmHg"
                    series={[
                      { label: 'CPP', color: '#2563eb', data: formatSeries(seriesFromFinal('cpp_10s')) },
                      ...(cppoptLine
                        ? [{ label: 'CPPopt', color: '#067647', data: cppoptLine, width: 2, dash: [6, 4] }]
                        : []),
                    ]}
                    height={220}
                  />
                  <div className="import-report-caption">{t('importChartCppInfo')}</div>
                </div>

                <div className="import-report-card">
                  <UPlotTimeseriesChart
                    ref={hrChartRef}
                    x={xMinutes}
                    xLabel="min"
                    yLabel="bpm"
                    series={[{ label: 'HR', color: '#b42318', data: formatSeries(seriesFromFinal('hr_10s')) }]}
                    height={220}
                  />
                  <div className="import-report-caption">{t('importChartHrInfo')}</div>
                </div>

                <div className="import-report-card">
                  <UPlotTimeseriesChart
                    ref={sysDiaChartRef}
                    x={xMinutes}
                    xLabel="min"
                    yLabel="mmHg"
                    series={[
                      { label: 'Sys', color: '#f59e0b', data: formatSeries(seriesFromFinal('sys_10s')) },
                      { label: 'Dia', color: '#10b981', data: formatSeries(seriesFromFinal('dia_10s')) },
                    ]}
                    height={220}
                  />
                  <div className="import-report-caption">{t('importChartSysDiaInfo')}</div>
                </div>
              </div>
            ) : null}
          </div>

          <div className="screen-note no-print" aria-label="Final result">
            {t('importDonePoints')}: {finalMetrics?.map_10s?.length ?? 0}
          </div>
        </div>
      ) : null}
    </div>
  )
}

