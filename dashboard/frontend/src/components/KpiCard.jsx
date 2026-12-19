import React from 'react'

export default function KpiCard({ title, value, subtitle, trendPct }) {
  return (
    <div className="paper brief-stat">
      <div className="stat-title">{title}</div>
      <div className="stat-value">
        {value}
        {Number.isFinite(trendPct) && (
          <small>{trendPct > 0 ? '+' : ''}{trendPct.toFixed(1)}% vs prior period</small>
        )}
      </div>
      {subtitle && <div className="panel-note">{subtitle}</div>}
    </div>
  )
}
