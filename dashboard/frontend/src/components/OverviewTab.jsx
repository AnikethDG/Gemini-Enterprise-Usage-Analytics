import React, { useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import {
  Users,
  Activity,
  DollarSign,
  ThumbsUp,
  Calculator,
  Sparkles,
  AlertTriangle,
} from 'lucide-react'
import KpiCard from './KpiCard.jsx'
import EChartCard from './EChartCard.jsx'

function fmtNum(n) {
  return new Intl.NumberFormat('en-US').format(Math.round(Number(n || 0)))
}

function fmtUsd(n) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`
  return `$${Math.round(n)}`
}

export default function OverviewTab({ data, days, mode, isDark }) {
  const [seatsPurchased, setSeatsPurchased] = useState(5000)
  const [seatPriceMonthly, setSeatPriceMonthly] = useState(30)
  const [hourlyRate, setHourlyRate] = useState(75)
  const [minutesSaved, setMinutesSaved] = useState(3.0)

  const kpis = data?.kpis || {}
  const daily = data?.daily_trend || []
  const departments = data?.departments || []
  const cohorts = data?.cohorts || []

  const totalInteractions = Number(kpis.ge_interactions || 0) + Number(kpis.nlm_interactions || 0)
  const activeGe = Number(kpis.active_ge_users || 0)
  const prevGe = Number(kpis.prev_ge_users || 0)
  const userGrowthPct = prevGe > 0 ? ((activeGe - prevGe) / prevGe) * 100 : null

  const prevInteractions = Number(kpis.prev_ge_interactions || 0)
  const intGrowthPct =
    prevInteractions > 0
      ? ((Number(kpis.ge_interactions || 0) - prevInteractions) / prevInteractions) * 100
      : null

  const thumbsUp = Number(kpis.thumbs_up || 0)
  const thumbsDown = Number(kpis.thumbs_down || 0)
  const sentimentPct =
    thumbsUp + thumbsDown > 0 ? (thumbsUp / (thumbsUp + thumbsDown)) * 100 : 100

  const succeededAnswers = Number(kpis.succeeded_answers || 0)
  const totalAnswers = Number(kpis.total_answers || 0)
  const answerSuccessPct = totalAnswers > 0 ? (succeededAnswers / totalAnswers) * 100 : 100

  // CFO ROI & Seat Reclamation calculations
  const roiStats = useMemo(() => {
    // Demo dataset represents a 1:105 enterprise telemetry sample across 5,000 licensed seats (~2.1 successful turns/active user/workday)
    const scaleFactor = mode === 'demo' ? 105.0 : 1.0
    const totalDeptSeats = departments.reduce((acc, d) => acc + Number(d.seats_purchased || 0), 0)
    const totalDeptActive = departments.reduce((acc, d) => acc + Number(d.active_seats_est || 0), 0)
    const activeRatio =
      mode === 'demo' && totalDeptSeats > 0
        ? Math.min(1, totalDeptActive / totalDeptSeats)
        : Math.min(1, activeGe / Math.max(seatsPurchased, 1))

    const activeSeats = Math.round(seatsPurchased * activeRatio)
    const inactiveSeats = Math.max(0, seatsPurchased - activeSeats)
    const effectiveSuccessfulEvents = (succeededAnswers + Number(kpis.nlm_interactions || 0)) * scaleFactor
    const periodHoursSaved = (effectiveSuccessfulEvents * minutesSaved) / 60.0
    const annualizedHoursSaved = periodHoursSaved * (365.0 / Math.max(days, 1))
    const annualizedValueUsd = annualizedHoursSaved * hourlyRate
    const annualLicenseSpend = seatsPurchased * seatPriceMonthly * 12
    const reclaimableAnnualUsd = inactiveSeats * seatPriceMonthly * 12
    const netRoiMultiple = annualLicenseSpend > 0 ? annualizedValueUsd / annualLicenseSpend : 0

    return {
      activeSeats,
      inactiveSeats,
      activePct: activeRatio * 100,
      periodHoursSaved,
      annualizedHoursSaved,
      annualizedValueUsd,
      annualLicenseSpend,
      reclaimableAnnualUsd,
      netRoiMultiple,
    }
  }, [
    mode,
    departments,
    activeGe,
    seatsPurchased,
    seatPriceMonthly,
    hourlyRate,
    minutesSaved,
    succeededAnswers,
    kpis.nlm_interactions,
    days,
  ])

  const dailyOption = useMemo(() => {
    const labels = daily.map((r) => {
      try {
        return format(parseISO(r.date), 'MMM dd, yyyy')
      } catch {
        return r.date
      }
    })
    const shortLabels = daily.map((r) => {
      try {
        return format(parseISO(r.date), 'MMM dd')
      } catch {
        return r.date
      }
    })
    const splitLineColor = isDark ? '#27272a' : '#e4e4e7'
    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params) => {
          if (!params?.length) return ''
          const idx = params[0].dataIndex
          const lines = [`<strong>${labels[idx] || params[0].axisValue}</strong>`]
          params.forEach((p) => {
            lines.push(`${p.marker} ${p.seriesName}: <b>${fmtNum(p.value)}</b>`)
          })
          return lines.join('<br/>')
        },
      },
      legend: {
        top: 0,
        left: 0,
        textStyle: { color: isDark ? '#a1a1aa' : '#52525b', fontSize: 12 },
      },
      grid: { left: 56, right: 64, top: 58, bottom: 36 },
      xAxis: {
        type: 'category',
        data: shortLabels,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          name: 'Interactions',
          nameTextStyle: { color: isDark ? '#71717a' : '#71717a', fontSize: 11 },
          splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
          axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
        },
        {
          type: 'value',
          name: 'Active Users',
          nameTextStyle: { color: isDark ? '#71717a' : '#71717a', fontSize: 11 },
          splitLine: { show: false },
          axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
        },
      ],
      series: [
        {
          name: 'Gemini Enterprise Calls',
          type: 'bar',
          stack: 'calls',
          barMaxWidth: 20,
          itemStyle: { color: '#3b82f6', borderRadius: [0, 0, 0, 0] },
          data: daily.map((r) => Number(r.ge_interactions || 0)),
        },
        {
          name: 'NotebookLM Calls',
          type: 'bar',
          stack: 'calls',
          barMaxWidth: 20,
          itemStyle: { color: '#8b5cf6', borderRadius: [3, 3, 0, 0] },
          data: daily.map((r) => Number(r.nlm_interactions || 0)),
        },
        {
          name: 'GE Daily Active Users',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2.5, color: '#10b981' },
          itemStyle: { color: '#10b981' },
          data: daily.map((r) => Number(r.ge_dau || 0)),
        },
        {
          name: 'NotebookLM DAU',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 5,
          lineStyle: { width: 2, type: 'dashed', color: '#f59e0b' },
          itemStyle: { color: '#f59e0b' },
          data: daily.map((r) => Number(r.nlm_dau || 0)),
        },
      ],
    }
  }, [daily, isDark])

  const deptOption = useMemo(() => {
    const splitLineColor = isDark ? '#27272a' : '#e4e4e7'
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: {
        top: 0,
        left: 0,
        textStyle: { color: isDark ? '#a1a1aa' : '#52525b', fontSize: 12 },
      },
      grid: { left: 58, right: 64, top: 58, bottom: 40 },
      xAxis: {
        type: 'category',
        data: departments.map((d) => d.department),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          name: 'Seats',
          splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
          axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
        },
        {
          type: 'value',
          name: 'Adoption %',
          max: 100,
          splitLine: { show: false },
          axisLabel: {
            color: isDark ? '#a1a1aa' : '#71717a',
            fontSize: 11,
            formatter: '{value}%',
          },
        },
      ],
      series: [
        {
          name: 'Allocated Seats',
          type: 'bar',
          barMaxWidth: 28,
          itemStyle: { color: isDark ? '#3f3f46' : '#cbd5e1', borderRadius: [4, 4, 0, 0] },
          data: departments.map((d) => Number(d.seats_purchased || 0)),
        },
        {
          name: 'Active Seats',
          type: 'bar',
          barMaxWidth: 28,
          itemStyle: { color: '#3b82f6', borderRadius: [4, 4, 0, 0] },
          data: departments.map((d) => Number(d.active_seats_est || 0)),
        },
        {
          name: 'Adoption Rate %',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 8,
          lineStyle: { width: 2.5, color: '#10b981' },
          itemStyle: { color: '#10b981' },
          data: departments.map((d) => {
            const p = Number(d.seats_purchased || 0)
            const a = Number(d.active_seats_est || 0)
            return p > 0 ? Number(((a / p) * 100).toFixed(1)) : 0
          }),
        },
      ],
    }
  }, [departments, isDark])

  const totalCohortUsers = cohorts.reduce((acc, c) => acc + Number(c.users || 0), 0)

  return (
    <div className="space-y-6">
      {/* Row 1: Executive KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          title="Active Users (Period)"
          value={mode === 'demo' ? fmtNum(roiStats.activeSeats) : fmtNum(activeGe)}
          trendPct={userGrowthPct}
          icon={Users}
          accent="blue"
          subtitle={
            mode === 'demo'
              ? `${roiStats.activePct.toFixed(1)}% of ${fmtNum(seatsPurchased)} licensed seats · ${fmtNum(kpis.active_nlm_users)} NotebookLM users`
              : `${fmtNum(kpis.active_nlm_users)} NotebookLM users · ${fmtNum(kpis.total_sessions)} sessions`
          }
        />
        <KpiCard
          title="Total AI Interactions"
          value={fmtNum(totalInteractions)}
          trendPct={intGrowthPct}
          icon={Activity}
          accent="violet"
          subtitle={`GE: ${fmtNum(kpis.ge_interactions)} · NotebookLM: ${fmtNum(kpis.nlm_interactions)} · Grounded: ${
            Number(kpis.query_calls || 0) > 0
              ? ((Number(kpis.grounded_calls || 0) / Number(kpis.query_calls || 1)) * 100).toFixed(1)
              : '0.0'
          }%`}
        />
        <KpiCard
          title="Annualized Value Realized"
          value={fmtUsd(roiStats.annualizedValueUsd)}
          icon={DollarSign}
          accent="emerald"
          subtitle={`${roiStats.netRoiMultiple.toFixed(1)}x ROI vs ${fmtUsd(roiStats.annualLicenseSpend)}/yr license spend · ${fmtNum(roiStats.annualizedHoursSaved)} hrs/yr`}
        />
        <KpiCard
          title="Answer Quality & Sentiment"
          value={`${sentimentPct.toFixed(1)}%`}
          icon={ThumbsUp}
          accent={sentimentPct >= 80 ? 'emerald' : 'amber'}
          subtitle={`Answer success: ${answerSuccessPct.toFixed(1)}% · Feedback: ${fmtNum(thumbsUp)} likes / ${fmtNum(thumbsDown)} dislikes`}
        />
      </div>

      {/* Row 2: Interactive CFO ROI & License Reclamation Calculator */}
      <div className="bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/40 text-emerald-600 dark:text-emerald-400">
              <Calculator className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                CFO ROI &amp; License Reclamation Simulator
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Calibrate enterprise seat assumptions against live BigQuery usage audit telemetry (Google benchmark: 3.0 min saved per successful interaction).
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/50">
            <Sparkles className="w-3.5 h-3.5" />
            Derived from Raw Audit Logs + HR Seat Join
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          <div>
            <label className="flex justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              <span>Purchased Seats</span>
              <span className="font-mono text-zinc-900 dark:text-zinc-100">{fmtNum(seatsPurchased)}</span>
            </label>
            <input
              type="range"
              min="500"
              max="50000"
              step="500"
              value={seatsPurchased}
              onChange={(e) => setSeatsPurchased(Number(e.target.value))}
              className="w-full accent-blue-500 cursor-pointer"
            />
          </div>
          <div>
            <label className="flex justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              <span>License Cost / Seat / Mo</span>
              <span className="font-mono text-zinc-900 dark:text-zinc-100">${seatPriceMonthly}</span>
            </label>
            <input
              type="range"
              min="15"
              max="60"
              step="5"
              value={seatPriceMonthly}
              onChange={(e) => setSeatPriceMonthly(Number(e.target.value))}
              className="w-full accent-blue-500 cursor-pointer"
            />
          </div>
          <div>
            <label className="flex justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              <span>Avg Employee Hourly Rate</span>
              <span className="font-mono text-zinc-900 dark:text-zinc-100">${hourlyRate}/hr</span>
            </label>
            <input
              type="range"
              min="35"
              max="200"
              step="5"
              value={hourlyRate}
              onChange={(e) => setHourlyRate(Number(e.target.value))}
              className="w-full accent-blue-500 cursor-pointer"
            />
          </div>
          <div>
            <label className="flex justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              <span>Minutes Saved / Answer</span>
              <span className="font-mono text-zinc-900 dark:text-zinc-100">{minutesSaved.toFixed(1)}m</span>
            </label>
            <input
              type="range"
              min="1"
              max="10"
              step="0.5"
              value={minutesSaved}
              onChange={(e) => setMinutesSaved(Number(e.target.value))}
              className="w-full accent-blue-500 cursor-pointer"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-lg p-4 bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Net Productivity ROI Multiple</div>
            <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
              {roiStats.netRoiMultiple.toFixed(2)}x
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {fmtUsd(roiStats.annualizedValueUsd)} value vs {fmtUsd(roiStats.annualLicenseSpend)} annual license cost
            </div>
          </div>
          <div className="rounded-lg p-4 bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Underutilized / Reclaimable Seats</div>
            <div className="text-2xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-1 flex items-center gap-2">
              {fmtNum(roiStats.inactiveSeats)}
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Up to <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-200">{fmtUsd(roiStats.reclaimableAnnualUsd)}/yr</span> license reallocation opportunity
            </div>
          </div>
          <div className="rounded-lg p-4 bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">OTel + Co-Scientist Tokens Tracked</div>
            <div className="text-2xl font-bold font-mono text-blue-600 dark:text-blue-400 mt-1">
              {fmtNum(
                Number(kpis.otel_input_tokens || 0) +
                  Number(kpis.otel_output_tokens || 0) +
                  Number(kpis.coscientist_tokens || 0)
              )}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Prompt cache reads: <span className="font-mono">{fmtNum(kpis.otel_cache_tokens)}</span> tokens
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Full-Width Chart (Strict 1 Chart Per Row) */}
      <EChartCard
        title="Cross-Product Daily Adoption & Interaction Velocity"
        subtitle="Daily Active Users (DAU) and total API interactions across Gemini Enterprise and Gemini Notebook for business"
        option={dailyOption}
        height={360}
        isDark={isDark}
      />

      {/* Row 4: Full-Width Chart (Strict 1 Chart Per Row) */}
      <EChartCard
        title={
          mode === 'demo'
            ? 'Business Unit Adoption & License Utilization (HR Directory Join)'
            : 'Active Usage Distribution by Engine ID'
        }
        subtitle={
          mode === 'demo'
            ? 'Pinpoints high-adoption champion teams vs. stalled departments needing Technical Onboarding Center enablement'
            : 'Real-time activity breakdown across provisioned Discovery Engine apps'
        }
        option={deptOption}
        height={340}
        isDark={isDark}
      />

      {/* Row 5: Engagement Cohorts */}
      <div className="bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm p-5">
        <h3 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          User Engagement Intensity Cohorts
        </h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 mb-4">
          Distribution of active users by interaction depth over the selected {days}-day window.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {cohorts.map((c, idx) => {
            const pct = totalCohortUsers > 0 ? (Number(c.users || 0) / totalCohortUsers) * 100 : 0
            const barColor =
              idx === 0 ? 'bg-emerald-500' : idx === 1 ? 'bg-blue-500' : 'bg-amber-400'
            return (
              <div
                key={c.cohort}
                className="p-4 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800"
              >
                <div className="flex justify-between items-baseline">
                  <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {c.cohort}
                  </span>
                  <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                    {pct.toFixed(1)}%
                  </span>
                </div>
                <div className="mt-2 h-2 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                  <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
                <div className="mt-2 flex justify-between text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                  <span>{fmtNum(c.users)} users</span>
                  <span>{fmtNum(c.interactions)} calls</span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
