import React, { useMemo } from 'react'
import EChartCard, { Band } from './EChartCard.jsx'
import KpiCard from './KpiCard.jsx'

const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const fmtNum = (n) => n == null ? '—' : numberFormat.format(n)
const fmtAvg = (n) => n == null ? '—' : Number(n).toFixed(1)
const maskEmails = (text) => String(text ?? '').replace(/\S+/g, (word) => word.includes('@') ? '[email hidden]' : word)

const EMPTY = []
const compactFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
// Missing or malformed counts become zero, so an older server cannot break the page.
const num = (value) => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : 0
}
const sumOf = (rows, key) => rows.reduce((sum, row) => sum + num(row?.[key]), 0)
const fmtShare = (part, whole) => whole > 0 ? `${(100 * part / whole).toFixed(1)}%` : '—'
const plural = (n, one, many) => n === 1 ? one : many

const actionNames = new Map([
  ['StreamAssist', 'Streaming chat'], ['Assist', 'Chat'], ['AnswerQuery', 'Answer a query'],
  ['GenerateGroundedContent', 'Generate grounded content'], ['WriteUserEvent', 'Record a user event'],
  ['CoscientistRunCompletion', 'Co-Scientist run'], ['SetIamPolicy', 'Change access'],
  ['GetNotebook', 'Open a notebook'], ['CreateNotebook', 'Create a notebook'],
  ['BatchDeleteNotebooks', 'Delete notebooks'], ['InteractSources', 'Ask about sources'],
  ['BatchCreateSources', 'Add sources'], ['UploadSourceFile', 'Upload a source'],
  ['GenerateFreeFormStreamed', 'Generate a response'], ['ShareNotebook', 'Share a notebook'],
  ['DeleteNotebook', 'Delete a notebook'], ['AddContextFile', 'Add a context file'],
  ['UploadSessionFile', 'Upload a chat file'], ['UpdateDataConnector', 'Update a connector'],
  ['CreateEngine', 'Create an app'], ['UpdateEngine', 'Update an app'], ['UpdateProject', 'Update a project'],
  ['CreateAgentRequest', 'Request a new agent'], ['CreateAgent', 'Create an agent'],
  ['UpdateAgent', 'Update an agent'], ['DeleteAgent', 'Delete an agent'],
])

function actionName(method) {
  if (!method) return 'Not reported'
  return actionNames.get(method) ?? String(method).replace(/([a-z])([A-Z])/g, '$1 $2')
}

const dayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const dateFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })

function dateLabel(value, formatter) {
  const date = Date.parse(value)
  return Number.isFinite(date) ? formatter.format(date) : '—'
}

function palette(isDark) {
  return {
    blue: isDark ? '#82adff' : '#2359c4',
    teal: isDark ? '#55cdc1' : '#087f78',
    rust: isDark ? '#f7a580' : '#b54e29',
    slate: isDark ? '#a2b4c9' : '#73879f',
    grey: isDark ? '#4c5a70' : '#c5d1df',
    text: isDark ? '#cbd5e1' : '#475569',
    rule: isDark ? '#333d4e' : '#e2e8f0',
  }
}

