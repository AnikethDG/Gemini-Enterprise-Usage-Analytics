import React, { useMemo } from 'react'
import { format, parseISO } from 'date-fns'
import EChartCard, { Band } from './EChartCard.jsx'

const EMPTY = []
const number = new Intl.NumberFormat('en-US')
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

function count(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function fmt(value, formatter = number) {
  const n = count(value)
  return n === null ? '—' : formatter.format(n)
}

// Do not treat a missing measurement as zero activity.
function total(rows, key) {
  if (!rows.length || rows.some((row) => count(row[key]) === null)) return null
  return rows.reduce((sum, row) => sum + Number(row[key]), 0)
}

function agentType(kind) {
  if (!kind) return '—'
  return String(kind).split('_').map((part, index) => {
    if (['ADK', 'A2A', 'API'].includes(part)) return part
    return index === 0 ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part.toLowerCase()
  }).join(' ')
}

function barOptions(labels, series, palette) {
  return {
    tooltip: { renderMode: 'richText', trigger: 'axis', axisPointer: { type: 'shadow' } },
    legend: {
      type: 'plain', top: 0, left: 0, itemWidth: 12, itemHeight: 8, textStyle: { color: palette.text },
      pageTextStyle: { color: palette.text }, pageIconColor: palette.text,
    },
    grid: { left: 8, right: 18, top: 42, bottom: 6, containLabel: true },
    xAxis: {
      type: 'value', minInterval: 1, splitNumber: 5,
      splitLine: { lineStyle: { color: palette.grid } },
      axisLabel: { color: palette.text, formatter: (v) => fmt(v, compact), hideOverlap: true },
    },
    yAxis: {
      type: 'category', inverse: true, data: labels, axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { color: palette.text, interval: 0, width: 165, overflow: 'truncate', fontSize: 12 },
    },
    series: series.map((s) => ({ type: 'bar', barMaxWidth: 19, stack: 'calls', ...s })),
    media: [{ query: { maxWidth: 480 }, option: {
      legend: { right: 0, itemGap: 8, textStyle: { fontSize: 11 } }, grid: { top: 54, left: 6 },
      yAxis: { axisLabel: { width: 110, fontSize: 11 } },
    } }],
  }
}

// The daily endpoint omits dates with no measurements. Break lines at those
// dates instead of drawing an apparent trend across the missing interval.
function tokenTimeline(rows) {
  const daily = new Map()
  for (const row of rows) {
    if (typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue
    const day = parseISO(row.date)
    if (Number.isFinite(day.getTime())) daily.set(row.date, row)
  }
  const dates = Array.from(daily.keys()).sort()
  if (!dates.length) return []
  const cursor = parseISO(dates[0])
  const end = parseISO(dates[dates.length - 1])
  const timeline = []
  // A rolling 90-day window can include parts of 91 UTC dates.
  while (cursor <= end && timeline.length <= 90) {
    const key = format(cursor, 'yyyy-MM-dd')
    timeline.push({ label: format(cursor, 'MMM d'), row: daily.get(key) })
    cursor.setDate(cursor.getDate() + 1)
  }
  return timeline
}

function AgentTable({ agents }) {
  const first = agents[0]
  const leading = count(first?.invocations)
  const singleLeader = leading > 0 && (agents.length === 1 || leading > count(agents[1]?.invocations))
  return (
    <section className="paper overflow-hidden">
      <div className="p-5">
        <h3 className="panel-heading">Agent activity and answer status</h3>
        <p className="panel-note">
          {singleLeader && first.agent_name && count(first.unique_users) > 0
            ? `${first.agent_name}: ${fmt(leading)} ${leading === 1 ? 'event' : 'events'} and ${fmt(first.unique_users)} identified ${Number(first.unique_users) === 1 ? 'account' : 'accounts'}. `
            : ''}
          Events include assistant activity and user events linked to an agent.
          {agents.length === 25 && ' Showing the 25 most active entries.'}
        </p>
      </div>
      <div className="overflow-auto max-h-[440px]">
        <table className="w-full text-sm text-left tabular-nums" aria-label="Agent activity and answer status">
          <thead className="sticky top-0 z-10 bg-zinc-100 dark:bg-zinc-900 text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
            <tr>
              <th scope="col" className="px-5 py-3">Agent</th>
              <th scope="col" className="px-3 py-3">Type</th>
              {['Events', 'Accounts', 'Answer outcomes', 'Succeeded', 'Avg. references', 'Likes / dislikes'].map((label) => (
                <th key={label} scope="col" className="px-4 py-3 text-right">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!agents.length ? (
              <tr><td colSpan={8} className="px-5 py-8 text-center text-zinc-500 dark:text-zinc-400">No agent activity recorded for this period.</td></tr>
            ) : agents.map((agent, index) => {
              const outcomes = count(agent.total_answers)
              const rate = count(agent.success_rate_pct)
              const references = count(agent.avg_citations)
              return (
                <tr key={`${agent.agent_id}-${index}`} className="border-b border-zinc-100 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 transition-colors">
                  <td className="px-5 py-3 min-w-[175px] max-w-xs break-words">
                    <div className="font-medium">{agent.agent_name || 'Not reported'}</div>
                    {agent.agent_id && agent.agent_id !== agent.agent_name && (
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 break-all mt-0.5">{agent.agent_id}</div>
                    )}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap" title={agent.agent_kind}>{agentType(agent.agent_kind)}</td>
                  <td className="px-4 py-3 text-right font-semibold">{fmt(agent.invocations)}</td>
                  <td className="px-4 py-3 text-right">{fmt(agent.unique_users)}</td>
                  <td className="px-4 py-3 text-right">{fmt(outcomes)}</td>
                  <td className="px-4 py-3 text-right">{outcomes && rate !== null && rate <= 100 ? `${rate.toFixed(1)}%` : '—'}</td>
                  <td className="px-4 py-3 text-right">{references !== null ? references.toFixed(1) : '—'}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">{fmt(agent.likes)} / {fmt(agent.dislikes)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!!agents.length && (
        <p className="panel-note px-5 py-4">
          The success rate shows the share of outcomes marked “succeeded” out of all succeeded, skipped and failed answers. It does not measure accuracy. References are averaged per event.
        </p>
      )}
    </section>
  )
}

export default function AgentsModelsTab({ data, isDark }) {
  const models = useMemo(() => Array.isArray(data?.models) ? data.models.filter(Boolean) : EMPTY, [data?.models])
  const agents = Array.isArray(data?.agents) ? data.agents.filter(Boolean) : EMPTY
  const daily = useMemo(() => Array.isArray(data?.tokens_daily) ? data.tokens_daily.filter(Boolean) : EMPTY, [data?.tokens_daily])
  const colors = useMemo(() => ({
    blue: isDark ? '#80afff' : '#2359c4', teal: isDark ? '#5fd5c8' : '#087f78',
    amber: isDark ? '#efb762' : '#aa6008',
    slate: isDark ? '#98a8bf' : '#657994', grid: isDark ? '#334155' : '#e2e8f0',
    text: isDark ? '#bdcadc' : '#475569',
  }), [isDark])

  const routing = useMemo(() => {
    const byModel = new Map()
    const groups = [
      { key: 'default', name: 'Automatic or unspecified', color: colors.blue },
      { key: 'explicit', name: 'Explicit selection', color: colors.teal },
      { key: 'other', name: 'Other', color: colors.slate },
    ]
    for (const row of models) {
      const name = !row.model_used || row.model_used === 'auto-routed' ? 'Model not reported' : row.model_used
      const mode = row.selection_mode
      const key = mode === 'MODEL_SELECTION_MODE_EXPLICIT' ? 'explicit'
        : !mode || mode === 'MODEL_SELECTION_MODE_AUTO' || mode === 'MODEL_SELECTION_MODE_UNSPECIFIED' ? 'default' : 'other'
      const calls = count(row.calls)
      if (calls === null) continue
      const item = byModel.get(name) ?? { name, default: 0, explicit: 0, other: 0, calls: 0 }
      item[key] += calls
      item.calls += calls
      byModel.set(name, item)
    }
    const rows = Array.from(byModel.values()).sort((a, b) => b.calls - a.calls)
    const series = groups.filter(({ key }) => rows.some((row) => row[key] > 0)).map(({ key, name, color }) => ({
      name, data: rows.map((row) => row[key]), itemStyle: { color },
    }))
    return {
      option: barOptions(rows.map((row) => row.name), series, colors),
      length: series.length ? rows.length : 0, explicit: total(rows, 'explicit'), calls: total(models, 'calls'),
    }
  }, [models, colors])

  const tokens = useMemo(() => {
    const timeline = tokenTimeline(daily)
    const measures = [
      ['input_tokens', 'Input', colors.blue], ['output_tokens', 'Output', colors.teal],
      ['cache_read_tokens', 'Cache reads', colors.slate], ['reasoning_tokens', 'Reasoning', colors.amber],
    ].filter(([key]) => timeline.some(({ row }) => count(row?.[key]) !== null))
    // A line between a handful of dates reads as a trend, so a week or less is drawn
    // as bars side by side per date. A date with no measurements stays empty either way.
    const bars = timeline.length <= 7
    const option = {
      tooltip: { trigger: 'axis', renderMode: 'richText', axisPointer: { type: bars ? 'shadow' : 'line' } },
      legend: { type: 'plain', top: 0, left: 0, right: 0, itemWidth: 14, itemHeight: 9, textStyle: { color: colors.text } },
      grid: { left: 12, right: 24, top: 62, bottom: 6, containLabel: true },
      xAxis: {
        type: 'category', data: timeline.map(({ label }) => label), boundaryGap: bars,
        axisLine: { lineStyle: { color: colors.grid } }, axisTick: { show: false },
        axisLabel: { color: colors.text, hideOverlap: true },
      },
      yAxis: {
        type: 'value', minInterval: 1, splitNumber: 4,
        splitLine: { lineStyle: { color: colors.grid } },
        axisLabel: { color: colors.text, formatter: (v) => fmt(v, compact) },
      },
      series: measures.map(([key, name, color]) => ({
        name, type: bars ? 'bar' : 'line', barMaxWidth: 32, barGap: '10%', itemStyle: { color },
        lineStyle: { width: 2, type: key === 'reasoning_tokens' || key === 'cache_read_tokens' ? 'dashed' : 'solid' },
        symbol: 'circle', symbolSize: timeline.length > 14 ? 4 : 7, connectNulls: false,
        data: timeline.map(({ row }) => count(row?.[key])),
      })),
    }
    return { option, available: measures.length > 0 }
  }, [daily, colors])

  const input = total(daily, 'input_tokens')
  const output = total(daily, 'output_tokens')
  const events = total(daily, 'inference_events')
  return (
    <div className="space-y-6">
      <AgentTable agents={agents} />
      <Band id="band-models" title="Models and tokens" question="Which models answer, and how many tokens do they use?">
      <EChartCard title="How models were selected"
        subtitle={routing.calls > 0
          ? `${fmt(routing.explicit)} of ${fmt(routing.calls)} Gemini Enterprise generation calls (${(100 * routing.explicit / routing.calls).toFixed(1)}%) specified a model.`
          : 'Gemini Enterprise calls by model and selection method.'}
        option={routing.option} height={Math.max(295, routing.length * 34 + 80)} isDark={isDark}
        emptyMessage={!routing.length ? 'No model activity recorded for this period.' : undefined}
        footnote={routing.length ? 'Calls without errors for chat, answers, grounded content and Co-Scientist. Missing details count as automatic.' : undefined} />
      <EChartCard title="Daily token use"
        subtitle={input !== null && output !== null && events !== null
          ? `${fmt(input)} input tokens and ${fmt(output)} output tokens across ${fmt(events)} recorded model ${events === 1 ? 'event' : 'events'}.`
          : 'Daily token counts from recorded model activity.'}
        option={tokens.option} height={295} isDark={isDark}
        emptyMessage={!tokens.available ? 'No token measurements available for this period.' : undefined}
        footnote={tokens.available ? 'Token categories can overlap. Gaps indicate missing measurements, not zero usage.' : undefined} />
      </Band>
    </div>
  )
}
