import React, { useMemo } from 'react'
import { format, parseISO } from 'date-fns'
import { BookOpen, Share2, Upload, Quote } from 'lucide-react'
import EChartCard from './EChartCard.jsx'
import KpiCard from './KpiCard.jsx'

function fmtNum(n) {
  return new Intl.NumberFormat('en-US').format(Math.round(Number(n || 0)))
}

export function QualityTab({ data, isDark }) {
  const sentimentDaily = data?.sentiment_daily || []
  const dislikeReasons = data?.dislike_reasons || []
  const skipped = data?.skipped_breakdown || []
  const gaps = data?.knowledge_gaps || []
  const splitLineColor = isDark ? '#27272a' : '#e4e4e7'

  const sentimentOption = useMemo(() => {
    const labels = sentimentDaily.map((r) => {
      try {
        return format(parseISO(r.date), 'MMM dd')
      } catch {
        return r.date
      }
    })
    return {
      tooltip: { trigger: 'axis' },
      legend: { top: 0, left: 0, textStyle: { color: isDark ? '#a1a1aa' : '#52525b', fontSize: 12 } },
      grid: { left: 52, right: 64, top: 58, bottom: 32 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          name: 'Feedback',
          splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
          axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
        },
        {
          type: 'value',
          name: 'Skipped Answers',
          splitLine: { show: false },
          axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
        },
      ],
      series: [
        {
          name: 'Thumbs Up (Likes)',
          type: 'bar',
          stack: 'fb',
          barMaxWidth: 18,
          itemStyle: { color: '#10b981' },
          data: sentimentDaily.map((r) => Number(r.likes || 0)),
        },
        {
          name: 'Thumbs Down (Dislikes)',
          type: 'bar',
          stack: 'fb',
          barMaxWidth: 18,
          itemStyle: { color: '#ef4444', borderRadius: [3, 3, 0, 0] },
          data: sentimentDaily.map((r) => Number(r.dislikes || 0)),
        },
        {
          name: 'Skipped Answers',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          lineStyle: { width: 2.5, color: '#f59e0b' },
          itemStyle: { color: '#f59e0b' },
          data: sentimentDaily.map((r) => Number(r.skipped || 0)),
        },
      ],
    }
  }, [sentimentDaily, isDark, splitLineColor])

  const diagnosticsOption = useMemo(() => {
    const combined = [
      ...dislikeReasons.map((r) => ({ label: `Dislike: ${r.reason}`, value: Number(r.count || 0), kind: 'dislike' })),
      ...skipped.map((r) => ({ label: `Skipped: ${r.reason}`, value: Number(r.count || 0), kind: 'skipped' })),
    ].sort((a, b) => a.value - b.value)

    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: 272, right: 32, top: 16, bottom: 28 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
        axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
      },
      yAxis: {
        type: 'category',
        data: combined.map((c) => c.label),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: isDark ? '#e4e4e7' : '#27272a', fontSize: 11, fontFamily: 'JetBrains Mono' },
      },
      series: [
        {
          name: 'Occurrences',
          type: 'bar',
          barMaxWidth: 20,
          data: combined.map((c) => ({
            value: c.value,
            itemStyle: {
              color: c.kind === 'dislike' ? '#ef4444' : '#f59e0b',
              borderRadius: [0, 4, 4, 0],
            },
          })),
        },
      ],
    }
  }, [dislikeReasons, skipped, isDark, splitLineColor])

  return (
    <div className="space-y-6">
      <EChartCard
        title="Daily User Feedback Sentiment & Answer Skip Trend"
        subtitle="Captured directly from WriteUserEvent (`add-feedback`) and AssistantService `answer.state` telemetry"
        option={sentimentOption}
        height={340}
        isDark={isDark}
      />

      <EChartCard
        title="Root-Cause Diagnostics: Dislike Reasons & Skipped-Answer Triggers"
        subtitle="Red = User-submitted negative feedback categories · Amber = System `answer.skipped_reasons` (missing grounding or policy blocks)"
        option={diagnosticsOption}
        height={340}
        isDark={isDark}
      />

      <div className="bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm overflow-hidden">
        <div className="p-5 border-b border-zinc-200 dark:border-zinc-800">
          <h3 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Enterprise Knowledge Gap Radar (Top Unanswered &amp; High-Friction Queries)
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Actionable backlog for Data Store owners: recurring prompts that returned skipped answers or negative feedback.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="sticky top-0 bg-zinc-100 dark:bg-zinc-900 text-xs uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="px-5 py-3">Query / Topic</th>
                <th className="px-4 py-3 text-right">Occurrences</th>
                <th className="px-4 py-3 text-right">Skipped</th>
                <th className="px-4 py-3 text-right">Dislikes</th>
                <th className="px-4 py-3 text-right">Last Seen</th>
              </tr>
            </thead>
            <tbody>
              {gaps.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-zinc-500 dark:text-zinc-400">
                    No unanswered or negative-feedback queries detected in this window.
                  </td>
                </tr>
              ) : (
                gaps.map((g, idx) => (
                  <tr
                    key={`${idx}-${g.query}`}
                    className="border-b border-zinc-100 dark:border-zinc-800/80 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors"
                  >
                    <td className="px-5 py-3 text-zinc-900 dark:text-zinc-100 max-w-xl truncate">
                      {g.query}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium">{fmtNum(g.occurrences)}</td>
                    <td className="px-4 py-3 text-right font-mono text-amber-600 dark:text-amber-400">
                      {fmtNum(g.skipped_count)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-rose-600 dark:text-rose-400">
                      {fmtNum(g.negative_feedback)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-zinc-500 dark:text-zinc-400">
                      {g.last_seen ? format(parseISO(g.last_seen), 'MMM dd, yyyy') : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export function NotebookLMTab({ data, isDark }) {
  const s = data?.summary || {}
  const daily = data?.daily || []
  const notebooks = data?.top_notebooks || []
  const splitLineColor = isDark ? '#27272a' : '#e4e4e7'

  const shareRate =
    Number(s.notebooks_created || 0) > 0
      ? (Number(s.notebooks_shared || 0) / Number(s.notebooks_created || 1)) * 100
      : 0

  const nlmDailyOption = useMemo(() => {
    const labels = daily.map((r) => {
      try {
        return format(parseISO(r.date), 'MMM dd')
      } catch {
        return r.date
      }
    })
    return {
      tooltip: { trigger: 'axis' },
      legend: { top: 0, left: 0, textStyle: { color: isDark ? '#a1a1aa' : '#52525b', fontSize: 12 } },
      grid: { left: 52, right: 64, top: 58, bottom: 32 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          name: 'Events',
          splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
          axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
        },
        {
          type: 'value',
          name: 'DAU',
          splitLine: { show: false },
          axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
        },
      ],
      series: [
        {
          name: 'Synthesis Queries',
          type: 'bar',
          stack: 'nlm',
          barMaxWidth: 20,
          itemStyle: { color: '#8b5cf6' },
          data: daily.map((r) => Number(r.queries || 0)),
        },
        {
          name: 'Source Uploads',
          type: 'bar',
          stack: 'nlm',
          barMaxWidth: 20,
          itemStyle: { color: '#06b6d4' },
          data: daily.map((r) => Number(r.source_uploads || 0)),
        },
        {
          name: 'Create / Share Actions',
          type: 'bar',
          stack: 'nlm',
          barMaxWidth: 20,
          itemStyle: { color: '#10b981', borderRadius: [3, 3, 0, 0] },
          data: daily.map((r) => Number(r.collab_actions || 0)),
        },
        {
          name: 'NotebookLM DAU',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          lineStyle: { width: 2.5, color: '#f59e0b' },
          itemStyle: { color: '#f59e0b' },
          data: daily.map((r) => Number(r.dau || 0)),
        },
      ],
    }
  }, [daily, isDark, splitLineColor])

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          title="NotebookLM Active Users"
          value={fmtNum(s.active_users)}
          icon={BookOpen}
          accent="violet"
          subtitle={`${fmtNum(s.total_events)} total logged events via notebooklm_enterprise_user_activity`}
        />
        <KpiCard
          title="Notebooks Created & Shared"
          value={fmtNum(s.notebooks_created)}
          icon={Share2}
          accent="emerald"
          subtitle={`${fmtNum(s.notebooks_shared)} shares (${shareRate.toFixed(1)}% collaboration ratio)`}
        />
        <KpiCard
          title="Enterprise Sources Ingested"
          value={fmtNum(s.sources_uploaded)}
          icon={Upload}
          accent="blue"
          subtitle="Tracks UploadSourceFile & BatchCreateSources activity"
        />
        <KpiCard
          title="Avg Grounding Citations"
          value={Number(s.avg_citations || 0).toFixed(1)}
          icon={Quote}
          accent="amber"
          subtitle={`${fmtNum(s.synthesis_queries)} synthesis queries · ${fmtNum(s.empty_answers)} empty answers`}
        />
      </div>

      <EChartCard
        title="Gemini Notebook for business (NotebookLM Enterprise) Daily Velocity"
        subtitle="Monitors synthesis queries, document source ingestion, notebook creation/sharing, and daily active researchers"
        option={nlmDailyOption}
        height={350}
        isDark={isDark}
      />

      <div className="bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm overflow-hidden">
        <div className="p-5 border-b border-zinc-200 dark:border-zinc-800">
          <h3 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Most Active Enterprise Knowledge Notebooks
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Reveals cross-team knowledge hubs that are invisible in standard project-level console counters.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="sticky top-0 bg-zinc-100 dark:bg-zinc-900 text-xs uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="px-5 py-3">Notebook Title</th>
                <th className="px-4 py-3">Notebook ID</th>
                <th className="px-4 py-3 text-right">Events</th>
                <th className="px-4 py-3 text-right">Unique Users</th>
                <th className="px-4 py-3 text-right">Shares</th>
                <th className="px-4 py-3 text-right">Avg Citations</th>
              </tr>
            </thead>
            <tbody>
              {notebooks.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-zinc-500 dark:text-zinc-400">
                    No NotebookLM Enterprise activity recorded in this window.
                  </td>
                </tr>
              ) : (
                notebooks.map((nb) => (
                  <tr
                    key={nb.notebook_id}
                    className="border-b border-zinc-100 dark:border-zinc-800/80 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors"
                  >
                    <td className="px-5 py-3.5 font-medium text-zinc-900 dark:text-zinc-100">
                      {nb.notebook_title}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-zinc-500 dark:text-zinc-400">
                      {nb.notebook_id}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-medium">{fmtNum(nb.total_events)}</td>
                    <td className="px-4 py-3.5 text-right font-mono">{fmtNum(nb.unique_users)}</td>
                    <td className="px-4 py-3.5 text-right font-mono text-emerald-600 dark:text-emerald-400">
                      {fmtNum(nb.share_events)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono">{Number(nb.avg_citations || 0).toFixed(1)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