// A single count scale keeps every series comparable, even for one-day windows.
// The line is optional: two or three dates joined by a line read as a trend.
// Bars stack unless `stacked` is false, which draws them side by side per date.
function dailyChart(rows, colors, bars, line, stacked = true) {
  const axisLabel = { color: colors.text, fontSize: 11, hideOverlap: true }
  const legendEntries = bars.length + (line ? 1 : 0)
  return {
    tooltip: { trigger: 'axis', renderMode: 'richText', confine: true, ...(line ? {} : { axisPointer: { type: 'shadow' } }) },
    legend: {
      type: 'plain', left: 0, right: 0, top: 0, itemGap: 10, itemWidth: 15, itemHeight: 9,
      pageTextStyle: { color: colors.text }, pageIconColor: colors.text,
      textStyle: { color: colors.text, fontSize: 12 },
    },
    grid: { left: 8, right: 12, top: 44, bottom: 4, containLabel: true },
    // A short legend wraps to two rows at most on a phone; a longer one needs more room.
    media: [{ query: { maxWidth: 610 }, option: { grid: { top: legendEntries > 2 ? 90 : 56 }, legend: { textStyle: { fontSize: 11 } } } }],
    xAxis: {
      type: 'category', data: rows.map((row) => dateLabel(row.date, dayFormat)),
      axisLine: { lineStyle: { color: colors.rule } }, axisTick: { show: false }, axisLabel,
    },
    yAxis: {
      type: 'value', min: 0, minInterval: 1, splitNumber: 4, axisLabel,
      splitLine: { lineStyle: { color: colors.rule } },
    },
    series: [
      ...bars.map(({ name, color, value }) => ({
        name, type: 'bar', barMaxWidth: 36, itemStyle: { color }, data: rows.map(value),
        ...(stacked ? { stack: 'daily' } : {
          barGap: '10%',
          // Counts on the bars save a hover when there are only a few dates.
          label: {
            show: rows.length <= 4, position: 'top', color: colors.text, fontSize: 11,
            formatter: (point) => fmtNum(point.value),
          },
          labelLayout: { hideOverlap: true },
        }),
      })),
      ...(line ? [{
        name: line.name, type: 'line', symbol: 'circle', symbolSize: 6,
        showSymbol: rows.length <= 14, lineStyle: { width: 2.5 },
        itemStyle: { color: line.color }, data: rows.map(line.value),
      }] : []),
    ],
  }
}

// One row per action and product. Errors stack last, so the product segment shows calls without errors.
function activityChart(rows, colors) {
  const productOf = (row) => row.product || 'Unspecified'
  const bar = { type: 'bar', stack: 'calls', barMaxWidth: 19 }
  const series = Array.from(new Set(rows.map(productOf))).map((name) => ({
    ...bar, name,
    itemStyle: { color: name === 'NotebookLM' ? colors.teal : name === 'Gemini Enterprise' ? colors.blue : colors.slate },
    data: rows.map((row) => productOf(row) === name ? num(row.calls) : null),
  }))
  if (rows.some((row) => num(row.error_calls) > 0)) {
    series.push({ ...bar, name: 'Errors', itemStyle: { color: colors.rust }, data: rows.map((row) => num(row.error_calls)) })
  }
  const named = series.map((item) => item.name)
  // An empty last segment carries the row total, so small bars stay readable beside a large one.
  series.push({
    ...bar, name: 'Total', silent: true, data: rows.map(() => 0),
    label: {
      show: true, position: 'right', color: colors.text, fontSize: 12,
      formatter: (point) => fmtNum(num(rows[point.dataIndex]?.calls) + num(rows[point.dataIndex]?.error_calls)),
    },
  })
  return {
    tooltip: {
      trigger: 'axis', renderMode: 'richText', confine: true, axisPointer: { type: 'shadow' },
      formatter: (points) => {
        const row = rows[points?.[0]?.dataIndex]
        if (!row) return ''
        return [
          productOf(row), row.method || 'Not reported', `Without errors: ${fmtNum(num(row.calls))}`,
          `Errors: ${fmtNum(num(row.error_calls))}`, `Identified accounts: ${fmtNum(num(row.unique_users))}`,
        ].join('\n')
      },
    },
    legend: {
      type: 'plain', left: 0, right: 0, top: 0, itemGap: 10, itemWidth: 12, itemHeight: 8, data: named,
      textStyle: { color: colors.text, fontSize: 12 },
    },
    grid: { left: 4, right: 64, top: 42, bottom: 6, containLabel: true },
    xAxis: {
      type: 'value', min: 0, minInterval: 1, splitNumber: 5,
      splitLine: { lineStyle: { color: colors.rule } },
      axisLabel: { color: colors.text, fontSize: 11, hideOverlap: true, formatter: (value) => compactFormat.format(value) },
    },
    yAxis: {
      type: 'category', inverse: true, data: rows.map((row) => actionName(row.method)),
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { color: colors.text, interval: 0, width: 165, overflow: 'truncate', fontSize: 12 },
    },
    series,
    // The entry without a query restores the wide layout when a narrow screen is rotated.
    media: [
      {
        query: { maxWidth: 480 },
        option: {
          legend: { itemGap: 8, textStyle: { fontSize: 11 } }, grid: { top: 54, left: 6 },
          yAxis: { axisLabel: { width: 110, fontSize: 11 } },
        },
      },
      {
        option: {
          legend: { itemGap: 10, textStyle: { fontSize: 12 } }, grid: { top: 42, left: 4 },
          yAxis: { axisLabel: { width: 165, fontSize: 12 } },
        },
      },
    ],
  }
}

