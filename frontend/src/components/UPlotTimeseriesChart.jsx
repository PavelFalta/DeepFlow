import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'

function normalizeSeries(series) {
  if (!Array.isArray(series)) return []
  return series
    .map((s) => ({
      label: String(s?.label || ''),
      color: String(s?.color || '#0B5FFF'),
      data: Array.isArray(s?.data) ? s.data : [],
      width: Number.isFinite(Number(s?.width)) ? Number(s.width) : 2,
      dash: Array.isArray(s?.dash) ? s.dash : null,
    }))
    .filter((s) => s.label && s.data.length)
}

function buildData({ x, series }) {
  const xs = Array.isArray(x) ? x : []
  const out = [xs]
  for (const s of series) {
    out.push(s.data)
  }
  return out
}

export const UPlotTimeseriesChart = forwardRef(function UPlotTimeseriesChart(
  { x, series, xLabel = 'Time', yLabel = '', height = 220 },
  ref
) {
  const mountRef = useRef(null)
  const plotRef = useRef(null)

  const seriesNorm = useMemo(() => normalizeSeries(series), [series])
  const data = useMemo(() => buildData({ x, series: seriesNorm }), [x, seriesNorm])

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

    const opts = {
      width: el.clientWidth || 700,
      height: Math.max(160, Number(height) || 220),
      legend: { show: false },
      cursor: {
        show: true,
        x: true,
        y: true,
        drag: { x: false, y: false, setScale: false },
        points: { show: false },
      },
      scales: {
        x: { time: false },
        y: { auto: true },
      },
      axes: [
        {
          show: true,
          stroke: axisColor,
          grid: { show: true, stroke: gridColor, width: 1 },
          ticks: { show: true, stroke: gridColor, width: 1 },
          font: '12px system-ui',
          label: xLabel,
          labelFont: '12px system-ui',
        },
        {
          show: true,
          stroke: axisColor,
          grid: { show: true, stroke: gridColor, width: 1 },
          ticks: { show: true, stroke: gridColor, width: 1 },
          font: '12px system-ui',
          label: yLabel,
          labelFont: '12px system-ui',
        },
      ],
      series: [
        {},
        ...seriesNorm.map((s) => ({
          label: s.label,
          stroke: s.color,
          width: Number.isFinite(Number(s.width)) ? Number(s.width) : 2,
          dash: Array.isArray(s.dash) ? s.dash : undefined,
          points: { show: false },
        })),
      ],
    }

    const p = new uPlot(opts, data, el)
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
      plotRef.current?.destroy?.()
      plotRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    plotRef.current?.setData?.(data, true)
  }, [data])

  useImperativeHandle(ref, () => ({
    exportPng: ({ background = '#ffffff' } = {}) => {
      const root = mountRef.current
      if (!root) return null
      const canvases = Array.from(root.querySelectorAll('canvas'))
      if (!canvases.length) return null

      const w = canvases[0].width
      const h = canvases[0].height
      if (!w || !h) return null

      const out = document.createElement('canvas')
      out.width = w
      out.height = h
      const ctx = out.getContext('2d')
      if (!ctx) return null

      ctx.fillStyle = background
      ctx.fillRect(0, 0, w, h)
      for (const c of canvases) {
        try {
          ctx.drawImage(c, 0, 0)
        } catch {
          // ignore
        }
      }
      return { dataUrl: out.toDataURL('image/png'), width: w, height: h }
    },
  }))

  return <div className="import-figure" ref={mountRef} style={{ height: Math.max(160, Number(height) || 220) }} />
})

