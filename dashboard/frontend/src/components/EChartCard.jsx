import React, { useEffect, useRef, useState } from 'react'
import * as echarts from 'echarts'

// Chart text is measured once and the widths are reused. Measuring before the web font
// arrives leaves labels too wide for the space reserved, so the first draw waits for it.
let fontsDone = typeof document === 'undefined' || !document.fonts?.load
const fontsReady = fontsDone ? Promise.resolve() : new Promise((resolve) => {
  const finish = () => { fontsDone = true; resolve() }
  const limit = setTimeout(finish, 1500)
  const check = () => document.fonts.load('12px "DM Sans"').then((faces) => {
    if (fontsDone) return
    if (faces.length) { clearTimeout(limit); finish() } else setTimeout(check, 50)
  }, finish)
  check()
})

// A titled group of two panels that share one height.
export function Band({ id, title, question, children }) {
  return (
    <section className="band" aria-labelledby={id}>
      <h2 id={id} className="band-title">{title}<span>{question}</span></h2>
      <div className="pair-grid">{children}</div>
    </section>
  )
}

export const CHART_COLORS = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#0d9488',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
  '#f97316',
  '#6366f1',
]

export default function EChartCard({ title, subtitle, option, height = 340, isDark, rightSlot, emptyMessage, footnote }) {
  const containerRef = useRef(null)
  const chartRef = useRef(null)
  const [ready, setReady] = useState(fontsDone)

  useEffect(() => {
    if (ready) return
    let live = true
    fontsReady.then(() => { if (live) setReady(true) })
    return () => { live = false }
  }, [ready])

  useEffect(() => {
    if (!containerRef.current || !ready) return
    const chart = echarts.init(containerRef.current, undefined, { renderer: 'canvas' })
    chartRef.current = chart

    const ro = new ResizeObserver(() => {
      chart.resize()
    })
    ro.observe(containerRef.current)

    return () => {
      ro.disconnect()
      chart.dispose()
      chartRef.current = null
    }
  }, [emptyMessage, ready])

  useEffect(() => {
    if (!chartRef.current || !option) return
    const merged = {
      color: CHART_COLORS,
      backgroundColor: 'transparent',
      textStyle: {
        fontFamily: '"DM Sans", system-ui, sans-serif',
        color: isDark ? '#a1a1aa' : '#52525b',
      },
      ...option,
      animationDuration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260,
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: isDark ? 'rgba(24, 24, 27, 0.96)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: isDark ? '#27272a' : '#e4e4e7',
        borderWidth: 1,
        textStyle: {
          color: isDark ? '#fafafa' : '#09090b',
          fontSize: 12,
        },
        ...(option.tooltip || {}),
      },
    }
    chartRef.current.setOption(merged, { notMerge: true })
  }, [option, isDark, emptyMessage, ready])

  return (
    <section className="paper chart-paper">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="panel-heading">
            {title}
          </h3>
          {subtitle && <p className="panel-note">{subtitle}</p>}
        </div>
        {rightSlot && <div className="chart-tools">{rightSlot}</div>}
      </div>
      {emptyMessage ? <p className="empty-chart">{emptyMessage}</p> : (
        <div ref={containerRef} role="img" aria-label={typeof title === 'string' ? title : 'Usage chart'} style={{ height: `${height}px`, width: '100%' }} />
      )}
      {footnote && <div className="figure-note">{footnote}</div>}
    </section>
  )
}
