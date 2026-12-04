import React, { useMemo } from 'react'
import { format, parseISO } from 'date-fns'
import EChartCard from './EChartCard.jsx'

function fmtNum(n) {
  return new Intl.NumberFormat('en-US').format(Math.round(Number(n || 0)))
}

export default function AgentsModelsTab({ data, isDark }) {
  const methods = data?.methods || []
  const models = data?.models || []
  const agents = data?.agents || []
  const tokensDaily = data?.tokens_daily || []

  const splitLineColor = isDark ? '#27272a' : '#e4e4e7'

  const methodsOption = useMemo(() => {
    const top = methods.slice(0, 14).reverse()
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: 175, right: 32, top: 16, bottom: 28 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
        axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
      },
      yAxis: {
        type: 'category',
        data: top.map((m) => m.method),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: isDark ? '#e4e4e7' : '#27272a', fontSize: 11, fontFamily: 'JetBrains Mono' },
      },
      series: [
        {
          name: 'Invocations',
          type: 'bar',
          barMaxWidth: 20,
          data: top.map((m) => ({
            value: Number(m.calls || 0),
            itemStyle: {
              color: m.product === 'NotebookLM' ? '#8b5cf6' : '#3b82f6',
              borderRadius: [0, 4, 4, 0],
            },
          })),
        },
      ],
    }
  }, [methods, isDark, splitLineColor])

  const modelsOption = useMemo(() => {
    const modelNames = Array.from(new Set(models.map((m) => m.model_used)))
    const autoSeries = modelNames.map((name) =>
      models
        .filter((m) => m.model_used === name && m.selection_mode !== 'MODEL_SELECTION_MODE_EXPLICIT')
        .reduce((a, b) => a + Number(b.calls || 0), 0)
    )
    const explicitSeries = modelNames.map((name) =>
      models
        .filter((m) => m.model_used === name && m.selection_mode === 'MODEL_SELECTION_MODE_EXPLICIT')
        .reduce((a, b) => a + Number(b.calls || 0), 0)
    )

    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: {
        top: 0,
        left: 0,
        textStyle: { color: isDark ? '#a1a1aa' : '#52525b', fontSize: 12 },
      },
      grid: { left: 60, right: 24, top: 48, bottom: 36 },
      xAxis: {
        type: 'category',
        data: modelNames,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: isDark ? '#e4e4e7' : '#27272a', fontSize: 11, fontFamily: 'JetBrains Mono' },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
        axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
      },
      series: [
        {
          name: 'AUTO Routed (Cost-Optimized)',
          type: 'bar',
          stack: 'mode',
          barMaxWidth: 42,
          itemStyle: { color: '#10b981', borderRadius: [0, 0, 0, 0] },
          data: autoSeries,
        },
        {
          name: 'EXPLICIT Pinned Model',
          type: 'bar',
          stack: 'mode',
          barMaxWidth: 42,
          itemStyle: { color: '#f59e0b', borderRadius: [4, 4, 0, 0] },
          data: explicitSeries,
        },
      ],
    }
  }, [models, isDark, splitLineColor])

  const tokensOption = useMemo(() => {
    const labels = tokensDaily.map((r) => {
      try {
        return format(parseISO(r.date), 'MMM dd')
      } catch {
        return r.date
      }
    })
    return {
      tooltip: { trigger: 'axis' },
      legend: {
        top: 0,
        left: 0,
        textStyle: { color: isDark ? '#a1a1aa' : '#52525b', fontSize: 12 },
      },
      grid: { left: 68, right: 24, top: 48, bottom: 32 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
        axisLabel: {
          color: isDark ? '#a1a1aa' : '#71717a',
          fontSize: 11,
          formatter: (v) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${(v / 1000).toFixed(0)}K` : v),
        },
      },
      series: [
        {
          name: 'Input Tokens',
          type: 'line',
          smooth: true,
          areaStyle: { opacity: 0.16, color: '#3b82f6' },
          lineStyle: { width: 2, color: '#3b82f6' },
          itemStyle: { color: '#3b82f6' },
          data: tokensDaily.map((r) => Number(r.input_tokens || 0)),
        },
        {
          name: 'Prompt Cache Read Tokens',
          type: 'line',
          smooth: true,
          areaStyle: { opacity: 0.16, color: '#10b981' },
          lineStyle: { width: 2, color: '#10b981' },
          itemStyle: { color: '#10b981' },
          data: tokensDaily.map((r) => Number(r.cache_read_tokens || 0)),
        },
        {
          name: 'Output Tokens',
          type: 'line',
          smooth: true,
          lineStyle: { width: 2, color: '#8b5cf6' },
          itemStyle: { color: '#8b5cf6' },
          data: tokensDaily.map((r) => Number(r.output_tokens || 0)),
        },
      ],
    }
  }, [tokensDaily, isDark, splitLineColor])

  return (
    <div className="space-y-6">
      {/* Chart 1: RPC Methods */}
      <EChartCard
        title="RPC Method & Capability Mix (Gemini Enterprise vs. NotebookLM)"
        subtitle="Blue = Gemini Enterprise (gemini_enterprise_user_activity) · Violet = Gemini Notebook for business (notebooklm_enterprise_user_activity)"
        option={methodsOption}
        height={380}
        isDark={isDark}
      />

      {/* Chart 2: Model Routing */}
      <EChartCard
        title="Model Routing & Explicit Pinning Telemetry (model_info)"
        subtitle="Tracks actual executed models (`model_info.model`) and distinguishes automatic cost-efficient routing (`AUTO`) from user-pinned models (`EXPLICIT`)"
        option={modelsOption}
        height={320}
        isDark={isDark}
      />

      {/* Chart 3: OTel GenAI Token Consumption */}
      <EChartCard
        title="OpenTelemetry GenAI Tokenomics (gen_ai.client.inference.operation.details)"
        subtitle="Real-time input, output, and prompt-cache token counts streamed directly from Cloud Logging without application instrumentation"
        option={tokensOption}
        height={320}
        isDark={isDark}
      />

      {/* Agent Leaderboard Table */}
      <div className="bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm overflow-hidden">
        <div className="p-5 border-b border-zinc-200 dark:border-zinc-800">
          <h3 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Enterprise Agent Leaderboard (Core Assistant, Managed, Workflow &amp; ADK Agents)
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Ranks every deployed agent by invocation volume, unique adoption, answer success rate, and grounding citation depth.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="sticky top-0 bg-zinc-100 dark:bg-zinc-900 text-xs uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="px-5 py-3">Agent</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3 text-right">Invocations</th>
                <th className="px-4 py-3 text-right">Unique Users</th>
                <th className="px-4 py-3">Answer Success</th>
                <th className="px-4 py-3 text-right">Avg Citations</th>
                <th className="px-4 py-3 text-right">Likes / Dislikes</th>
              </tr>
            </thead>
            <tbody>
              {agents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-zinc-500 dark:text-zinc-400">
                    No agent invocations recorded in the selected time window.
                  </td>
                </tr>
              ) : (
                agents.map((ag) => {
                  const sr = Number(ag.success_rate_pct || 0)
                  const barCls = sr >= 90 ? 'bg-emerald-500' : sr >= 75 ? 'bg-amber-400' : 'bg-rose-500'
                  return (
                    <tr
                      key={`${ag.agent_id}-${ag.agent_name}`}
                      className="border-b border-zinc-100 dark:border-zinc-800/80 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">{ag.agent_name}</div>
                        <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400">{ag.agent_id}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex px-2 py-0.5 rounded text-xs font-mono bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                          {ag.agent_kind}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium text-zinc-900 dark:text-zinc-100">
                        {fmtNum(ag.invocations)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-zinc-700 dark:text-zinc-300">
                        {fmtNum(ag.unique_users)}
                      </td>
                      <td className="px-4 py-3.5 min-w-[160px]">
                        <div className="flex items-center gap-2.5">
                          <div className="flex-1 h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                            <div className={`h-full rounded-full ${barCls}`} style={{ width: `${Math.min(100, sr)}%` }} />
                          </div>
                          <span className="text-xs font-mono text-zinc-700 dark:text-zinc-300 w-11 text-right">
                            {sr.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-zinc-700 dark:text-zinc-300">
                        {Number(ag.avg_citations || 0).toFixed(1)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs">
                        <span className="text-emerald-600 dark:text-emerald-400">+{fmtNum(ag.likes)}</span>
                        {' / '}
                        <span className="text-rose-600 dark:text-rose-400">-{fmtNum(ag.dislikes)}</span>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
