import {
  CategoryAxis,
  EllipsePointMarker,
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

export function createDualTraceChart({
  yRange = [0, 1],
  strokeRaw = '#D97706',
  strokeProcessed = '#0B5FFF',
  capacity = DEFAULT_FIFO_CAPACITY,
  gapPoints = DEFAULT_GAP_POINTS,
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

    const rawSeries = new XyDataSeries(wasmContext, {
      fifoCapacity: capacity,
      fifoSweeping: true,
      fifoSweepingGap: gapPoints,
    })
    const processedSeries = new XyDataSeries(wasmContext, {
      fifoCapacity: capacity,
      fifoSweeping: true,
      fifoSweepingGap: gapPoints,
    })

    const pointMarker = (stroke) =>
      new EllipsePointMarker(wasmContext, {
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
        stroke: strokeRaw,
        dataSeries: rawSeries,
        pointMarker: pointMarker(strokeRaw),
      })
    )

    sciChartSurface.renderableSeries.add(
      new FastLineRenderableSeries(wasmContext, {
        strokeThickness: 2,
        stroke: strokeProcessed,
        opacity: 0.9,
        dataSeries: processedSeries,
        // no point marker on processed to reduce noise
      })
    )

    let x = 0

    const appendSample = ({ raw, processed }) => {
      const xx = x
      x += 1
      rawSeries.append(xx, raw)
      if (typeof processed === 'number' && Number.isFinite(processed)) {
        processedSeries.append(xx, processed)
      } else {
        // keep sweeping alignment even when processed isn't available
        processedSeries.append(xx, raw)
      }
    }

    const reset = () => {
      x = 0
      rawSeries.clear()
      processedSeries.clear()
    }

    sciChartSurface.addDeletable({ delete: reset })

    return {
      sciChartSurface,
      controls: { appendSample, reset },
    }
  }
}

export function createAbpDualTraceChart() {
  return createDualTraceChart({
    yRange: [0, 250],
    strokeRaw: '#D97706',
    strokeProcessed: '#9A3412',
  })
}

export function createIcpDualTraceChart() {
  return createDualTraceChart({
    yRange: [0, 50],
    strokeRaw: '#0EA5A5',
    strokeProcessed: '#0B5FFF',
  })
}

