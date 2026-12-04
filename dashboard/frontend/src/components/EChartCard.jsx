import React, { useEffect, useRef } from 'react'
import * as echarts from 'echarts'

export const CHART_COLORS = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
  '#f97316',
  '#6366f1',
]

export default function EChartCard({ title, subtitle, option, height = 340, isDark, rightSlot }) {
  const containerRef = useRef(null)
  const chartRef = useRef(null)

  useEffect(() => {
    if (!containerRef.current) return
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
  }, [])

  useEffect(() => {
    if (!chartRef.current || !option) return
    const merged = {
      color: CHART_COLORS,
      backgroundColor: 'transparent',
      textStyle: {
        fontFamily: '"DM Sans", system-ui, sans-serif',
        color: isDark ? '#a1a1aa' : '#52525b',
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: isDark ? 'rgba(24, 24, 27, 0.96)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: isDark ? '#27272a' : '#e4e4e7',
        borderWidth: 1,
        textStyle: {
          color: isDark ? '#fafafa' : '#09090b',
          fontSize: 12,
        },
        ...(option.tooltip || {}),
      },
      ...option,
    }
    chartRef.current.setOption(merged, { notMerge: true })
  }, [option, isDark])

  return (
    <div className="bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm p-5 transition-colors duration-200">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{subtitle}</p>
          )}
        </div>
        {rightSlot && <div className="shrink-0">{rightSlot}</div>}
      </div>
      <div ref={containerRef} style={{ height: `${height}px`, width: '100%' }} />
    </div>
  )
}
