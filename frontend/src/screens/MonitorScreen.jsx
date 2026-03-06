import { useRef, useState } from 'react'
import { SciChartReact } from 'scichart-react'
import { createAbpChart, createIcpChart } from '../monitor/createSweepingLineChart'

export function MonitorScreen({ t }) {
  const abpControlsRef = useRef(null)
  const icpControlsRef = useRef(null)

  const [abp, setAbp] = useState({ sys: 0, dia: 0, map: 0 })
  const [icp, setIcp] = useState({ icp: 0 })

  return (
    <div className="screen">
      <div className="monitor-rows" aria-label={t('monitorAria')}>
        <div className="signal-row">
          <section className="panel" aria-label={t('chartAbp')}>
            <div className="panel-header">
              <div className="panel-title">{t('chartAbp')}</div>
              <div className="panel-meta">{t('chartLive')}</div>
            </div>
            <div className="panel-body">
              <SciChartReact
                className="chart"
                initChart={createAbpChart()}
                onInit={(initResult) => {
                  initResult.subscribeToDataUpdates?.((info) => setAbp(info))
                  abpControlsRef.current = initResult.controls
                  initResult.controls.start()
                  return () => initResult.controls.stop()
                }}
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
              <div className="panel-meta">{t('chartLive')}</div>
            </div>
            <div className="panel-body">
              <SciChartReact
                className="chart"
                initChart={createIcpChart()}
                onInit={(initResult) => {
                  initResult.subscribeToDataUpdates?.((info) => setIcp(info))
                  icpControlsRef.current = initResult.controls
                  initResult.controls.start()
                  return () => initResult.controls.stop()
                }}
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

