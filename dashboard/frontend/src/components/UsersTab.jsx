import React, { useEffect, useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import {
  Search, Eye, EyeOff, X,
  ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight,
} from 'lucide-react'
import KpiCard from './KpiCard.jsx'
import EChartCard from './EChartCard.jsx'

// `unit` is the singular and plural wording used when a measure is written in a sentence.
const METRICS = [
  { key: 'interactions', field: 'total_interactions', label: 'Events', unit: ['event', 'events'] },
  { key: 'active_days', field: 'active_days', label: 'Active days', unit: ['active day', 'active days'] },
  { key: 'notebooklm', field: 'nlm_interactions', label: 'NotebookLM events', unit: ['NotebookLM event', 'NotebookLM events'] },
  { key: 'tokens', field: 'total_tokens', label: 'Attributed tokens', unit: ['attributed token', 'attributed tokens'] },
  { key: 'agents', field: 'unique_agents', label: 'Distinct agents', unit: ['distinct agent', 'distinct agents'] },
  { key: 'models', field: 'unique_models', label: 'Distinct models', unit: ['distinct model', 'distinct models'] },
  { key: 'variety', field: 'query_variety', label: 'Distinct prompts', unit: ['distinct prompt', 'distinct prompts'] },
]
const EMPTY = []
const number = new Intl.NumberFormat('en-US')
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const oneDecimal = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const fieldStyle = 'max-w-full min-w-0 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus-visible:outline-blue-500 disabled:opacity-60'

function count(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function fmt(value, formatter = number) {
  const n = count(value)
  return n === null ? '—' : formatter.format(n)
}

function share(part, total) {
  if (part === null || !total || part > total) return '—'
  return `${(100 * part / total).toFixed(1)}%`
}

function dateLabel(ts) {
  if (typeof ts !== 'string') return '—'
  const date = parseISO(ts.slice(0, 10))
  return Number.isNaN(date.getTime()) ? '—' : format(date, 'MMM d, yyyy')
}

// Masked email prefixes can collide, especially for automated accounts. Use the
// same short, non-email identifier across the chart, table and detail panel.
function accountLabel(row) {
  const hash = row?.user_hash
  return typeof hash === 'string' && /^[a-f0-9]{64}$/i.test(hash)
    ? `Acct ${hash.slice(0, 6).toUpperCase()}`
    : 'Account'
}

// Plain text only. The tooltip is drawn inside the chart canvas and is clipped
// at its edges, so it stays at four lines or fewer to fit a chart with one row.
// Every other figure for the account is in the table below the chart.
function accountTooltip(row, metric) {
  if (!row) return ''
  const events = `Events: ${fmt(row.total_interactions)}`
  return [
    accountLabel(row),
    ...(metric.key === 'interactions'
      ? [events, `Gemini Enterprise: ${fmt(row.ge_interactions)}`, `NotebookLM: ${fmt(row.nlm_interactions)}`]
      : [`${metric.label}${metric.key === 'active_days' ? ' (UTC)' : ''}: ${fmt(row[metric.field])}`, events]),
  ].join('\n')
}

// Bars of equal length compare nothing, so state the tie in a sentence instead.
// `fields` are the values drawn for each account; `listsAll` is false when the
// chart shows only the highest-ranked accounts.
function tieNote(rows, metric, fields, listsAll) {
  const value = count(rows[0]?.[metric.field])
  if (rows.length < 2 || value === null) return null
  if (!fields.every((field) => rows.every((row) => count(row[field]) === count(rows[0][field])))) return null
  const accounts = !listsAll ? `The top ${fmt(rows.length)} accounts each have`
    : rows.length === 2 ? 'Both accounts have' : `All ${fmt(rows.length)} accounts have`
  return `${accounts} ${fmt(value)} ${metric.unit[value === 1 ? 0 : 1]}. Choose another measure to compare accounts.`
}

function AccountDetail({ account, days, unmask, onClose }) {
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState(false)
  const hash = account.user_hash

  useEffect(() => {
    const controller = new AbortController()
    const qs = new URLSearchParams({ mode: 'live', days: String(days), user_hash: hash, unmask: String(unmask) })
    fetch(`/api/user-detail?${qs}`, {
      headers: { Accept: 'application/json' }, cache: 'no-store', signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error('Account details unavailable')
        return response.json()
      })
      .then((payload) => {
        if (payload?.mode !== 'live' || payload.user_hash !== hash || !payload.profile) {
          throw new Error('Account details unavailable')
        }
        if (!controller.signal.aborted) setDetail(payload)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [hash, days, unmask])

  const profile = detail?.profile
  const models = Array.isArray(detail?.models_used) ? detail.models_used.filter(Boolean) : EMPTY
  const agents = Array.isArray(detail?.agents_used) ? detail.agents_used.filter(Boolean) : EMPTY
  const prompts = Array.isArray(detail?.distinct_queries) ? detail.distinct_queries.filter(Boolean) : EMPTY
  const measures = [
    ['Active days (UTC)', profile?.active_days], ['Gemini Enterprise events', profile?.ge_interactions],
    ['NotebookLM events', profile?.nlm_interactions], ['Notebooks', profile?.unique_notebooks],
    ['Gemini Enterprise sessions', profile?.unique_sessions], ['Likes', profile?.likes], ['Dislikes', profile?.dislikes],
    ['Input tokens', profile?.otel_input_tokens], ['Output tokens', profile?.otel_output_tokens],
    ['Reasoning tokens', profile?.otel_reasoning_tokens], ['Cache reads (tokens)', profile?.otel_cache_tokens],
    ['Co-Scientist tokens', profile?.coscientist_tokens],
  ]

  return (
    <aside id="account-details" aria-label="Account details" className="paper w-full lg:w-1/3 min-w-0 p-5 space-y-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="panel-heading">{accountLabel(account)}</h3>
          {unmask && detail?.pii_masked === false && (
            <p className="break-all text-xs mt-1">{profile?.user_display}</p>
          )}
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {account.department || 'Unassigned'} · Last active {dateLabel(account.last_active_ts)} UTC
          </p>
        </div>
        <button type="button" aria-label="Close account details" onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>
      {error ? (
        <p role="alert">Account details couldn’t load. Select the account again to retry.</p>
      ) : !detail ? (
        <p role="status" className="text-zinc-500 dark:text-zinc-400">Loading account details…</p>
      ) : (
        <>
          <dl className="border-y border-zinc-200 dark:border-zinc-800 py-3 space-y-1.5">
            {measures.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-zinc-600 dark:text-zinc-400">{label}</dt>
                <dd className="tabular-nums font-medium">{fmt(value)}</dd>
              </div>
            ))}
          </dl>
          <section>
            <h4 className="font-semibold mb-2">Events by model</h4>
            {!models.length && <p className="text-zinc-500 dark:text-zinc-400">No named models recorded.</p>}
            {models.map((m, i) => (
              <div key={i} className="mb-2">
                <div className="flex justify-between gap-2">
                  <span className="break-all">{m.model_used || 'Not reported'}</span>
                  <span className="tabular-nums">{fmt(m.calls)}</span>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {fmt(m.explicit_calls)} explicitly selected · {fmt(m.auto_calls)} automatic or unspecified
                </p>
              </div>
            ))}
          </section>
          <section>
            <h4 className="font-semibold mb-2">Events by agent</h4>
            {!agents.length && <p className="text-zinc-500 dark:text-zinc-400">No agents recorded.</p>}
            {agents.map((a, i) => (
              <div key={i} className="flex justify-between gap-2 mb-1">
                <span className="break-words min-w-0">{a.agent_name || 'Not reported'}</span>
                <span className="tabular-nums">{fmt(a.calls)}</span>
              </div>
            ))}
          </section>
          <section>
            <h4 className="font-semibold mb-2">Recent prompts</h4>
            {!prompts.length && <p className="text-zinc-500 dark:text-zinc-400">No prompt text available.</p>}
            <div className="max-h-64 overflow-y-auto space-y-3 pr-1">
              {prompts.map((q, i) => (
                <div key={i} className="break-words">
                  <p>{String(q.query ?? '').replace(/[^\s@]+@[^\s@]+/g, '[email]')}</p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {q.product} · {q.methodName} · {fmt(q.times_asked)}× · {dateLabel(q.last_ts)}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </aside>
  )
}

export default function UsersTab({ data, filters, setFilters, loading, days, isDark }) {
  const [selectedHash, setSelectedHash] = useState(null)
  const [query, setQuery] = useState(filters.q ?? '')
  const summary = data?.summary || {}
  const top = useMemo(() => Array.isArray(data?.top15) ? data.top15.filter(Boolean) : EMPTY, [data?.top15])
  const rows = Array.isArray(data?.rows) ? data.rows.filter(Boolean) : EMPTY
  const departments = Array.isArray(data?.departments) ? data.departments.filter(Boolean) : EMPTY
  const page = count(data?.page ?? filters.page) || 1
  const pageSize = count(data?.page_size ?? filters.page_size) || 25
  const matching = count(summary.matching_users)
  const totalPages = Math.max(1, Math.ceil((matching ?? 0) / pageSize))
  const selected = selectedHash && rows.find((row) => row.user_hash === selectedHash)
  const revealed = filters.unmask === true && data?.pii_masked === false
  const metric = METRICS.find((m) => m.key === (data?.sort_by || filters.sort)) || METRICS[0]
  // Events are drawn as two stacked segments, one for each product.
  const stacked = metric.key === 'interactions'
  const total = count(summary.total_active_users)
  const avgPrompts = count(summary.avg_query_variety)
  const both = count(summary.cross_product_users)
  const tokenShare = count(summary.top10_token_share_pct)
  const tokens = count(summary.sum_all_tokens)
  const tokenGroup = Math.ceil((total ?? 0) / 10)
  const blue = isDark ? '#80afff' : '#2359c4'
  const teal = isDark ? '#5fd5c8' : '#087f78'
  const gridColor = isDark ? '#334155' : '#e2e8f0'
  const labelColor = isDark ? '#bdcadc' : '#475569'

  // The chart lists at most 15 accounts. Say "all" only when none are left out.
  const listsAll = matching !== null ? matching <= top.length : top.length < 15
  const chartNote = !top.length ? 'No accounts match these filters.'
    : tieNote(top, metric, stacked ? [metric.field, 'ge_interactions', 'nlm_interactions'] : [metric.field], listsAll)
  const chartScope = chartNote ? ''
    : !listsAll ? `Top ${fmt(top.length)}${matching !== null ? ` of ${fmt(matching)}` : ''} matching accounts. `
      : top.length === 1 ? '1 matching account. ' : `${fmt(top.length)} matching accounts, highest first. `

  const update = (changes) => {
    setSelectedHash(null)
    setFilters((previous) => ({ ...previous, page: 1, ...changes }))
  }

  const ranking = useMemo(() => {
    const end = [0, 2, 2, 0]
    const bar = { type: 'bar', barMaxWidth: 18 }
    // One figure at the end of each bar: the value the accounts are ranked by.
    const endLabel = {
      show: true, position: 'right', color: labelColor, fontSize: 11,
      formatter: (p) => fmt(top[p.dataIndex]?.[metric.field], compact),
    }
    return {
      tooltip: {
        renderMode: 'richText', trigger: 'axis', confine: true, axisPointer: { type: 'shadow' },
        formatter: (params) => accountTooltip(top[params?.[0]?.dataIndex], metric),
      },
      grid: { left: 0, right: 52, top: 4, bottom: 6, containLabel: true },
      xAxis: {
        type: 'value', minInterval: 1, splitNumber: 4,
        splitLine: { lineStyle: { color: gridColor } },
        axisLabel: { color: labelColor, formatter: (v) => fmt(v, compact), hideOverlap: true },
      },
      yAxis: {
        type: 'category', inverse: true, data: top.map(accountLabel),
        axisLine: { show: false }, axisTick: { show: false },
        axisLabel: { color: labelColor, fontSize: 11, interval: 0 },
      },
      series: stacked ? [{
        ...bar, name: 'Gemini Enterprise', stack: 'events', itemStyle: { color: blue },
        // Round the end of this segment only where no NotebookLM segment follows it.
        data: top.map((row) => ({
          value: count(row.ge_interactions) ?? 0,
          itemStyle: { borderRadius: count(row.nlm_interactions) ? 0 : end },
        })),
      }, {
        ...bar, name: 'NotebookLM', stack: 'events', itemStyle: { color: teal, borderRadius: end },
        label: endLabel, data: top.map((row) => count(row.nlm_interactions) ?? 0),
      }] : [{
        ...bar, name: metric.label,
        itemStyle: { color: metric.key === 'notebooklm' ? teal : blue, borderRadius: end },
        label: endLabel, data: top.map((row) => count(row[metric.field])),
      }],
    }
  }, [top, metric, stacked, blue, teal, labelColor, gridColor])

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard title="Active accounts" value={fmt(total)}
          subtitle="At least one event without an error. Includes automated accounts." />
        <KpiCard title="Distinct prompts per account" value={fmt(avgPrompts, oneDecimal)}
          subtitle={`${total ? `Average across ${fmt(total)} active ${total === 1 ? 'account' : 'accounts'}` : 'Average per active account'}. Prompts are counted separately for each product.`} />
        <KpiCard title="Used both products" value={share(both, total)}
          subtitle={total && both !== null ? `${fmt(both)} of ${fmt(total)} accounts used Gemini Enterprise and NotebookLM.` : 'Gemini Enterprise and NotebookLM in the same period.'} />
        <KpiCard title="Token concentration"
          value={tokens && tokenGroup && tokenShare !== null && tokenShare <= 100 ? `${tokenShare.toFixed(1)}%` : '—'}
          subtitle={tokens && tokenGroup ? `Share of ${fmt(tokens, compact)} attributed tokens used by the top ${fmt(tokenGroup)} of ${fmt(total)} accounts.` : 'No token totals available by account.'} />
      </div>

      <div className="relative z-30 flex flex-wrap gap-3 items-center" role="group" aria-label="Filter chart and account details">
        <form role="search" aria-label="Accounts" className="flex grow basis-60 min-w-0 gap-1.5"
          onSubmit={(event) => { event.preventDefault(); update({ q: query.trim() }) }}>
          <input id="account-search" type="search" aria-label="Search by email or department" placeholder="Email or department"
            maxLength={120} autoComplete="off" value={query} disabled={loading}
            onChange={(e) => {
              setQuery(e.target.value)
              if (!e.target.value && filters.q) update({ q: '' })
            }} className={`${fieldStyle} flex-1`} />
          <button type="submit" id="account-submit" aria-label="Search accounts" title="Search accounts"
            className={`${fieldStyle} hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors`} disabled={loading}>
            <Search className="w-4 h-4" />
          </button>
        </form>
        <select id="account-department" aria-label="Department" value={filters.dept} disabled={loading}
          onChange={(e) => update({ dept: e.target.value })} className={fieldStyle}>
          <option value="all">All departments</option>
          {departments.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select id="account-active-days" aria-label="Active days" value={filters.tier} disabled={loading}
          onChange={(e) => update({ tier: e.target.value })} className={fieldStyle}>
          <option value="all">Any number of days</option>
          <option value="1">1 active day</option>
          <option value="2-5">2–5 active days</option>
          <option value="6-14">6–14 active days</option>
          <option value="15+" disabled={days < 14}>15+ active days</option>
        </select>
        <select id="account-sort" aria-label="Sort accounts by" value={filters.sort} disabled={loading}
          onChange={(e) => update({ sort: e.target.value })} className={fieldStyle}>
          {METRICS.map((m) => <option key={m.key} value={m.key}>Sort: {m.label}</option>)}
        </select>
        <button type="button" id="account-emails" disabled={loading && !filters.unmask} aria-pressed={revealed}
          onClick={() => update({ unmask: !filters.unmask, page })}
          className={`${fieldStyle} inline-flex items-center gap-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors`}>
          {filters.unmask ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          {filters.unmask ? 'Hide emails' : 'Show emails'}
        </button>
      </div>

      <EChartCard title={`${metric.label} by account`}
        subtitle={`${chartScope}Filters apply to the chart and table, not the totals above.`}
        option={ranking} height={Math.max(120, top.length * 30 + 44)} isDark={isDark}
        rightSlot={stacked && !chartNote ? (
          <ul id="account-chart-key" role="list" aria-label="Chart key" className="panel-note flex flex-wrap gap-x-4 gap-y-1">
            {[['Gemini Enterprise', blue], ['NotebookLM', teal]].map(([name, color]) => (
              <li key={name} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} />
                {name}
              </li>
            ))}
          </ul>
        ) : undefined}
        emptyMessage={chartNote || undefined} />

      <div className="flex flex-col lg:flex-row gap-4 items-start">
        <section className="paper w-full min-w-0 lg:flex-1 overflow-hidden">
          <div className="p-5">
            <h3 className="panel-heading">Account activity</h3>
            <p className="panel-note">
              Select an account for models, agents and recent prompts. Distinct prompts are counted separately for each product.
            </p>
          </div>
          <div className="overflow-auto max-h-[620px]">
            <table className="w-full text-sm text-left tabular-nums whitespace-nowrap" aria-label="Activity by account">
              <thead className="sticky top-0 z-10 bg-zinc-100 dark:bg-zinc-900 text-xs text-zinc-600 dark:text-zinc-400">
                <tr>
                  <th scope="col" className="px-5 py-3">Account / department</th>
                  {['Active days', 'Events', 'Gemini Enterprise', 'NotebookLM', 'Tokens', 'Models', 'Agents', 'Distinct prompts'].map((label) => (
                    <th key={label} scope="col" className="px-3 py-3 text-right">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {!rows.length ? (
                  <tr><td colSpan={9} className="px-5 py-10 text-center text-zinc-500 dark:text-zinc-400">No matching accounts.</td></tr>
                ) : rows.map((row, index) => {
                  const isSelected = selected === row
                  const canOpen = !loading && /^[a-f0-9]{64}$/i.test(row.user_hash ?? '')
                  return (
                    <tr key={row.user_hash || index} onClick={() => canOpen && setSelectedHash(isSelected ? null : row.user_hash)}
                      className={`border-b border-zinc-100 dark:border-zinc-800 transition-colors ${canOpen ? 'cursor-pointer' : ''} ${isSelected ? 'bg-blue-50 dark:bg-blue-900/40' : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/70'}`}>
                      <td className="px-5 py-3">
                        <button type="button" disabled={!canOpen} aria-expanded={isSelected} aria-controls={isSelected ? 'account-details' : undefined}
                          className="font-medium text-[#2359c4] dark:text-[#80afff] hover:underline disabled:opacity-60">
                          {accountLabel(row)}
                        </button>
                        {revealed && (
                          <div className="text-xs mt-0.5">{row.user_display}</div>
                        )}
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{row.department || 'Unassigned'}</div>
                      </td>
                      {['active_days', 'total_interactions', 'ge_interactions', 'nlm_interactions', 'total_tokens', 'unique_models', 'unique_agents', 'query_variety'].map((field) => (
                        <td key={field} className={`px-3 py-3 text-right ${field === metric.field ? 'font-semibold' : ''}`}>{fmt(row[field])}</td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-3 flex flex-wrap gap-3 items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Page {fmt(page)} of {fmt(totalPages)} · {fmt(matching)} matching accounts</span>
            <div className="flex items-center gap-1">
              {[
                ['First page', ChevronsLeft, 1, page <= 1], ['Previous page', ChevronLeft, page - 1, page <= 1],
                ['Next page', ChevronRight, page + 1, page >= totalPages], ['Last page', ChevronsRight, totalPages, page >= totalPages],
              ].map(([label, Icon, target, disabled]) => (
                <button key={label} type="button" aria-label={label} disabled={disabled || loading}
                  onClick={() => update({ page: target })}
                  className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                  <Icon className="w-4 h-4" />
                </button>
              ))}
            </div>
          </div>
        </section>
        {selected && (
          <AccountDetail key={`${selectedHash}-${days}-${revealed}`} account={selected} days={days}
            unmask={revealed} onClose={() => setSelectedHash(null)} />
        )}
      </div>
    </div>
  )
}
