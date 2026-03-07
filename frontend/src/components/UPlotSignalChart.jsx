import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

export const UPlotSignalChart = forwardRef(function UPlotSignalChart(
  {
    yMin = 0,
    yMax = 1,
    yPad = 5,
    sampleRateHz = 100,
    signalName = '',
    colorRaw = '#D97706',
    colorProcessed = '#0B5FFF',
    labelRaw = 'Raw',
    labelProcessed = 'Processed',
  },
  ref
) {
  const wrapRef = useRef(null)
  const mountRef = useRef(null)
  const plotRef = useRef(null)
  const rafRef = useRef(0)
  const tooltipRef = useRef(null)

  const dataRef = useRef({
    x: [],
    raw: [],
    processed: [],
    maxLen: 2400,
    trimBatch: 256,
    xCounter: 0,
    dirty: false,
    resetScalesNext: true,
  })

  const scheduleDraw = () => {
    if (rafRef.current) return
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0
      const p = plotRef.current
      if (!p) return
      const d = dataRef.current
      if (!d.dirty) return
      d.dirty = false
      const shouldReset =
        d.resetScalesNext || d.x.length < 2 || d.raw.length < 2 || d.processed.length < 2
      d.resetScalesNext = false
      p.setData([d.x, d.raw, d.processed], shouldReset)

      // Keep the plot in "live" mode with a FIXED window width from the start.
      // This prevents early samples from being stretched across the full plot width while the window fills.
      if (d.x.length > 2) {
        const lastX = d.x[d.x.length - 1]
        const maxX = Math.max(d.maxLen - 1, lastX)
        const minX = Math.max(0, maxX - (d.maxLen - 1))
        p.setScale('x', { min: minX, max: maxX })
      }
    })
  }

  useImperativeHandle(ref, () => ({
    appendSample: ({ raw, processed }) => {
      const d = dataRef.current
      const x = d.xCounter++
      d.x.push(x)
      d.raw.push(raw)
      d.processed.push(typeof processed === 'number' && Number.isFinite(processed) ? processed : null)
      // Trim in batches to avoid O(n) shift on every sample.
      if (d.x.length > d.maxLen + d.trimBatch) {
        const remove = d.x.length - d.maxLen
        d.x.splice(0, remove)
        d.raw.splice(0, remove)
        d.processed.splice(0, remove)
      }
      d.dirty = true
      scheduleDraw()
    },
    reset: () => {
      const d = dataRef.current
      d.xCounter = 0
      d.x.length = 0
      d.raw.length = 0
      d.processed.length = 0
      d.dirty = true
      d.resetScalesNext = true
      scheduleDraw()
    },
  }))

  useEffect(() => {
    const el = mountRef.current
    if (!el) return

    const getVar = (name, fallback) => {
      try {
        return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
      } catch {
        return fallback
      }
    }

    const axisColor = getVar('--muted', '#666')
    const gridColor = getVar('--border', '#ddd')

    const formatTime = (x) => {
      const sr = Number(sampleRateHz)
      if (!Number.isFinite(sr) || sr <= 0) return ''
      const sec = Math.max(0, x / sr)
      const m = Math.floor(sec / 60)
      const s = Math.floor(sec % 60)
      return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`
    }

    const opts = {
      width: el.clientWidth || 600,
      height: el.clientHeight || 220,
      cursor: {
        show: true,
        x: true,
        y: false,
        drag: { x: false, y: false, setScale: false },
        points: { show: false },
      },
      legend: { show: false },
      focus: { alpha: 0 },
      scales: {
        x: { time: false },
        y: {
          auto: true,
          range: (u, min, max) => {
            // Dynamic Y range should be derived from the MODEL (processed) signal only.
            const proc = u?.data?.[2] || []
            let pMin = Infinity
            let pMax = -Infinity
            for (let i = 0; i < proc.length; i++) {
              const v = Number(proc[i])
              if (!Number.isFinite(v)) continue
              if (v < pMin) pMin = v
              if (v > pMax) pMax = v
            }

            if (!Number.isFinite(pMin) || !Number.isFinite(pMax)) return [yMin, yMax]
            if (pMin === pMax) {
              const pad = Math.max(1, yPad)
              return [pMin - pad, pMax + pad]
            }
            return [pMin - yPad, pMax + yPad]
          },
        },
      },
      axes: [
        {
          show: true,
          stroke: axisColor,
          grid: { show: false, stroke: gridColor, width: 1 },
          ticks: { show: true, stroke: gridColor, width: 1 },
          font: '12px system-ui',
          size: 28,
          splits: (u, axisIdx, min, max) => {
            const sr = Number(sampleRateHz)
            const step = Math.max(1, Math.round((Number.isFinite(sr) && sr > 0 ? sr : 100) * 10))
            const out = []
            const start = Math.ceil(min / step) * step
            for (let v = start; v <= max; v += step) out.push(v)
            return out
          },
          values: (u, splits) => splits.map((v) => formatTime(v)),
        }, // x
        {
          show: true,
          stroke: axisColor,
          grid: { show: true, stroke: gridColor, width: 1 },
          ticks: { show: true, stroke: gridColor, width: 1 },
          font: '12px system-ui',
          size: 44,
        }, // y
      ],
      series: [
        {},
        { label: labelRaw, stroke: colorRaw, width: 2, points: { show: false } },
        {
          label: labelProcessed,
          stroke: colorProcessed,
          width: 2,
          points: { show: false },
        },
      ],
      hooks: {
        setCursor: [
          (u) => {
            const tip = tooltipRef.current
            if (!tip) return
            const idx = u.cursor.idx
            if (idx == null || idx < 0) {
              tip.style.opacity = '0'
              return
            }
            const proc = u.data[2]?.[idx]
            if (proc == null) {
              tip.style.opacity = '0'
              return
            }
            tip.style.opacity = '1'
            tip.querySelector('[data-k="proc"]').textContent =
              proc == null ? '—' : Number(proc).toFixed(1)
          },
        ],
      },
    }

    const d = dataRef.current
    const p = new uPlot(opts, [d.x, d.raw, d.processed], el)
    plotRef.current = p

    const ro = new ResizeObserver(() => {
      if (!plotRef.current || !mountRef.current) return
      plotRef.current.setSize({
        width: mountRef.current.clientWidth,
        height: mountRef.current.clientHeight,
      })
    })
    ro.observe(el)

    return () => {
      ro.disconnect()
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
      plotRef.current?.destroy?.()
      plotRef.current = null
    }
  }, [colorProcessed, colorRaw, labelProcessed, labelRaw, sampleRateHz, signalName, yMax, yMin, yPad])

  return (
    <div className="uplot-wrap" ref={wrapRef}>
      <div className="uplot-mount" ref={mountRef} />
      <div className="uplot-tooltip" ref={tooltipRef} aria-hidden="true">
        <div className="uplot-tooltip-row">
          <span className="uplot-tooltip-k">{signalName || labelProcessed}</span>
          <span className="uplot-tooltip-v" data-k="proc">
            —
          </span>
        </div>
      </div>
    </div>
  )
})

