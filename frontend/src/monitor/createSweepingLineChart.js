import {
  CategoryAxis,
  EllipsePointMarker,
  EventHandler,
  FastLineRenderableSeries,
  NumberRange,
  NumericAxis,
  SciChartJSLightTheme,
  SciChartSurface,
  XyDataSeries,
} from 'scichart'

const DEFAULT_FIFO_CAPACITY = 2400
const DEFAULT_GAP_POINTS = 60

function createMinimalTheme() {
  return {
    ...new SciChartJSLightTheme(),
    sciChartBackground: '#00000000',
    loadingAnimationBackground: '#00000000',
    gridBorderBrush: '#00000000',
    axisBandsFill: '#00000000',
    axisBorder: '#00000000',
    tickTextBrush: '#00000000',
    majorGridLineBrush: '#00000000',
    minorGridLineBrush: '#00000000',
  }
}

function generateEcgSample(t) {
  const base = 0.5 + 0.04 * Math.sin(t * 1.6) + 0.015 * Math.sin(t * 12)
  const phase = (t % 1.8) / 1.8
  const spike =
    phase < 0.02
      ? 0.22 * (1 - phase / 0.02)
      : phase < 0.04
        ? -0.08 * ((phase - 0.02) / 0.02)
        : 0
  const noise = 0.004 * Math.sin(t * 70) + 0.003 * Math.sin(t * 92)
  return base + spike + noise
}

function generatePressureSample(t) {
  const wave = 0.55 + 0.11 * Math.sin(t * 0.9) + 0.03 * Math.sin(t * 2.7)
  const pulse = 0.02 * Math.max(0, Math.sin(t * 3.2))
  const noise = 0.004 * Math.sin(t * 18) + 0.002 * Math.sin(t * 41)
  return wave + pulse + noise
}

function generateAbpSample(t) {
  const pulse = Math.max(0, Math.sin(t * 2.2))
  const dicrotic = 0.08 * Math.max(0, Math.sin(t * 2.2 + 1.7))
  const slow = 0.03 * Math.sin(t * 0.35)
  const noise = 0.004 * Math.sin(t * 33) + 0.002 * Math.sin(t * 57)
  return 0.45 + 0.22 * pulse - dicrotic + slow + noise
}

function generateIcpSample(t) {
  const resp = 0.03 * Math.sin(t * 0.45)
  const wave = 0.06 * Math.sin(t * 1.3) + 0.02 * Math.sin(t * 3.9)
  const noise = 0.003 * Math.sin(t * 21)
  return 0.5 + resp + wave + noise
}

export function createSweepingLineChart({
  yRange = [0, 1],
  stroke = '#F48420',
  sampleMs = 20,
  capacity = DEFAULT_FIFO_CAPACITY,
  gapPoints = DEFAULT_GAP_POINTS,
  generator = (t) => Math.sin(t),
  infoEveryMs = 250,
  infoMapper,
} = {}) {
  return async (rootElement) => {
    const { sciChartSurface, wasmContext } = await SciChartSurface.create(rootElement, {
      theme: createMinimalTheme(),
    })

    sciChartSurface.padding = { left: 0, top: 0, right: 0, bottom: 0 }

    const xAxis = new CategoryAxis(wasmContext, {
      visibleRange: new NumberRange(0, capacity),
      isVisible: false,
    })
    const yAxis = new NumericAxis(wasmContext, {
      visibleRange: new NumberRange(yRange[0], yRange[1]),
      isVisible: false,
    })
    sciChartSurface.xAxes.add(xAxis)
    sciChartSurface.yAxes.add(yAxis)

    const dataSeries = new XyDataSeries(wasmContext, {
      fifoCapacity: capacity,
      fifoSweeping: true,
      fifoSweepingGap: gapPoints,
    })

    const pointMarker = new EllipsePointMarker(wasmContext, {
      width: 6,
      height: 6,
      strokeThickness: 2,
      fill: '#00000000',
      stroke,
      lastPointOnly: true,
    })

    sciChartSurface.renderableSeries.add(
      new FastLineRenderableSeries(wasmContext, {
        strokeThickness: 3,
        stroke,
        dataSeries,
        pointMarker,
      })
    )

    const dataUpdateEventHandler = new EventHandler()
    let lastInfoAt = 0

    let timerId
    let currentX = 0
    let t = 0

    const step = Math.max(1, Math.round(16 / sampleMs))

    const update = () => {
      const xArr = []
      const yArr = []
      for (let i = 0; i < step; i++) {
        xArr.push(currentX + i)
        yArr.push(generator(t))
        t += 0.02
      }
      currentX += step
      dataSeries.appendRange(xArr, yArr)

      if (infoMapper) {
        const now = performance.now()
        if (now - lastInfoAt >= infoEveryMs) {
          lastInfoAt = now
          const lastY = yArr[yArr.length - 1]
          const info = infoMapper(lastY)
          dataUpdateEventHandler.raiseEvent(info)
        }
      }

      timerId = window.setTimeout(update, sampleMs)
    }

    const subscribeToDataUpdates = (handler) => {
      dataUpdateEventHandler.subscribe(handler)
      sciChartSurface.addDeletable({ delete: () => dataUpdateEventHandler.unsubscribeAll() })
    }

    const stop = () => {
      if (timerId) window.clearTimeout(timerId)
      timerId = undefined
    }

    const start = () => {
      stop()
      update()
    }

    sciChartSurface.addDeletable({ delete: stop })

    return { sciChartSurface, subscribeToDataUpdates, controls: { start, stop } }
  }
}

export function createEcgChart() {
  return createSweepingLineChart({
    yRange: [0.35, 0.78],
    stroke: '#D97706',
    sampleMs: 20,
    generator: generateEcgSample,
  })
}

export function createPressureChart() {
  return createSweepingLineChart({
    yRange: [0.35, 0.82],
    stroke: '#0B5FFF',
    sampleMs: 25,
    generator: generatePressureSample,
  })
}

export function createAbpChart() {
  return createSweepingLineChart({
    yRange: [0.25, 0.85],
    stroke: '#D97706',
    sampleMs: 20,
    generator: generateAbpSample,
    infoEveryMs: 220,
    infoMapper: (v) => {
      const n = Math.min(1, Math.max(0, (v - 0.25) / 0.6))
      const sys = Math.round(105 + n * 55)
      const dia = Math.round(60 + n * 30)
      const map = Math.round(dia + (sys - dia) / 3)
      return { sys, dia, map }
    },
  })
}

export function createIcpChart() {
  return createSweepingLineChart({
    yRange: [0.35, 0.75],
    stroke: '#0EA5A5',
    sampleMs: 25,
    generator: generateIcpSample,
    infoEveryMs: 250,
    infoMapper: (v) => {
      const n = Math.min(1, Math.max(0, (v - 0.35) / 0.4))
      const icp = Math.round(6 + n * 20)
      return { icp }
    },
  })
}

