import React from 'react'
import { TrendingUp, TrendingDown, Minus } from 'lucide-react'

export default function KpiCard({ title, value, subtitle, icon: Icon, trendPct, accent = 'blue' }) {
  const accentMap = {
    blue: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 border-blue-200/70 dark:border-blue-800/40',
    emerald: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/70 dark:border-emerald-800/40',
    amber: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 border-amber-200/70 dark:border-amber-800/40',
    rose: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border-rose-200/70 dark:border-rose-800/40',
    violet: 'text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-950/50 border-violet-200/70 dark:border-violet-800/40',
  }

  const hasTrend = typeof trendPct === 'number' && !Number.isNaN(trendPct)
  const isPositive = trendPct > 0
  const isNegative = trendPct < 0

  return (
    <div className="bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm p-5 hover:border-zinc-300 dark:hover:border-zinc-700 transition-all duration-200">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          {title}
        </span>
        {Icon && (
          <div className={`p-2 rounded-lg border ${accentMap[accent] || accentMap.blue}`}>
            <Icon className="w-4 h-4" />
          </div>
        )}
      </div>

      <div className="mt-3 flex items-baseline gap-2.5 flex-wrap">
        <span className="text-3xl font-bold tracking-tight font-mono text-zinc-950 dark:text-zinc-50">
          {value}
        </span>
        {hasTrend && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
              isPositive
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                : isNegative
                ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
                : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
            }`}
          >
            {isPositive ? (
              <TrendingUp className="w-3 h-3" />
            ) : isNegative ? (
              <TrendingDown className="w-3 h-3" />
            ) : (
              <Minus className="w-3 h-3" />
            )}
            {isPositive ? '+' : ''}
            {trendPct.toFixed(1)}%
          </span>
        )}
      </div>

      {subtitle && (
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">{subtitle}</p>
      )}
    </div>
  )
}
