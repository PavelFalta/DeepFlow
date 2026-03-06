import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

function clampToMax(arr, maxLen) {
  if (arr.length <= maxLen) return
  arr.splice(0, arr.length - maxLen)
}

export const UPlotSignalChart = forwardRef(function UPlotSignalChart(
  { yMin = 0, yMax = 1, colorRaw = '#D97706', colorProcessed = '#0B5FFF' },
  ref
) {
  const rootRef = useRef(null)
  const plotRef = useRef(null)
  const rafRef = useRef(0)

  const dataRef = useRef({
    x: [],
    raw: [],
    processed: [],
    maxLen: 2400,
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
    appendSample: ({ raw, processed }) => {
      const d = dataRef.current
      const x = d.xCounter++
      d.x.push(x)
      d.raw.push(raw)
      d.processed.push(
        typeof processed === 'number' && Number.isFinite(processed) ? processed : raw
      )
      clampToMax(d.x, d.maxLen)
      clampToMax(d.raw, d.maxLen)
      clampToMax(d.processed, d.maxLen)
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

    const opts = {
      width: el.clientWidth || 600,
      height: el.clientHeight || 220,
      cursor: { show: false },
      legend: { show: false },
      focus: { alpha: 0 },
      scales: {
        x: { time: false },
        y: { range: [yMin, yMax] },
      },
      axes: [
        { show: false },
        { show: false },
      ],
      series: [
        {},
        { stroke: colorRaw, width: 2, points: { show: false } },
        { stroke: colorProcessed, width: 2, dash: [6, 6], points: { show: false } },
      ],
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
  }, [colorProcessed, colorRaw, yMax, yMin])

  return <div className="uplot-host" ref={rootRef} />
})

