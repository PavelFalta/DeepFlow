import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'

function polyval2({ a, b, c }, x) {
  return a * x * x + b * x + c
}

function buildPlotData({ scatterCpp, scatterPrx, curveX, curveY, poly2, cppopt }) {
  const pts = []

  const aRaw = poly2?.a
  const bRaw = poly2?.b
  const cRaw = poly2?.c
  const a = typeof aRaw === 'number' ? aRaw : Number.NaN
  const b = typeof bRaw === 'number' ? bRaw : Number.NaN
  const c = typeof cRaw === 'number' ? cRaw : Number.NaN
  const hasPoly = Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c)

  const cpp = Array.isArray(scatterCpp) ? scatterCpp : []
  const prx = Array.isArray(scatterPrx) ? scatterPrx : []
  const n = Math.min(cpp.length, prx.length)

  for (let i = 0; i < n; i++) {
    if (cpp[i] == null || prx[i] == null) continue
    const x = Number(cpp[i])
    const y = Number(prx[i])
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    // tiny jitter helps if x repeats
    pts.push({
      x: x + i * 1e-6,
      scatterY: y,
      fitY: hasPoly ? polyval2({ a, b, c }, x) : null,
      minY: null,
      binnedY: null,
    })
  }

  const curve = Array.isArray(curveX) ? curveX : []
  const cy = Array.isArray(curveY) ? curveY : []
  for (let i = 0; i < curve.length; i++) {
    if (curve[i] == null) continue
    const x = Number(curve[i])
    if (!Number.isFinite(x)) continue
    const yFromBackend = cy.length === curve.length && cy[i] != null ? Number(cy[i]) : Number.NaN
    pts.push({
      x,
      scatterY: null,
      fitY: Number.isFinite(yFromBackend) ? yFromBackend : hasPoly ? polyval2({ a, b, c }, x) : null,
      minY: null,
      binnedY: null,
    })
  }

  const optX = Number(cppopt)
  if (Number.isFinite(optX)) {
    pts.push({
      x: optX,
      scatterY: null,
      fitY: null,
      minY: hasPoly ? polyval2({ a, b, c }, optX) : null,
      binnedY: null,
    })
  }

  pts.sort((p, q) => p.x - q.x)

  const xArr = new Array(pts.length)
  const scatterArr = new Array(pts.length)
  const fitArr = new Array(pts.length)
  const minArr = new Array(pts.length)
  const binnedArr = new Array(pts.length)
  for (let i = 0; i < pts.length; i++) {
    xArr[i] = pts[i].x
    scatterArr[i] = pts[i].scatterY
    fitArr[i] = pts[i].fitY
    minArr[i] = pts[i].minY
    binnedArr[i] = pts[i].binnedY
  }

  return [xArr, scatterArr, binnedArr, fitArr, minArr]
}

export const UPlotCppoptChart = forwardRef(function UPlotCppoptChart(
  { scatterCpp, scatterPrx, curveX, curveY, poly2, cppopt, binnedX, binnedY },
  ref
) {
  const mountRef = useRef(null)
  const plotRef = useRef(null)
  const optRef = useRef(Number(cppopt))

  const data = useMemo(() => {
    const d = buildPlotData({ scatterCpp, scatterPrx, curveX, curveY, poly2, cppopt })
    // Overlay binned mean points (same x-axis), as separate series.
    const x = d[0]
    const binnedSeries = d[2]
    const bx = Array.isArray(binnedX) ? binnedX : []
    const by = Array.isArray(binnedY) ? binnedY : []
    const n = Math.min(bx.length, by.length)
    for (let i = 0; i < n; i++) {
      if (bx[i] == null || by[i] == null) continue
      const xv = Number(bx[i])
      const yv = Number(by[i])
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue
      // Insert as additional points by pushing into arrays; uPlot expects aligned x.
      x.push(xv + i * 1e-6)
      d[1].push(null) // scatter
      binnedSeries.push(yv) // binned mean
      d[3].push(null) // fit
      d[4].push(null) // min
    }
    // Re-sort by x after appending.
    const order = x.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v).map((o) => o.i)
    const sortArr = (arr) => order.map((i) => arr[i])
    return [sortArr(d[0]), sortArr(d[1]), sortArr(d[2]), sortArr(d[3]), sortArr(d[4])]
  }, [scatterCpp, scatterPrx, curveX, poly2, cppopt, binnedX, binnedY])

  useEffect(() => {
    optRef.current = Number(cppopt)
    plotRef.current?.redraw?.()
  }, [cppopt])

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
    const textColor = getVar('--text', '#111')
    const accent = getVar('--accent', '#0B5FFF')

    const vlinePlugin = {
      hooks: {
        draw: [
          (u) => {
            const optX = optRef.current
            if (!Number.isFinite(optX)) return
            const x = u.valToPos(optX, 'x', true)
            if (!Number.isFinite(x)) return
            const { top, height } = u.bbox
            const ctx = u.ctx
            ctx.save()
            ctx.strokeStyle = '#067647'
            ctx.lineWidth = 1
            ctx.setLineDash([6, 4])
            ctx.beginPath()
            ctx.moveTo(x, top)
            ctx.lineTo(x, top + height)
            ctx.stroke()
            ctx.restore()
          },
        ],
      },
    }

    const opts = {
      width: el.clientWidth || 700,
      height: el.clientHeight || 320,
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
          label: 'CPP',
          labelFont: '12px system-ui',
        },
        {
          show: true,
          stroke: axisColor,
          grid: { show: true, stroke: gridColor, width: 1 },
          ticks: { show: true, stroke: gridColor, width: 1 },
          font: '12px system-ui',
          label: 'PRx',
          labelFont: '12px system-ui',
        },
      ],
      series: [
        {},
        {
          label: 'Scatter',
          stroke: textColor,
          width: 0,
          points: { show: true, size: 4, fill: textColor, stroke: textColor },
          paths: uPlot.paths.points(),
        },
        {
          label: 'Binned mean',
          stroke: accent,
          width: 0,
          points: { show: true, size: 6, fill: accent, stroke: accent },
          paths: uPlot.paths.points(),
        },
        {
          label: 'Quadratic fit',
          stroke: accent,
          width: 2,
          points: { show: false },
        },
        {
          label: 'CPPopt',
          stroke: '#067647',
          width: 0,
          points: { show: true, size: 9, fill: '#067647', stroke: '#067647' },
          paths: uPlot.paths.points(),
        },
      ],
      plugins: [vlinePlugin],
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

  return <div className="import-figure" ref={mountRef} />
})

