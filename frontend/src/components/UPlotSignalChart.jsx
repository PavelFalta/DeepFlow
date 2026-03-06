import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

export const UPlotSignalChart = forwardRef(function UPlotSignalChart(
  {
    yMin = 0,
    yMax = 1,
    yPad = 5,
    colorRaw = '#D97706',
    colorProcessed = '#0B5FFF',
    labelRaw = 'Raw',
    labelProcessed = 'Processed',
    hoverX,
    onHoverX,
    loading = false,
    loadingTitle = 'Preparing stream',
    loadingQuote = '',
  },
  ref
) {
  const rootRef = useRef(null)
  const plotRef = useRef(null)
  const rafRef = useRef(0)
  const tooltipRef = useRef(null)
  const lastHoverXRef = useRef(null)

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

      // Keep the plot in "live" mode by pinning the X-scale to the latest samples.
      if (d.x.length > 2) {
        const lastX = d.x[d.x.length - 1]
        const span = Math.min(d.maxLen, d.x.length)
        const minX = Math.max(0, lastX - span + 1)
        p.setScale('x', { min: minX, max: lastX })
      }
    })
  }

  useImperativeHandle(ref, () => ({
    appendSample: ({ x, raw, processed }) => {
      const d = dataRef.current
      const xx = typeof x === 'number' ? x : d.xCounter++
      d.xCounter = Math.max(d.xCounter, xx + 1)
      d.x.push(xx)
      d.raw.push(raw == null || !Number.isFinite(raw) ? null : raw)
      d.processed.push(
        typeof processed === 'number' && Number.isFinite(processed)
          ? processed
          : raw == null || !Number.isFinite(raw)
            ? null
            : raw
      )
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
    const el = rootRef.current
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
            if (!Number.isFinite(min) || !Number.isFinite(max)) return [yMin, yMax]
            if (min === max) {
              const pad = Math.max(1, yPad)
              return [min - pad, max + pad]
            }
            return [min - yPad, max + yPad]
          },
        },
      },
      axes: [
        { show: false }, // x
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
          dash: [6, 6],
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
              onHoverX?.(null)
              return
            }
            const xVal = u.data[0]?.[idx]
            if (xVal != null) onHoverX?.(xVal)
            const raw = u.data[1]?.[idx]
            const proc = u.data[2]?.[idx]
            if (raw == null && proc == null) {
              tip.style.opacity = '0'
              return
            }
            tip.style.opacity = '1'
            tip.querySelector('[data-k="raw"]').textContent =
              raw == null ? '—' : Number(raw).toFixed(1)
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
      if (!plotRef.current || !rootRef.current) return
      plotRef.current.setSize({
        width: rootRef.current.clientWidth,
        height: rootRef.current.clientHeight,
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
  }, [colorProcessed, colorRaw, labelProcessed, labelRaw, onHoverX, yMax, yMin, yPad])

  useEffect(() => {
    const p = plotRef.current
    const tip = tooltipRef.current
    if (!p || !tip) return
    if (hoverX == null) {
      tip.style.opacity = '0'
      lastHoverXRef.current = null
      return
    }
    if (hoverX === lastHoverXRef.current) return
    lastHoverXRef.current = hoverX

    const d = dataRef.current
    const startX = d.x[0]
    if (startX == null) {
      tip.style.opacity = '0'
      return
    }
    const idx = hoverX - startX
    if (idx < 0 || idx >= d.x.length) {
      tip.style.opacity = '0'
      return
    }
    const raw = d.raw[idx]
    const proc = d.processed[idx]
    if (raw == null && proc == null) {
      tip.style.opacity = '0'
      return
    }
    tip.style.opacity = '1'
    tip.querySelector('[data-k="raw"]').textContent = raw == null ? '—' : Number(raw).toFixed(1)
    tip.querySelector('[data-k="proc"]').textContent = proc == null ? '—' : Number(proc).toFixed(1)
  }, [hoverX])

  return (
    <div className="uplot-host" ref={rootRef}>
      {loading ? (
        <div className="uplot-loading" aria-hidden="true">
          <div className="uplot-loading-spinner" />
          <div className="uplot-loading-text">
            <div className="uplot-loading-title">{loadingTitle}</div>
            <div key={loadingQuote} className="uplot-loading-quote">
              {loadingQuote}
            </div>
          </div>
        </div>
      ) : null}
      <div className="uplot-tooltip" ref={tooltipRef} aria-hidden="true">
        <div className="uplot-tooltip-row">
          <span className="uplot-tooltip-k">{labelRaw}</span>
          <span className="uplot-tooltip-v" data-k="raw">
            —
          </span>
        </div>
        <div className="uplot-tooltip-row">
          <span className="uplot-tooltip-k">{labelProcessed}</span>
          <span className="uplot-tooltip-v" data-k="proc">
            —
          </span>
        </div>
      </div>
    </div>
  )
})

