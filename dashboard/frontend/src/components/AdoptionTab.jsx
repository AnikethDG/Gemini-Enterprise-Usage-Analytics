import React, { useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import EChartCard, { Band } from './EChartCard.jsx'
import KpiCard from './KpiCard.jsx'

const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const fmt = (n) => numberFormat.format(n)
// Missing or malformed counts become zero, so an older server cannot break the page.
const num = (value) => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : 0
}
const share = (part, whole) => whole > 0 ? `${Math.round(1000 * part / whole) / 10}%` : '—'
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`
const EMPTY = []
const DAY = 86400000
const CHART = 264
// Every ranked chart reserves the same space for names, so bars in a pair start on one line.
const GUTTER = 150
const listFormat = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

const dayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const monthFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short', year: 'numeric' })
const GRAINS = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']]
const UNIT = { day: ['day', 'days'], week: ['week', 'weeks'], month: ['month', 'months'] }
const TIERS = { '1': '1 day', '2-5': '2 to 5 days', '6-14': '6 to 14 days', '15+': '15 or more days' }

function palette(isDark) {
  return {
    blue: isDark ? '#82adff' : '#2359c4',
    soft: isDark ? '#405e87' : '#bed2f6',
    teal: isDark ? '#55cdc1' : '#087f78',
    slate: isDark ? '#a2b4c9' : '#73879f',
    grey: isDark ? '#334155' : '#e2e8f0',
    track: isDark ? 'rgba(148,163,184,.09)' : 'rgba(100,116,139,.07)',
    text: isDark ? '#cbd5e1' : '#475569',
    rule: isDark ? '#333d4e' : '#e2e8f0',
  }
}

const utc = (text) => Date.parse(`${String(text).slice(0, 10)}T00:00:00Z`)

function periodLabel(row, grain) {
  const start = utc(row.period_start)
  if (!Number.isFinite(start)) return 'Unknown'
  if (grain === 'month') return monthFormat.format(start)
  if (grain === 'week') return `${dayFormat.format(start)} – ${dayFormat.format(start + 6 * DAY)}`
  return dayFormat.format(start)
}

// The server returns only periods with activity. Fill the gaps, so a quiet period reads as zero.
function continuous(rows, grain) {
  const known = new Map(rows.map((row) => [String(row.period_start).slice(0, 10), row]))
  const first = utc(rows[0]?.period_start)
  const last = utc(rows.at(-1)?.period_start)
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first) return rows
  const out = []
  for (let at = new Date(first); at.valueOf() <= last && out.length < 400;) {
    const key = at.toISOString().slice(0, 10)
    out.push(known.get(key) ?? { period_start: key, active_users: 0, new_users: 0, partial: false })
    if (grain === 'month') at.setUTCMonth(at.getUTCMonth() + 1)
    else at.setUTCDate(at.getUTCDate() + (grain === 'week' ? 7 : 1))
  }
  return out
}

const legend = (colors) => ({
  type: 'plain', left: 0, top: 0, itemGap: 14, itemWidth: 12, itemHeight: 9, selectedMode: false,
  textStyle: { color: colors.text, fontSize: 12 },
})
const valueAxis = (colors, extra) => ({
  type: 'value', min: 0, minInterval: 1, splitNumber: 4,
  splitLine: { lineStyle: { color: colors.rule } },
  axisLabel: { color: colors.text, fontSize: 11, hideOverlap: true }, ...extra,
})
const timeAxis = (colors, labels, extra) => ({
  type: 'category', data: labels,
  axisLine: { lineStyle: { color: colors.rule } }, axisTick: { show: false },
  axisLabel: { color: colors.text, fontSize: 11, hideOverlap: true }, ...extra,
})
const nameAxis = (colors, names) => ({
  type: 'category', inverse: true, data: names,
  axisLine: { show: false }, axisTick: { show: false },
  axisLabel: { color: colors.text, fontSize: 12, interval: 0, margin: 12, width: GUTTER - 14, overflow: 'break' },
})
// Narrow screens get a smaller gutter. The entry without a query restores it after rotation.
const gutterMedia = (right, wide = {}, narrow = {}) => [
  { query: { maxWidth: 440 }, option: { grid: { left: 104, right: Math.min(right, 86) }, yAxis: { axisLabel: { width: 92, fontSize: 11 } }, ...narrow } },
  { option: { grid: { left: GUTTER, right }, yAxis: { axisLabel: { width: GUTTER - 14, fontSize: 12 } }, ...wide } },
]

function trendChart(rows, grain, colors) {
  const lines = rows.length > 31
  const comeBack = (row) => Math.max(0, num(row.active_users) - num(row.new_users))
  const point = (row, value) => ({ value, ...(row.partial && !lines ? { itemStyle: { opacity: 0.5 } } : {}) })
  return {
    tooltip: {
      trigger: 'axis', renderMode: 'richText', confine: true, axisPointer: { type: lines ? 'line' : 'shadow' },
      formatter: (points) => {
        const row = rows[points?.[0]?.dataIndex]
        if (!row) return ''
        return [
          periodLabel(row, grain), `Active users: ${fmt(num(row.active_users))}`,
          `New: ${fmt(num(row.new_users))}`, `Returning: ${fmt(comeBack(row))}`,
          ...(row.partial ? ['Only part of this period is in the reporting window'] : []),
        ].join('\n')
      },
    },
    legend: legend(colors),
    grid: { left: 8, right: 12, top: 40, bottom: 4, containLabel: true },
    xAxis: timeAxis(colors, rows.map((row) => periodLabel(row, grain)), { boundaryGap: !lines }),
    yAxis: valueAxis(colors),
    series: lines ? [
      {
        name: 'Active users', type: 'line', showSymbol: false, lineStyle: { width: 2.5 }, itemStyle: { color: colors.blue },
        areaStyle: { opacity: 0.1 }, data: rows.map((row) => num(row.active_users)),
      },
      {
        name: 'New users', type: 'line', showSymbol: false, lineStyle: { width: 2 }, itemStyle: { color: colors.teal },
        data: rows.map((row) => num(row.new_users)),
      },
    ] : [
      {
        name: 'Returning users', type: 'bar', stack: 'active', barMaxWidth: 46, itemStyle: { color: colors.blue },
        data: rows.map((row) => point(row, comeBack(row))),
      },
      {
        name: 'New users', type: 'bar', stack: 'active', barMaxWidth: 46, itemStyle: { color: colors.teal },
        data: rows.map((row) => point(row, num(row.new_users))),
        label: {
          show: rows.length <= 14, position: 'top', color: colors.text, fontSize: 12,
          formatter: (item) => fmt(num(rows[item.dataIndex]?.active_users)),
        },
      },
    ],
  }
}

function reachChart(rows, colors, seats) {
  let running = 0
  const reached = rows.map((row) => (running += num(row.new_users)))
  return {
    tooltip: {
      trigger: 'axis', renderMode: 'richText', confine: true,
      formatter: (points) => {
        const i = points?.[0]?.dataIndex
        if (!rows[i]) return ''
        return [
          periodLabel(rows[i], 'day'), `Users reached so far: ${fmt(reached[i])}`,
          `New that day: ${fmt(num(rows[i].new_users))}`,
        ].join('\n')
      },
    },
    legend: legend(colors),
    grid: { left: 8, right: 16, top: 40, bottom: 4, containLabel: true },
    xAxis: timeAxis(colors, rows.map((row) => periodLabel(row, 'day')), { boundaryGap: rows.length < 3 }),
    yAxis: valueAxis(colors, seats ? { max: (extent) => Math.max(extent.max, seats) } : {}),
    series: [{
      name: 'Users reached', type: 'line', step: 'end', symbol: 'circle', symbolSize: 7, showSymbol: rows.length <= 14,
      lineStyle: { width: 2.5 }, itemStyle: { color: colors.blue }, areaStyle: { opacity: 0.1 }, data: reached,
      label: {
        show: rows.length <= 14, position: 'top', color: colors.text, fontSize: 12, formatter: (item) => fmt(item.value),
      },
      markLine: seats ? {
        silent: true, symbol: 'none', animation: false,
        lineStyle: { type: 'dashed', color: colors.slate, width: 1.5 },
        label: { formatter: `${fmt(seats)} purchased seats`, position: 'insideEndTop', color: colors.text, fontSize: 11 },
        data: [{ yAxis: seats }],
      } : undefined,
    }],
  }
}

// Ranked horizontal bars. Each row is { name, value, color?, note? }; `whole` sets the full width.
// Values are printed at the bar ends, so the value axis is not drawn.
function rankChart(rows, colors, whole, label) {
  return {
    tooltip: {
      trigger: 'axis', renderMode: 'richText', confine: true, axisPointer: { type: 'shadow' },
      formatter: (points) => {
        const row = rows[points?.[0]?.dataIndex]
        return row ? [row.name, label(row), ...(row.note ? [row.note] : [])].join('\n') : ''
      },
    },
    grid: { left: GUTTER, right: 104, top: 10, bottom: 10 },
    xAxis: { type: 'value', min: 0, max: Math.max(whole, 1), show: false },
    yAxis: nameAxis(colors, rows.map((row) => row.name)),
    series: [{
      type: 'bar', barMaxWidth: 26, showBackground: true, backgroundStyle: { color: colors.track },
      data: rows.map((row) => ({ value: row.value, itemStyle: { color: row.color || colors.blue } })),
      label: { show: true, position: 'right', color: colors.text, fontSize: 12, formatter: (item) => label(rows[item.dataIndex]) },
    }],
    media: gutterMedia(104),
  }
}

function departmentChart(rows, colors) {
  const bar = { type: 'bar', stack: 'seats', barMaxWidth: 22 }
  return {
    tooltip: {
      trigger: 'axis', renderMode: 'richText', confine: true, axisPointer: { type: 'shadow' },
      formatter: (points) => {
        const row = rows[points?.[0]?.dataIndex]
        if (!row) return ''
        return [
          row.department, `Seats: ${fmt(row.seats)}`, `Active: ${fmt(row.live)} (${share(row.live, row.seats)})`,
          `Assigned, not active: ${fmt(row.idle)}`, `Not assigned: ${fmt(row.open)}`,
        ].join('\n')
      },
    },
    legend: legend(colors),
    grid: { left: GUTTER, right: 104, top: 40, bottom: 10 },
    xAxis: { type: 'value', min: 0, show: false },
    yAxis: nameAxis(colors, rows.map((row) => row.department)),
    series: [
      { ...bar, name: 'Active', itemStyle: { color: colors.blue }, data: rows.map((row) => row.live) },
      { ...bar, name: 'Assigned, not active', itemStyle: { color: colors.soft }, data: rows.map((row) => row.idle) },
      {
        ...bar, name: 'Not assigned', itemStyle: { color: colors.grey }, data: rows.map((row) => row.open),
        label: {
          show: true, position: 'right', color: colors.text, fontSize: 12,
          formatter: (item) => `${fmt(rows[item.dataIndex].live)} of ${fmt(rows[item.dataIndex].seats)} active`,
        },
      },
    ],
    media: gutterMedia(104, { legend: { itemGap: 14, textStyle: { fontSize: 12 } } }, { legend: { itemGap: 8, textStyle: { fontSize: 11 } } }),
  }
}

function Rate({ part, whole }) {
  return whole > 0 ? <>{share(part, whole)} <span>{fmt(part)} of {fmt(whole)}</span></> : '—'
}

export default function AdoptionTab({ data, days, isDark, onNavigate }) {
  const [grain, setGrain] = useState('day')
  const totals = data?.totals || {}
  const seats = data?.seats || {}
  const trend = data?.trend?.[grain] || EMPTY
  const daily = data?.trend?.day || EMPTY
  const departments = data?.departments || EMPTY
  const retention = data?.retention || EMPTY
  const frequency = data?.frequency || EMPTY
  const groups = data?.concentration?.groups || EMPTY
  const requests = num(data?.concentration?.total_events)
  const hasDirectory = data?.has_department_directory === true && num(seats.purchased) > 0

  const active = num(totals.total_users)
  const service = num(totals.service_accounts)
  const returning = num(totals.returning_users)
  const purchased = num(seats.purchased)
  const assigned = num(seats.assigned)
  const assignedActive = num(seats.assigned_active)
  const assignedReturning = departments.reduce((sum, d) => sum + num(d.returning), 0)
  const outside = num(seats.unassigned_active)
  const averageDays = Number(data?.avg_active_days)
  const broad = num(data?.broad_users)
  const colors = useMemo(() => palette(isDark), [isDark])

  const rows = useMemo(() => continuous(trend, grain), [trend, grain])
  const reachDays = useMemo(() => continuous(daily, 'day'), [daily])
  const [unit, units] = UNIT[grain]
  const peak = rows.reduce((most, row) => Math.max(most, num(row.active_users)), 0)
  const peaks = rows.filter((row) => num(row.active_users) === peak)
  const trendOption = useMemo(() => trendChart(rows, grain, colors), [rows, grain, colors])

  // A seat line far above the curve would flatten it, so it is drawn only when the two are comparable.
  const seatLine = hasDirectory && active >= purchased / 4 ? purchased : 0
  const reachOption = useMemo(() => reachChart(reachDays, colors, seatLine), [reachDays, colors, seatLine])

  const users = (row) => `${fmt(row.value)} · ${share(row.value, active)}`
  const capabilities = useMemo(() => [
    { name: 'Assistant chat', inline: 'assistant chat', value: num(totals.assistant_users), note: 'Chat with the assistant or an agent' },
    { name: 'Answers', inline: 'answers', value: num(totals.answer_users), note: 'Answers generated from a query' },
    { name: 'Search', inline: 'search', value: num(totals.search_users), note: 'Search across connected data' },
    { name: 'NotebookLM', inline: 'NotebookLM', value: num(totals.notebooklm_users), note: 'Any NotebookLM activity', color: colors.teal },
    { name: 'Other requests', value: num(totals.other_users), note: 'Feedback, files, settings and other requests', color: colors.slate },
  ], [totals, colors])
  const capabilityOption = useMemo(() => rankChart(capabilities, colors, active, users), [capabilities, colors, active])
  // Name every capability that shares the lead, so a tie is not reported as one winner.
  const widest = Math.max(...capabilities.slice(0, 4).map((row) => row.value))
  const leaders = capabilities.slice(0, 4).filter((row) => row.value === widest)
  const leadNames = listFormat.format(leaders.map((row, i) => i ? row.inline : row.name))

  const tiers = useMemo(() => frequency.map((row) => ({
    name: TIERS[row.tier] || String(row.tier), value: num(row.users),
    color: row.tier === '1' ? colors.soft : colors.blue,
  })), [frequency, colors])
  const tierOption = useMemo(() => rankChart(tiers, colors, active, users), [tiers, colors, active])

  const steps = useMemo(() => hasDirectory ? [
    { name: 'Seats purchased', value: purchased, color: colors.soft, note: 'Seats allocated to departments' },
    { name: 'Seats assigned', value: assigned, color: colors.soft, note: `${share(assigned, purchased)} of purchased seats` },
    { name: 'Active users', value: assignedActive, note: `${share(assignedActive, assigned)} of assigned seats` },
    { name: 'Active on 2 or more days', value: assignedReturning, note: `${share(assignedReturning, assignedActive)} of active users` },
  ] : [
    { name: 'Active users', value: active, note: `Last ${days} days` },
    { name: 'Active on 2 or more days', value: returning, note: `${share(returning, active)} of active users` },
  ], [hasDirectory, purchased, assigned, assignedActive, assignedReturning, active, returning, days, colors])
  const base = hasDirectory ? purchased : active
  const stepOption = useMemo(
    () => rankChart(steps, colors, base, (row) => `${fmt(row.value)} · ${share(row.value, base)}`), [steps, colors, base])

  const ranked = useMemo(() => [
    ['top', (n) => n === 1 ? 'Most active user' : `${fmt(n)} most active users`, colors.blue],
    ['middle', (n) => n === 1 ? 'Next user' : `Next ${fmt(n)} users`, colors.soft],
    ['rest', (n) => n === 1 ? 'Remaining user' : `Remaining ${fmt(n)} users`, colors.grey],
  ].map(([id, name, color]) => {
    const group = groups.find((row) => row.group === id) || {}
    return {
      name: name(num(group.users)), users: num(group.users), events: num(group.events), color,
      value: requests ? Math.round(1000 * num(group.events) / requests) / 10 : 0,
      note: `${share(num(group.users), active)} of active users`,
    }
  }).filter((row) => row.users > 0), [groups, requests, active, colors])
  const rankedOption = useMemo(() => {
    const option = rankChart(ranked, colors, 100, (row) => `${row.value}% · ${fmt(row.events)}`)
    return option
  }, [ranked, colors])
  const top = ranked[0]

  const teams = useMemo(() => departments.slice(0, 12).map((d) => {
    const total = Math.max(num(d.seats), num(d.assigned))
    const live = Math.min(num(d.active), total)
    const idle = Math.max(0, Math.min(num(d.assigned), total) - live)
    return { department: d.department || 'Unassigned', seats: total, live, idle, open: Math.max(0, total - live - idle) }
  }), [departments])
  const teamOption = useMemo(() => departmentChart(teams, colors), [teams, colors])
  // Compare seat use as fractions without rounding, and report ties as ties.
  const fuller = (a, b) => a.live * b.seats - b.live * a.seats
  const fullest = teams.filter((row) => row.seats).reduce((best, row) => !best || fuller(row, best) > 0 ? row : best, null)
  const fullTeams = fullest && fullest.live > 0 ? teams.filter((row) => row.seats && fuller(row, fullest) === 0) : EMPTY

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          title="Active users"
          value={fmt(active)}
          subtitle={`${hasDirectory ? `${share(assignedActive, purchased)} of ${fmt(purchased)} purchased seats` : `At least one successful request in the last ${days} days`}${service ? ` · ${plural(service, 'service account', 'service accounts')}` : ''}`}
        />
        <KpiCard
          title="Seats assigned"
          value={hasDirectory ? <>{fmt(assigned)}<small>of {fmt(purchased)} purchased</small></> : '—'}
          subtitle={!hasDirectory ? 'Add a department directory to compare use with seats'
            : assigned > assignedActive ? `${plural(assigned - assignedActive, 'assigned seat', 'assigned seats')} had no activity`
            : assigned ? `Every assigned seat was active · ${fmt(Math.max(0, purchased - assigned))} not assigned` : 'No seats are assigned yet'}
        />
        <KpiCard
          title="Active on 2 or more days"
          value={fmt(returning)}
          subtitle={active ? `${share(returning, active)} of active users came back on another day` : 'No active users in this period'}
        />
        <KpiCard
          title="Active days per user"
          value={active && Number.isFinite(averageDays) ? averageDays.toFixed(1) : '—'}
          subtitle={active ? `Average over the last ${days} days · ${plural(daily.length, 'day', 'days')} had activity` : 'No active users in this period'}
        />
      </div>

      <Band id="band-reach" title="Reach" question="How many people use it, and is that growing?">
        <EChartCard
          title={!peak ? `Active users per ${unit}`
            : peaks.length === 1 ? `Active users peaked at ${fmt(peak)} ${grain === 'day' ? 'on' : 'in'} ${periodLabel(peaks[0], grain)}`
            : `Active users reached ${fmt(peak)} ${grain === 'day' ? 'on' : 'in'} ${plural(peaks.length, unit, units)}`}
          subtitle={`New users had their first activity of the period in that ${unit}.${grain === 'week' ? ' Weeks run Monday to Sunday.' : ''}`}
          rightSlot={(
            <div className="switch" role="group" aria-label="Group active users by">
              {GRAINS.map(([id, name]) => (
                <button key={id} id={`grain-${id}`} type="button" aria-pressed={grain === id} onClick={() => setGrain(id)}>{name}</button>
              ))}
            </div>
          )}
          emptyMessage={!rows.length ? 'No active users recorded in this period. Try a longer date range.' : null}
          option={trendOption}
          height={CHART}
          isDark={isDark}
          footnote={rows.some((row) => row.partial)
            ? `Lighter bars are ${units} that the last ${days} days only partly cover, so they are not full counts.`
            : `Distinct users with at least one successful request per ${unit}.`}
        />
        <EChartCard
          title={!active ? 'Users reached over time'
            : hasDirectory ? `Reach grew to ${fmt(active)} users against ${fmt(purchased)} purchased seats`
            : `Reach grew to ${plural(active, 'user', 'users')} in the last ${days} days`}
          subtitle="Running total of users from their first active day in the period."
          emptyMessage={!reachDays.length ? 'No active users recorded in this period. Try a longer date range.' : null}
          option={reachOption}
          height={CHART}
          isDark={isDark}
          footnote={seatLine ? 'The dashed line marks purchased seats.'
            : hasDirectory ? `Purchased seats (${fmt(purchased)}) are above the scale of this chart.`
            : 'Add a department directory to compare reach with seats.'}
        />
      </Band>

      <Band id="band-depth" title="Depth of use" question="What do people use, and how often do they come back?">
        <EChartCard
          title={!active ? 'Users by capability'
            : leaders.length === 1 ? `${leadNames} reached ${share(widest, active)} of active users`
            : `${leadNames} each reached ${share(widest, active)} of active users`}
          subtitle="A user counts once for each capability used, so bars can add up to more than the total."
          emptyMessage={!active ? 'No active users recorded in this period.' : null}
          option={capabilityOption}
          height={CHART}
          isDark={isDark}
          footnote={`${fmt(broad)} of ${plural(active, 'user', 'users')} used three or more of chat, answers, search and NotebookLM.`}
        />
        <EChartCard
          title={active ? `${share(returning, active)} of users were active on more than one day` : 'Users by days active'}
          subtitle={`Users grouped by the number of days with activity in the last ${days} days.`}
          emptyMessage={!active || !tiers.length ? 'No active users recorded in this period.' : null}
          option={tierOption}
          height={CHART}
          isDark={isDark}
          footnote="A short reporting period limits how many days a user can be active."
        />
      </Band>

      <Band id="band-seats" title="Seats and concentration" question="Are purchased seats in use, and is activity spread across users?">
        <EChartCard
          title={hasDirectory
            ? `${share(assignedReturning, purchased)} of purchased seats were used on 2 or more days`
            : 'From first use to repeat use'}
          subtitle="Each step counts the accounts that remain from the step before."
          emptyMessage={!base ? 'No seats or active users recorded in this period.' : null}
          option={stepOption}
          height={CHART}
          isDark={isDark}
          footnote={outside > 0
            ? `${plural(outside, 'active user is', 'active users are')} not in the department directory and not counted against seats.`
            : hasDirectory ? 'Seat counts come from the department directory.' : 'Seat steps appear once a department directory is added.'}
        />
        <EChartCard
          title={top && requests
            ? `${top.users === 1 ? 'The most active user' : `The ${top.name}`} made ${top.value}% of requests`
            : 'Share of requests by user group'}
          subtitle="Active users ranked by successful requests in both products."
          emptyMessage={!requests || !ranked.length ? 'No requests recorded in this period.' : null}
          option={rankedOption}
          height={CHART}
          isDark={isDark}
          footnote={`${fmt(requests)} successful requests from ${plural(active, 'user', 'users')}. Bars show each group’s share and count.`}
        />
      </Band>

      <Band id="band-teams" title="Teams and retention" question="Which teams use their seats, and do users stay?">
        <EChartCard
          title={!fullTeams.length ? 'Seat use by department'
            : fullTeams.length === 1 ? `${fullest.department} used ${share(fullest.live, fullest.seats)} of its seats, the highest share`
            : fullTeams.length === teams.length ? `Every department used ${share(fullest.live, fullest.seats)} of its seats`
            : `${fmt(fullTeams.length)} departments used ${share(fullest.live, fullest.seats)} of their seats, the highest share`}
          subtitle={departments.length > teams.length ? `The ${teams.length} largest of ${fmt(departments.length)} departments by seats.` : 'Seats in each department, by current use.'}
          emptyMessage={!teams.length ? 'A department directory with seat allocations is needed to compare teams.' : null}
          option={teamOption}
          height={Math.max(CHART, teams.length * 34 + 60)}
          isDark={isDark}
          footnote={(
            <button type="button" id="adoption-accounts" className="text-action" onClick={() => onNavigate('users')}>
              Review each account <ArrowRight size={15} aria-hidden="true"/>
            </button>
          )}
        />
        <section className="paper" aria-labelledby="retention-title">
          <h3 id="retention-title" className="panel-heading">Retention, growth and churn</h3>
          <p className="panel-note">Each period is compared with the same number of days before it.</p>
          <div className="overflow-x-auto">
            <table className="rate-table" aria-labelledby="retention-title">
              <thead>
                <tr>
                  <th scope="col">Period</th><th scope="col">Active now</th><th scope="col">Active before</th>
                  <th scope="col">Retention</th><th scope="col">Growth</th><th scope="col">Churn</th>
                </tr>
              </thead>
              <tbody>
                {retention.map((row) => {
                  const now = num(row.current_users)
                  const before = num(row.previous_users)
                  const change = before ? Math.round(1000 * (now - before) / before) / 10 : null
                  return (
                    <tr key={row.window_days}>
                      <th scope="row">Last {row.window_days} days</th>
                      <td>{fmt(now)}</td>
                      <td>{fmt(before)}</td>
                      <td><Rate part={num(row.returned_users)} whole={before}/></td>
                      <td>{change == null ? '—' : `${change > 0 ? '+' : ''}${change}%`}</td>
                      <td><Rate part={num(row.churned_users)} whole={before}/></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="figure-note">
            {retention.every((row) => !num(row.previous_users)) && 'Rates appear once there is activity in the earlier period to compare with. '}
            Retention is the share of earlier users who were active again. Churn is the share who were not.
          </div>
        </section>
      </Band>

      <p className="source-note">
        Active users, retention, growth, churn and seats use the same definitions as the Adoption tab of Analytics in Gemini Enterprise.
        Everything here is counted from audit logs, where a user is active after at least one successful request, so totals can differ
        slightly from the console.
      </p>
    </div>
  )
}