function reasonLabel(reason) {
  if (typeof reason !== 'string' || !/^[A-Za-z0-9_ -]{1,100}$/.test(reason)) return 'Unspecified'
  if (reason === 'NON_ANSWER_SEEKING_QUERY_IGNORED') return 'Not a question'
  if (reason === 'OUT_OF_DOMAIN_QUERY_IGNORED') return 'Outside the topic'
  if (reason === 'INCOMPREHENSIVE') return 'Incomplete answer'
  const words = reason.replaceAll('_', ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function QualityTab({ data, isDark }) {
  const daily = Array.isArray(data?.sentiment_daily) ? data.sentiment_daily : EMPTY
  const gaps = data?.knowledge_gaps || []
  const activity = useMemo(() => Array.isArray(data?.methods) ? data.methods.filter(Boolean) : EMPTY, [data?.methods])
  const positives = sumOf(daily, 'likes')
  const negatives = sumOf(daily, 'dislikes')
  const skipped = sumOf(daily, 'skipped')
  const delivered = sumOf(daily, 'succeeded')
  const requests = delivered + skipped + sumOf(daily, 'failed') + sumOf(daily, 'answer_errors')
  const withSources = sumOf(daily, 'with_sources')
  const searches = sumOf(daily, 'searches')
  const ratings = positives + negatives
  const repeated = gaps.filter((row) => Number(row.negative_feedback) >= 2).length
  const calls = sumOf(activity, 'calls')
  const errors = sumOf(activity, 'error_calls')
  // An older server omits these two counts. Show them as unavailable, not as zero.
  const hasSources = !daily.length || daily.some((row) => row?.with_sources != null)
  const hasSearches = !daily.length || daily.some((row) => row?.searches != null)

  const usageOption = useMemo(() => {
    const colors = palette(isDark)
    return dailyChart(daily, colors, [
      { name: 'Answers delivered', color: colors.blue, value: (r) => num(r.succeeded) },
      ...(hasSearches ? [{ name: 'Search requests', color: colors.teal, value: (r) => num(r.searches) }] : []),
    ], null, false)
  }, [daily, isDark, hasSearches])

  const sentimentOption = useMemo(() => {
    const colors = palette(isDark)
    return dailyChart(daily, colors, [
      { name: 'Positive ratings', color: colors.teal, value: (r) => num(r.likes) },
      { name: 'Negative ratings', color: colors.rust, value: (r) => num(r.dislikes) },
    ], null)
  }, [daily, isDark])

  // The paired charts share one height, so each shows its leading rows.
  const actions = useMemo(() => activity.slice(0, 8), [activity])
  const activityOption = useMemo(() => activityChart(actions, palette(isDark)), [actions, isDark])

  const reasons = useMemo(() => [
    ...(data?.dislike_reasons || []).map((row) => ({ ...row, source: 'Feedback' })),
    ...(data?.skipped_breakdown || []).map((row) => ({ ...row, source: 'Skip' })),
  ].sort((a, b) => b.count - a.count).slice(0, 5), [data])

  const diagnosticsOption = useMemo(() => {
    const colors = palette(isDark)
    return {
      tooltip: { trigger: 'axis', renderMode: 'richText', confine: true, axisPointer: { type: 'shadow' } },
      grid: { left: 12, right: 56, top: 4, bottom: 0, containLabel: true },
      xAxis: {
        type: 'value', min: 0, minInterval: 1, splitNumber: 4,
        splitLine: { lineStyle: { color: colors.rule } },
        axisLabel: { color: colors.text, fontSize: 11, hideOverlap: true },
      },
      yAxis: {
        type: 'category', inverse: true,
        data: reasons.map((row) => `${row.source} · ${reasonLabel(row.reason)}`),
        axisTick: { show: false }, axisLine: { show: false },
        axisLabel: { color: colors.text, fontSize: 12, interval: 0, width: 200, overflow: 'break', lineHeight: 15 },
      },
      series: [{
        name: 'Mentions', type: 'bar', barMaxWidth: 18,
        label: { show: true, position: 'right', color: colors.text, formatter: (point) => fmtNum(point.value) },
        data: reasons.map((row) => ({
          value: Number(row.count), itemStyle: { color: row.source === 'Feedback' ? colors.rust : colors.blue },
        })),
      }],
      media: [{
        query: { maxWidth: 560 },
        option: { yAxis: { axisLabel: { width: 124, fontSize: 11 } }, grid: { right: 36 } },
      }],
    }
  }, [reasons, isDark])

  const top = reasons[0]
  const reasonTitle = top
    ? `${top.source === 'Feedback' ? 'Negative feedback' : 'System skip reasons'}: “${reasonLabel(top.reason)}” appeared ${Number(top.count) === 1 ? 'once' : `${fmtNum(top.count)} times`}`
    : 'Reasons for negative ratings and skipped answers'

  const skippedNote = skipped
    ? `The system marked ${fmtNum(skipped)} ${plural(skipped, 'answer', 'answers')} as skipped. These do not count as negative ratings.`
    : 'The system marked no answers as skipped.'

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          title="Answers delivered"
          value={fmtNum(delivered)}
          subtitle={requests
            ? `${fmtNum(delivered)} of ${fmtNum(requests)} answer ${plural(requests, 'request', 'requests')} completed (${fmtShare(delivered, requests)})`
            : 'No answer requests in this period'}
        />
        <KpiCard
          title="Answers with sources"
          value={hasSources ? fmtShare(withSources, delivered) : '—'}
          subtitle={!delivered ? 'No answers delivered in this period'
            : hasSources ? `${fmtNum(withSources)} of ${fmtNum(delivered)} delivered ${plural(delivered, 'answer', 'answers')}`
              : 'Source counts are not available'}
        />
        <KpiCard
          title="Search requests"
          value={hasSearches ? fmtNum(searches) : '—'}
          subtitle={hasSearches ? 'Includes retrievals triggered by answers' : 'Search counts are not available'}
        />
        <KpiCard
          title="Positive ratings"
          value={fmtShare(positives, ratings)}
          subtitle={ratings
            ? `${fmtNum(positives)} of ${fmtNum(ratings)} ${plural(ratings, 'rating', 'ratings')}`
            : 'No ratings submitted in this period'}
        />
      </div>

      <Band id="band-usage" title="Usage" question="How much is it used, and for what?">
        <EChartCard
          title="Answers and search requests by day"
          subtitle="Counts per UTC date."
          emptyMessage={!delivered && !searches ? 'No answers or search requests in this period. Try a longer date range.' : null}
          option={usageOption}
          height={290}
          isDark={isDark}
          footnote={hasSearches
            ? 'Search requests include retrievals triggered by answers, so do not add the two together.'
            : 'Search request counts are not available.'}
        />
        <EChartCard
          title="Activity by type"
          subtitle={`${calls + errors > 0
            ? `${fmtNum(errors)} of ${fmtNum(calls + errors)} calls (${fmtShare(errors, calls + errors)}) returned an error.`
            : 'Recorded activity across Gemini Enterprise and NotebookLM.'}${activity.length > actions.length ? ` The ${actions.length} most frequent of ${fmtNum(activity.length)} actions.` : ''}`}
          emptyMessage={!activity.length ? 'No activity recorded for this period.' : null}
          option={activityOption}
          height={290}
          isDark={isDark}
          footnote="Coloured bars exclude errors. The number is every call, including errors. Activity review lists each one."
        />
      </Band>

      <Band id="band-quality" title="Answer quality" question="How do people rate answers, and where do they fall short?">
        <EChartCard
          title="Ratings by day"
          subtitle={ratings ? `${fmtNum(positives)} positive and ${fmtNum(negatives)} negative ${plural(ratings, 'rating', 'ratings')}.` : null}
          emptyMessage={!ratings ? 'No ratings were submitted in this period. Try a longer date range.' : null}
          option={sentimentOption}
          height={290}
          isDark={isDark}
          footnote={skippedNote}
        />
        <EChartCard
          title={reasonTitle}
          subtitle="Reasons given with negative ratings, and reasons the system skipped an answer."
          emptyMessage={!top ? 'No reasons were recorded for this period.' : null}
          option={diagnosticsOption}
          height={290}
          isDark={isDark}
          footnote="Each reason counts separately, and one rating can carry several. The five most frequent are shown."
        />
      </Band>

      <section aria-labelledby="feedback-table-title" className="paper !p-0 overflow-hidden">
        <div className="p-[var(--space)] border-b border-[var(--rule)]">
          <h3 id="feedback-table-title" className="panel-heading">
            {gaps.length === 0 ? 'Prompts and comments for review' : repeated
              ? `Entries with at least two negative ratings: ${fmtNum(repeated)} of ${fmtNum(gaps.length)} shown`
              : 'No repeated negative ratings among the entries shown'}
          </h3>
          <p className="panel-note">
            Up to 15 entries by number of skips or negative ratings. Identical prompts are grouped together, using the feedback comment when the prompt is missing.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table aria-labelledby="feedback-table-title" className="w-full text-sm text-left">
            <thead className="bg-zinc-100 dark:bg-zinc-900 text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
              <tr>
                <th className="px-5 py-3">Prompt or comment</th>
                <th className="px-4 py-3 text-right">Events</th>
                <th className="px-4 py-3 text-right">Distinct accounts</th>
                <th className="px-4 py-3 text-right">Skipped</th>
                <th className="px-4 py-3 text-right">Negative ratings</th>
                <th className="px-4 py-3 text-right">Last seen</th>
              </tr>
            </thead>
            <tbody>
              {gaps.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-zinc-500 dark:text-zinc-400">
                    No prompt or comment was available for a skip or negative rating in this period.
                  </td>
                </tr>
              ) : gaps.map((g, idx) => (
                <tr key={idx} className="border-b border-zinc-100 dark:border-zinc-800/80 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors tabular-nums">
                  <td className="px-5 py-3 text-zinc-900 dark:text-zinc-100 min-w-[220px] max-w-xl [overflow-wrap:anywhere]">
                    {maskEmails(g.query)}
                  </td>
                  <td className="px-4 py-3 text-right">{fmtNum(g.occurrences)}</td>
                  <td className="px-4 py-3 text-right">{fmtNum(g.unique_users)}</td>
                  <td className="px-4 py-3 text-right">{fmtNum(g.skipped_count)}</td>
                  <td className="px-4 py-3 text-right font-semibold">{fmtNum(g.negative_feedback)}</td>
                  <td className="px-4 py-3 text-right text-xs whitespace-nowrap text-zinc-600 dark:text-zinc-400">
                    {dateLabel(g.last_seen, dateFormat)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

export function NotebookLMTab({ data, isDark }) {
  const s = data?.summary || {}
  const daily = data?.daily || []
  const notebooks = data?.top_notebooks || []
  const identified = notebooks.filter((nb) => nb.notebook_id && nb.notebook_id !== 'unknown')
  const multiUser = identified.filter((nb) => Number(nb.unique_users) > 1).length

  const nlmDailyOption = useMemo(() => {
    const colors = palette(isDark)
    return dailyChart(daily, colors, [
      { name: 'Synthesis questions', color: colors.blue, value: (r) => Number(r.queries || 0) },
      { name: 'Source additions', color: colors.teal, value: (r) => Number(r.source_uploads || 0) },
      { name: 'Creation and sharing', color: colors.slate, value: (r) => Number(r.collab_actions || 0) },
      {
        name: 'Other events', color: colors.grey,
        value: (r) => Math.max(0, (r.total_events || 0) - (r.queries || 0) - (r.source_uploads || 0) - (r.collab_actions || 0)),
      },
    ], { name: 'Active accounts', color: colors.rust, value: (r) => Number(r.dau || 0) })
  }, [daily, isDark])

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          title="Active accounts"
          value={fmtNum(s.active_users)}
          subtitle="Distinct accounts with at least one successful event"
        />
        <KpiCard
          title="Notebooks created"
          value={fmtNum(s.notebooks_created)}
          subtitle={`${fmtNum(s.notebooks_shared)} share ${Number(s.notebooks_shared) === 1 ? 'event' : 'events'} across all notebooks`}
        />
        <KpiCard
          title="Source additions"
          value={fmtNum(s.sources_uploaded)}
          subtitle="Each file upload or batch import counts once"
        />
        <KpiCard
          title="Average citations"
          value={fmtAvg(s.avg_citations)}
          subtitle={s.avg_citations == null ? 'No events with citations recorded' : 'Per event with at least one citation'}
        />
      </div>

      <EChartCard
        title={Number(s.total_events) > 0
          ? `Synthesis questions accounted for ${fmtNum(s.synthesis_queries)} of ${fmtNum(s.total_events)} NotebookLM events`
          : 'Daily NotebookLM activity'}
        subtitle={daily.length ? `Bars count events on active days. The line shows distinct accounts per day. ${fmtNum(s.empty_answers)} ${Number(s.empty_answers) === 1 ? 'event had' : 'events had'} an empty answer.` : null}
        emptyMessage={!daily.length ? 'No NotebookLM activity recorded in this period. Try a longer date range.' : null}
        option={nlmDailyOption}
        height={daily.length <= 1 ? 220 : 300}
        isDark={isDark}
      />

      <section aria-labelledby="notebook-table-title" className="paper !p-0 overflow-hidden">
        <div className="p-[var(--space)] border-b border-[var(--rule)]">
          <h3 id="notebook-table-title" className="panel-heading">
            {identified.length
              ? `Notebooks with multiple active accounts: ${fmtNum(multiUser)} of ${fmtNum(identified.length)} identified`
              : 'Notebooks by event count'}
          </h3>
          <p className="panel-note">
            Up to 15 notebooks by event count. Share events count actions, not distinct recipients. Average citations exclude events with no citations.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table aria-labelledby="notebook-table-title" className="w-full text-sm text-left">
            <thead className="bg-zinc-100 dark:bg-zinc-900 text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
              <tr>
                <th className="px-5 py-3">Notebook</th>
                <th className="px-4 py-3 text-right">Events</th>
                <th className="px-4 py-3 text-right">Distinct accounts</th>
                <th className="px-4 py-3 text-right">Share events</th>
                <th className="px-4 py-3 text-right">Avg. citations</th>
                <th className="px-4 py-3">Notebook ID</th>
              </tr>
            </thead>
            <tbody>
              {notebooks.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-zinc-500 dark:text-zinc-400">
                    No notebooks with recorded activity in this period.
                  </td>
                </tr>
              ) : notebooks.map((nb) => (
                <tr key={nb.notebook_id} className="border-b border-zinc-100 dark:border-zinc-800/80 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 transition-colors tabular-nums">
                  <td className="px-5 py-3.5 min-w-[200px] max-w-sm font-medium text-zinc-900 dark:text-zinc-100 [overflow-wrap:anywhere]">
                    {nb.notebook_id === 'unknown' ? 'Events without a notebook ID' : maskEmails(nb.notebook_title) || 'Untitled notebook'}
                  </td>
                  <td className="px-4 py-3.5 text-right font-semibold">{fmtNum(nb.total_events)}</td>
                  <td className="px-4 py-3.5 text-right">{fmtNum(nb.unique_users)}</td>
                  <td className="px-4 py-3.5 text-right">{fmtNum(nb.share_events)}</td>
                  <td className="px-4 py-3.5 text-right">{fmtAvg(nb.avg_citations)}</td>
                  <td className="px-4 py-3.5 font-mono text-xs text-zinc-600 dark:text-zinc-400">
                    {nb.notebook_id === 'unknown' ? '—' : maskEmails(nb.notebook_id)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
