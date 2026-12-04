import React, { useEffect, useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import {
  Award,
  Cpu,
  Flame,
  Layers,
  Search,
  Eye,
  EyeOff,
  X,
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Bot,
  MessageSquare,
  Sparkles,
} from 'lucide-react'
import KpiCard from './KpiCard.jsx'
import EChartCard from './EChartCard.jsx'

function fmtNum(n) {
  return new Intl.NumberFormat('en-US').format(Math.round(Number(n || 0)))
}

function fmtCompact(n) {
  const v = Number(n || 0)
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`
  return String(Math.round(v))
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const TIER_BADGES = {
  Champion: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  'Multi-Tool': 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  Regular: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400',
  Light: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400',
}

const TIER_COLORS = {
  Champion: '#10b981',
  'Multi-Tool': '#3b82f6',
  Regular: '#8b5cf6',
  Light: '#f59e0b',
}

const LEADERBOARD_METRICS = [
  { key: 'tokens', field: 'total_tokens', label: 'Most Tokens', color: '#3b82f6' },
  { key: 'interactions', field: 'total_interactions', label: 'Most Interactions', color: '#8b5cf6' },
  { key: 'agents', field: 'unique_agents', label: 'Unique Agents', color: '#10b981' },
  { key: 'models', field: 'unique_models', label: 'Unique Models', color: '#f59e0b' },
  { key: 'variety', field: 'query_variety', label: 'Query Variety', color: '#06b6d4' },
  { key: 'active_days', field: 'active_days', label: 'Active Days', color: '#ec4899' },
]

export default function UsersTab({ data, filters, setFilters, loading, mode, days, isDark }) {
  const [selectedUser, setSelectedUser] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const summary = data?.summary || {}
  const top15 = data?.top15 || []
  const scatter = data?.scatter || []
  const rows = data?.rows || []
  const departments = data?.departments || []

  const matchingUsers = Number(summary.matching_users || 0)
  const page = Number(filters.page || 1)
  const pageSize = Number(filters.page_size || 25)
  const totalPages = Math.max(1, Math.ceil(matchingUsers / pageSize))

  const activeMetric =
    LEADERBOARD_METRICS.find((m) => m.key === filters.sort) || LEADERBOARD_METRICS[0]

  useEffect(() => {
    if (!selectedUser?.user_hash) {
      setDetail(null)
      return
    }
    let cancelled = false
    setDetailLoading(true)
    const qs = new URLSearchParams({
      mode,
      days: String(days),
      user_hash: selectedUser.user_hash,
      unmask: String(filters.unmask),
    })
    fetch(`/api/user-detail?${qs.toString()}`, { headers: { Accept: 'application/json' } })
      .then((r) => r.json())
      .then((payload) => {
        if (!cancelled) setDetail(payload)
      })
      .catch(() => {
        if (!cancelled) setDetail(null)
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedUser, mode, days, filters.unmask])

  const splitLineColor = isDark ? '#27272a' : '#e4e4e7'

  // Chart 1: Interactive Top 15 Power-User Leaderboard
  const leaderboardOption = useMemo(() => {
    const ordered = [...top15].reverse()
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const p = params?.[0]
          if (!p) return ''
          const u = ordered[p.dataIndex]
          if (!u) return ''
          return [
            `<strong>${escapeHtml(u.user_display)}</strong> (${escapeHtml(u.department)})`,
            `Tier: <b>${escapeHtml(u.adoption_tier)}</b> · Score: <b>${fmtNum(u.adoption_score)}/100</b>`,
            `Total Tokens: <b>${fmtNum(u.total_tokens)}</b>`,
            `Interactions: <b>${fmtNum(u.total_interactions)}</b> (GE ${fmtNum(u.ge_interactions)} · NLM ${fmtNum(u.nlm_interactions)})`,
            `Unique Models: <b>${fmtNum(u.unique_models)}</b> · Unique Agents: <b>${fmtNum(u.unique_agents)}</b>`,
            `Distinct Questions: <b>${fmtNum(u.query_variety)}</b> · Active Days: <b>${fmtNum(u.active_days)}</b>`,
          ].join('<br/>')
        },
      },
      grid: { left: 230, right: 44, top: 14, bottom: 28 },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
        axisLabel: {
          color: isDark ? '#a1a1aa' : '#71717a',
          fontSize: 11,
          formatter: (v) => fmtCompact(v),
        },
      },
      yAxis: {
        type: 'category',
        data: ordered.map((u) => u.user_display),
        axisLine: { lineStyle: { color: splitLineColor } },
        axisLabel: { color: isDark ? '#e4e4e7' : '#27272a', fontSize: 11, fontFamily: 'JetBrains Mono' },
      },
      series: [
        {
          name: activeMetric.label,
          type: 'bar',
          barMaxWidth: 20,
          itemStyle: { color: activeMetric.color, borderRadius: [0, 4, 4, 0] },
          data: ordered.map((u) => Number(u[activeMetric.field] || 0)),
        },
      ],
    }
  }, [top15, activeMetric, isDark, splitLineColor])

  // Chart 2: User Adoption Maturity Matrix (Stickiness vs Capability Breadth, sized by Tokens)
  const scatterOption = useMemo(() => {
    const tiers = ['Champion', 'Multi-Tool', 'Regular', 'Light']
    const maxTok = Math.max(1, ...scatter.map((u) => Number(u.total_tokens || 0)))

    return {
      tooltip: {
        trigger: 'item',
        formatter: (p) => {
          const u = p?.data?.raw
          if (!u) return ''
          return [
            `<strong>${escapeHtml(u.user_display)}</strong> (${escapeHtml(u.department)})`,
            `Adoption Tier: <b>${escapeHtml(u.adoption_tier)}</b> (${fmtNum(u.adoption_score)}/100)`,
            `Active Days: <b>${fmtNum(u.active_days)}</b> · Interactions: <b>${fmtNum(u.total_interactions)}</b>`,
            `Unique Agents: <b>${fmtNum(u.unique_agents)}</b> · Unique Models: <b>${fmtNum(u.unique_models)}</b>`,
            `Query Variety: <b>${fmtNum(u.query_variety)}</b> distinct questions`,
            `Tokens Consumed: <b>${fmtNum(u.total_tokens)}</b>`,
          ].join('<br/>')
        },
      },
      legend: {
        top: 0,
        left: 0,
        textStyle: { color: isDark ? '#a1a1aa' : '#52525b', fontSize: 12 },
      },
      grid: { left: 60, right: 32, top: 62, bottom: 44 },
      xAxis: {
        type: 'value',
        name: 'Active Days (Stickiness)',
        nameLocation: 'middle',
        nameGap: 26,
        nameTextStyle: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
        splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
        axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        name: 'Agents + Models Breadth',
        nameGap: 14,
        nameTextStyle: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11, align: 'left', padding: [0, 0, 0, -28] },
        splitLine: { lineStyle: { color: splitLineColor, type: 'dashed' } },
        axisLabel: { color: isDark ? '#a1a1aa' : '#71717a', fontSize: 11 },
      },
      series: tiers.map((t) => ({
        name: t,
        type: 'scatter',
        itemStyle: { color: TIER_COLORS[t], opacity: 0.85 },
        symbolSize: (val, params) => {
          const tok = Number(params?.data?.raw?.total_tokens || 0)
          return Math.max(9, Math.min(34, 9 + Math.sqrt(tok / maxTok) * 25))
        },
        data: scatter
          .filter((u) => u.adoption_tier === t)
          .map((u) => ({
            value: [
              Number(u.active_days || 0),
              Number(u.unique_agents || 0) + Number(u.unique_models || 0),
            ],
            raw: u,
          })),
      })),
    }
  }, [scatter, isDark, splitLineColor])

  const totalActive = Number(summary.total_active_users || 0)
  const crossPct =
    totalActive > 0 ? (Number(summary.cross_product_users || 0) / totalActive) * 100 : 0
  const multiCapPct =
    totalActive > 0 ? (Number(summary.multi_capability_users || 0) / totalActive) * 100 : 0

  return (
    <div className="space-y-6">
      {/* Row 1: User-Level Adoption KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          title="AI Power Champions"
          value={fmtNum(summary.champion_users)}
          icon={Award}
          accent="emerald"
          subtitle={`${multiCapPct.toFixed(1)}% of ${fmtNum(totalActive)} users adopt 2+ agents or models · Avg score ${summary.avg_adoption_score ?? 0}/100`}
        />
        <KpiCard
          title="Avg Breadth Per User"
          value={`${Number(summary.avg_unique_agents || 0).toFixed(1)} agents`}
          icon={Cpu}
          accent="blue"
          subtitle={`${Number(summary.avg_unique_models || 0).toFixed(1)} unique models · ${Number(summary.avg_query_variety || 0).toFixed(1)} distinct questions / user`}
        />
        <KpiCard
          title="Top 10% Token Concentration"
          value={`${Number(summary.top10_token_share_pct || 0).toFixed(1)}%`}
          icon={Flame}
          accent="amber"
          subtitle={`${fmtCompact(summary.sum_all_tokens)} total user tokens · Guides single-user quota multipliers`}
        />
        <KpiCard
          title="Cross-Product Users (GE + NLM)"
          value={fmtNum(summary.cross_product_users)}
          icon={Layers}
          accent="violet"
          subtitle={`${crossPct.toFixed(1)}% of active employees use both Gemini Enterprise and NotebookLM`}
        />
      </div>

      {/* Row 2: Interactive Top-15 Leaderboard Chart (1 Chart Per Row) */}
      <EChartCard
        title={`Top 15 Users by ${activeMetric.label}`}
        subtitle="Hover any bar for full model, agent, token, and prompt-variety telemetry; switch ranking metric on the right"
        option={leaderboardOption}
        height={400}
        isDark={isDark}
        rightSlot={
          <div className="inline-flex flex-wrap items-center gap-1 bg-zinc-100 dark:bg-zinc-900 p-1 rounded-lg border border-zinc-200 dark:border-zinc-800">
            {LEADERBOARD_METRICS.map((m) => (
              <button
                key={m.key}
                type="button"
                disabled={loading}
                onClick={() => setFilters((f) => ({ ...f, sort: m.key, page: 1 }))}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all disabled:opacity-50 ${
                  filters.sort === m.key
                    ? 'bg-white dark:bg-zinc-800 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        }
      />

      {/* Row 3: User Adoption Maturity Matrix Scatter (1 Chart Per Row) */}
      <EChartCard
        title="User-Level Adoption Maturity Matrix (Stickiness vs. Multi-Agent & Multi-Model Breadth)"
        subtitle="Bubble size = total tokens consumed · Spots AI Champions (top-right) vs. single-feature dabblers needing enablement (bottom-left)"
        option={scatterOption}
        height={350}
        isDark={isDark}
      />

      {/* Row 4: Filter Toolbar (relative z-30) */}
      <div className="relative z-30 bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search user email or department..."
            value={filters.q}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value, page: 1 }))}
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>

        <select
          aria-label="Filter by department"
          value={filters.dept}
          onChange={(e) => setFilters((f) => ({ ...f, dept: e.target.value, page: 1 }))}
          className="px-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
        >
          <option value="all">All Departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by adoption tier"
          value={filters.tier}
          onChange={(e) => setFilters((f) => ({ ...f, tier: e.target.value, page: 1 }))}
          className="px-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
        >
          <option value="all">All Adoption Tiers</option>
          <option value="Champion">Champion</option>
          <option value="Multi-Tool">Multi-Tool</option>
          <option value="Regular">Regular</option>
          <option value="Light">Light</option>
        </select>

        <select
          aria-label="Sort users by"
          value={filters.sort}
          onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value, page: 1 }))}
          className="px-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
        >
          <option value="tokens">Sort: Most Tokens</option>
          <option value="interactions">Sort: Most Interactions</option>
          <option value="models">Sort: Most Unique Models</option>
          <option value="agents">Sort: Most Unique Agents</option>
          <option value="variety">Sort: Query Variety</option>
          <option value="active_days">Sort: Most Active Days</option>
          <option value="adoption_score">Sort: Adoption Score</option>
          <option value="notebooklm">Sort: NotebookLM Usage</option>
        </select>

        <button
          type="button"
          disabled={loading}
          onClick={() => setFilters((f) => ({ ...f, unmask: !f.unmask }))}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 ${
            filters.unmask
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
              : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
          }`}
        >
          {filters.unmask ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          {filters.unmask ? 'Emails Revealed (Admin)' : 'PII Masked'}
        </button>
      </div>

      {/* Row 5: User-Level Adoption Table + Slide-In User 360° Deep-Dive Panel */}
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        <div
          className={`${
            selectedUser ? 'w-full lg:w-2/3' : 'w-full'
          } transition-all duration-300 bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm overflow-hidden`}
        >
          <div className="overflow-x-auto max-h-[620px]">
            <table className="w-full text-sm text-left">
              <thead className="sticky top-0 z-10 bg-zinc-100 dark:bg-zinc-900 text-xs uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3">User &amp; Dept</th>
                  <th className="px-3 py-3">Tier</th>
                  <th className="px-3 py-3 text-right">Calls (GE/NLM)</th>
                  <th className="px-3 py-3 text-right">Tokens</th>
                  <th className="px-3 py-3 text-right">Models</th>
                  <th className="px-3 py-3 text-right">Agents</th>
                  <th className="px-3 py-3 text-right">Query Variety</th>
                  <th className="px-4 py-3">Adoption Score</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-zinc-500 dark:text-zinc-400">
                      No users match the selected filters.
                    </td>
                  </tr>
                ) : (
                  rows.map((u) => {
                    const isSelected = selectedUser?.user_hash === u.user_hash
                    const score = Number(u.adoption_score || 0)
                    const barCls =
                      score >= 70
                        ? 'bg-emerald-500'
                        : score >= 45
                        ? 'bg-blue-500'
                        : 'bg-amber-400'
                    return (
                      <tr
                        key={u.user_hash}
                        onClick={() => setSelectedUser(u)}
                        className={`border-b border-zinc-100 dark:border-zinc-800/80 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-50 dark:bg-blue-900/40 hover:bg-blue-100 dark:hover:bg-blue-900/60'
                            : 'hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                            {u.user_display}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {u.department} · {u.active_days}d active
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              TIER_BADGES[u.adoption_tier] || TIER_BADGES.Light
                            }`}
                          >
                            {u.adoption_tier}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs whitespace-nowrap">
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {fmtNum(u.total_interactions)}
                          </span>
                          <span className="text-zinc-500 dark:text-zinc-400">
                            {' '}
                            ({u.ge_interactions}/{u.nlm_interactions})
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
                          {fmtCompact(u.total_tokens)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs text-zinc-900 dark:text-zinc-100">
                          {u.unique_models}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs text-zinc-900 dark:text-zinc-100">
                          {u.unique_agents}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs text-zinc-900 dark:text-zinc-100">
                          {u.query_variety}
                        </td>
                        <td className="px-4 py-3 min-w-[130px]">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${barCls}`}
                                style={{ width: `${Math.min(100, score)}%` }}
                              />
                            </div>
                            <span className="text-xs font-mono text-zinc-700 dark:text-zinc-300 w-7 text-right">
                              {score}
                            </span>
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Icon-Only Pagination */}
          <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>
              Page <strong className="font-mono text-zinc-900 dark:text-zinc-100">{page}</strong> of{' '}
              <strong className="font-mono text-zinc-900 dark:text-zinc-100">{totalPages}</strong> (
              {fmtNum(matchingUsers)} users · click any row for User 360° drill-down)
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="First page"
                disabled={page <= 1 || loading}
                onClick={() => setFilters((f) => ({ ...f, page: 1 }))}
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Previous page"
                disabled={page <= 1 || loading}
                onClick={() => setFilters((f) => ({ ...f, page: Math.max(1, f.page - 1) }))}
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next page"
                disabled={page >= totalPages || loading}
                onClick={() => setFilters((f) => ({ ...f, page: Math.min(totalPages, f.page + 1) }))}
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Last page"
                disabled={page >= totalPages || loading}
                onClick={() => setFilters((f) => ({ ...f, page: totalPages }))}
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Slide-In User 360° Profile Deep-Dive Panel */}
        {selectedUser && (
          <aside className="w-full lg:w-1/3 bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  User 360° Adoption Profile
                </span>
                <h4 className="text-sm font-mono font-semibold text-zinc-950 dark:text-zinc-50 mt-0.5 break-all">
                  {detail?.profile?.user_display || selectedUser.user_display}
                </h4>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {selectedUser.department} · {selectedUser.adoption_tier} ({selectedUser.adoption_score}/100)
                </div>
              </div>
              <button
                type="button"
                aria-label="Close user profile panel"
                onClick={() => setSelectedUser(null)}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {detailLoading ? (
              <div className="space-y-3">
                <div className="h-16 rounded-lg animate-pulse bg-zinc-200 dark:bg-zinc-900" />
                <div className="h-24 rounded-lg animate-pulse bg-zinc-200 dark:bg-zinc-900" />
                <div className="h-32 rounded-lg animate-pulse bg-zinc-200 dark:bg-zinc-900" />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                    <div className="text-zinc-500 dark:text-zinc-400">Input / Output Tokens</div>
                    <div className="font-mono font-semibold text-blue-600 dark:text-blue-400 mt-0.5">
                      {fmtCompact(detail?.profile?.otel_input_tokens)} / {fmtCompact(detail?.profile?.otel_output_tokens)}
                    </div>
                  </div>
                  <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                    <div className="text-zinc-500 dark:text-zinc-400">Cache / Co-Scientist</div>
                    <div className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {fmtCompact(detail?.profile?.otel_cache_tokens)} / {fmtCompact(detail?.profile?.coscientist_tokens)}
                    </div>
                  </div>
                  <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                    <div className="text-zinc-500 dark:text-zinc-400">GE / NotebookLM Calls</div>
                    <div className="font-mono text-zinc-900 dark:text-zinc-100 mt-0.5">
                      {fmtNum(detail?.profile?.ge_interactions)} / {fmtNum(detail?.profile?.nlm_interactions)} ({detail?.profile?.unique_notebooks || 0} nbs)
                    </div>
                  </div>
                  <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                    <div className="text-zinc-500 dark:text-zinc-400">Feedback / Sessions</div>
                    <div className="font-mono text-zinc-900 dark:text-zinc-100 mt-0.5">
                      +{detail?.profile?.likes || 0} / -{detail?.profile?.dislikes || 0} · {detail?.profile?.unique_sessions || 0} sess
                    </div>
                  </div>
                </div>

                {/* Models Used */}
                <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    Models Invoked ({detail?.models_used?.length || 0})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(detail?.models_used || []).length === 0 ? (
                      <span className="text-xs text-zinc-500">No model calls recorded.</span>
                    ) : (
                      detail.models_used.map((m, idx) => (
                        <span
                          key={`${idx}-${m.model_used}`}
                          title={`${m.auto_calls || 0} auto-routed · ${m.explicit_calls || 0} explicit`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200"
                        >
                          {m.model_used}
                          <span className="text-zinc-400">×{m.calls}</span>
                          {Number(m.explicit_calls || 0) > 0 && (
                            <span className="text-[10px] text-amber-600 dark:text-amber-400">
                              ({m.explicit_calls} pinned)
                            </span>
                          )}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                {/* Unique Agents Used */}
                <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                    <Bot className="w-3.5 h-3.5 text-emerald-500" />
                    Unique Agents Used ({detail?.agents_used?.length || 0})
                  </div>
                  <div className="space-y-1.5">
                    {(detail?.agents_used || []).length === 0 ? (
                      <span className="text-xs text-zinc-500">No agent invocations recorded.</span>
                    ) : (
                      detail.agents_used.map((a, idx) => (
                        <div
                          key={`${idx}-${a.agent_name}`}
                          className="flex items-center justify-between text-xs"
                        >
                          <span className="text-zinc-800 dark:text-zinc-200 truncate pr-2">
                            {a.agent_name}
                          </span>
                          <span className="font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                            {a.calls} calls
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Variety of Questions Asked */}
                <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                    <MessageSquare className="w-3.5 h-3.5 text-blue-500" />
                    Recent Distinct Questions ({detail?.distinct_queries?.length || 0})
                  </div>
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {(detail?.distinct_queries || []).length === 0 ? (
                      <span className="text-xs text-zinc-500">No prompt text recorded.</span>
                    ) : (
                      detail.distinct_queries.map((q, idx) => {
                        let dt = ''
                        try {
                          dt = q.last_ts ? format(parseISO(q.last_ts), 'MMM dd') : ''
                        } catch {}
                        return (
                          <div
                            key={`${idx}-${q.query}`}
                            className="p-2 rounded bg-white dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 text-xs"
                          >
                            <div className="text-zinc-800 dark:text-zinc-200 leading-snug">
                              {q.query}
                            </div>
                            <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-zinc-500">
                              <span>
                                {q.product} · {q.methodName}
                              </span>
                              <span>
                                {q.times_asked}× · {dt}
                              </span>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              </>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}
