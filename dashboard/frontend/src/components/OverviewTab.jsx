import React, { useMemo, useState } from 'react'
import { ArrowRight, ChevronDown } from 'lucide-react'
import EChartCard from './EChartCard.jsx'

const fmt = number => Number(number).toLocaleString('en-US', { maximumFractionDigits: 1 })
const pct = (n, d) => d > 0 ? `${fmt(100 * n / d)}%` : '—'
const usd = n => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const dayLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dateLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const plural = (n, noun) => `${fmt(n)} ${noun}${n === 1 ? '' : 's'}`

function LinkButton({ children, onClick, id }) {
  return <button id={id} type="button" className="text-action" onClick={onClick}>{children}<ArrowRight size={15} aria-hidden="true"/></button>
}

function AnswerHistory({ data, isDark, metric, setMetric }) {
  const rows = data.answer_trend
  const hourly = rows[0]?.grain === 'hour'
  const k = data.kpis
  const share = metric === 'share'
  const option = useMemo(() => {
    if (!rows.length) return {}
    const step = hourly ? 3600000 : 86400000
    const buckets = new Map(rows.map(r => [Date.parse(r.period_start), r]))
    const first = Date.parse(rows[0].period_start)
    const count = 1 + (Date.parse(rows.at(-1).period_start) - first) / step
    const times = Array.from({ length: count }, (_, i) => new Date(first + step * i))
    const values = times.map(time => buckets.get(time.valueOf()))
    const ink = isDark ? '#ceddee' : '#42546a'
    const blue = isDark ? '#7caaff' : '#245ac1'
    const pale = isDark ? '#405e87' : '#bed2f6'
    const timeLabel = date => hourly ? `${String(date.getUTCHours()).padStart(2,'0')}:00` : dayLabel.format(date)
    const withSources = values.map(v => v?.with_sources ?? 0)
    const total = values.map(v => v?.completed_answers ?? 0)
    const labels = { show: count <= 12, position: 'top', color: ink, fontWeight: 600, fontSize: 12, distance: 7 }
    const cols = { type: 'bar', stack: 'responses', barMaxWidth: 46, barWidth: '59%' }
    return {
      grid: { left: 2, right: 6, top: 28, bottom: 4, containLabel: true },
      tooltip: {
        trigger: 'axis', renderMode: 'richText', axisPointer: { type: 'shadow' },
        formatter(points) {
          const i = points[0]?.dataIndex
          if (i == null) return ''
          const stamp = dateLabel.format(times[i]) + (hourly ? ` · ${timeLabel(times[i])} UTC` : '')
          return `${stamp}\nCompleted: ${fmt(total[i])}\nWith sources: ${fmt(withSources[i])} (${pct(withSources[i], total[i])})\nWithout sources: ${fmt(total[i] - withSources[i])}`
        },
      },
      xAxis: { type: 'category', data: times.map(timeLabel), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { fontSize: 11, color: ink, margin: 12, hideOverlap: true } },
      yAxis: { type: 'value', minInterval: 1, max: share ? 100 : undefined, interval: share ? 25 : undefined, splitNumber: 4,
        splitLine: { lineStyle: { color: isDark ? '#2c3e54' : '#e2e8f2' } },
        axisLabel: { color: ink, fontSize: 11, formatter: share ? '{value}%' : '{value}' } },
      series: share ? [{ ...cols, name: 'With sources', itemStyle: { color: blue, borderRadius: [3,3,0,0] },
        data: total.map((n,i) => n ? 100 * withSources[i] / n : null), label: { ...labels, formatter: p => `${Math.round(p.value)}%` },
      }] : [
        { ...cols, name: 'With sources', data: withSources, itemStyle: { color: blue } },
        { ...cols, name: 'Without sources', data: total.map((n,i) => n - withSources[i]), itemStyle: { color: pale, borderRadius: [3,3,0,0] },
          label: { ...labels, formatter: p => fmt(total[p.dataIndex]) } },
      ],
      media: [{ query: { maxWidth: 420 }, option: { series: share ? [{ label: { show: false } }] : [{}, { label: { fontSize: 10 } }] } }],
    }
  }, [rows, hourly, share, isDark])
  const start = rows[0]?.period_start.slice(0, 10)
  const end = rows.at(-1)?.period_start.slice(0, 10)
  const range = rows.length ? `${start !== end ? `${dayLabel.format(new Date(start))} – ` : ''}${dateLabel.format(new Date(end))}` : ''
  return <EChartCard title={hourly ? 'Answers by hour' : 'Answers by day'} isDark={isDark}
    subtitle={rows.length ? `${range} · UTC` : null} height={227} option={option}
    emptyMessage={!rows.length ? 'No completed answers in this period.' : null}
    rightSlot={rows.length > 0 && <div className="switch" role="group" aria-label="Answer chart">
      <button id="answer-volume" aria-pressed={!share} onClick={() => setMetric('volume')}>Volume</button>
      <button id="answer-share" aria-pressed={share} onClick={() => setMetric('share')}>Source coverage</button>
    </div>}
    footnote={rows.length > 0 && <div className="key-row">
      <span><i/>{share ? 'Share with sources' : `${fmt(k.answers_with_sources)} with sources`}</span>
      {!share && <span><i/>{fmt(k.succeeded_answers - k.answers_with_sources)} without sources</span>}
      <span>Completed answers only</span>
    </div>}/>
}

function DepartmentTable({ data, onNavigate }) {
  const [sort, setSort] = useState('answers')
  const [expanded, setExpanded] = useState(false)
  const teams = data.departments.filter(d => d.seats_purchased > 0).map(d => ({
    ...d, reach: d.active_seats_est / d.seats_purchased, answers: d.successful_answers,
  })).sort((a, b) => b[sort] - a[sort] || b.answers - a.answers || a.department.localeCompare(b.department))
  if (!data.has_department_directory || !teams.length) {
    return <section className="paper"><h2 className="panel-heading">Department activity</h2>
      <p className="empty-chart">A department directory with seat allocations is needed to compare teams.</p>
      <LinkButton id="directory-link" onClick={() => onNavigate('architecture')}>Review data sources</LinkButton></section>
  }
  const leader = teams[0]
  const top = teams.filter(t => t[sort] === leader[sort])
  const unassigned = data.departments.filter(d => !d.seats_purchased).reduce((n, d) => n + d.active_seats_est, 0)
  return <section className="paper dept-panel">
    <div className="panel-top">
      <div><h2 className="panel-heading">Activity by department</h2>
        <p className="panel-note">{data.pilot_traffic ? 'Test accounts grouped by assigned team' : 'Active accounts against allocated seats'}</p></div>
      <label className="sort-control"><select aria-label="Rank departments by" id="department-sort" value={sort} onChange={e => setSort(e.target.value)}>
        <option value="answers">By answers</option><option value="reach">By reach</option>
      </select><ChevronDown size={14}/></label>
    </div>
    <div className="dept-scroll"><table>
      <thead><tr><th>Department</th><th>Active / seats</th><th>Reach</th><th>Answers</th></tr></thead>
      <tbody>{(expanded ? teams : teams.slice(0, 6)).map((d, i) => (
        <tr key={d.department}>
          <th scope="row">{d.active_seats_est > 0 && /^[A-Za-z0-9 &/_-]{1,48}$/.test(d.department) && d.department !== 'all' ?
            <button type="button" id={`team-${i}`} onClick={() => onNavigate('users', d.department)}>{d.department}</button> : d.department}</th>
          <td>{fmt(d.active_seats_est)} <span>/ {fmt(d.seats_purchased)}</span></td>
          <td><div className="dept-track"><progress max="1" value={Math.min(d.reach, 1)} aria-label={`${d.department} reach`}/>{pct(d.active_seats_est, d.seats_purchased)}</div></td>
          <td>{fmt(d.answers)}</td>
        </tr>
      ))}</tbody>
    </table></div>
    {teams.length > 6 && <button className="text-action" onClick={() => setExpanded(!expanded)}>{expanded ? 'Show top six' : `Show all ${teams.length} teams`}</button>}
    <div className="figure-note">{unassigned ? `${plural(unassigned, 'account')} outside allocated departments.`
      : data.kpis.succeeded_answers && sort === 'answers' && top.length === 1 ? <><strong>{leader.department}</strong> accounted for {pct(leader.answers, data.kpis.succeeded_answers)} of completed answers.</>
      : sort === 'reach' && leader.reach > 0 ? `Highest reach: ${pct(leader.active_seats_est, leader.seats_purchased)} across ${plural(top.length, 'department')}.`
      : 'Reach compares active accounts with allocated seats.'}</div>
  </section>
}

function Measure({ name, numerator, denominator, note, color, onClick, id }) {
  return <button id={id} className="measure" type="button" onClick={onClick}>
    <span className="stat-title">{name}<ArrowRight size={15} aria-hidden="true"/></span>
    <span className="stat-value">{pct(numerator, denominator)}</span>
    <span className="panel-note">{note}</span>
    <span className={`measure-line ${color}`} aria-hidden="true"><span style={{ width: denominator ? `${Math.min(100, numerator * 100 / denominator)}%` : 0 }}/></span>
  </button>
}

const initialAssumptions = { price: '30', rate: '75', minutes: '3', reuse: '50' }
const inputs = [
  ['price', 'Monthly price per seat', 'USD', 0, 100000],
  ['rate', 'Cost of an hour of work', 'USD', 1, 100000],
  ['minutes', 'Net time saved per task', 'min', 0, 480],
  ['reuse', 'Time put to productive use', '%', 0, 100],
]

// This is a threshold, not an estimate of achieved savings. One task can span many answers.
function BusinessCase({ data, values, setValues, onNavigate }) {
  const ok = inputs.every(([key,,, min, max]) => values[key] !== '' && Number(values[key]) >= min && Number(values[key]) <= max && (Number(values[key]) === 0 || Number(values[key]) >= 0.01))
  const { price, rate, minutes, reuse } = Object.fromEntries(Object.entries(values).map(([k,v]) => [k, Number(v)]))
  const seats = data.total_licensed_seats
  const taskValue = rate * (minutes / 60) * (reuse / 100)
  const hasThreshold = ok && price > 0 && taskValue > 0
  const required = hasThreshold ? Math.ceil(price / taskValue) : null
  const subtitle = !ok ? 'Enter a valid value for each assumption.' : !price ? 'No license fee to recover at this price.'
    : !taskValue ? 'Time savings cannot cover the license fee at these settings.'
    : `Break-even requires ${plural(required, 'task')} per paid seat each month.`
  return <div className="business-case">
    <div className="section-heading"><div className="kicker">Value &nbsp; / &nbsp; Planning assumptions</div>
      <h1 aria-live="polite">{subtitle}</h1>
      <p className="lead">{data.pilot_traffic && 'This pilot uses test accounts. '}The scenario compares the value of time employees can reuse with a proposed license fee. It does not measure cash savings.</p>
    </div>
    <div className="case-layout">
      <section className="paper inputs-panel">
        <div className="panel-top"><h2 className="panel-heading">Monthly assumptions</h2><button className="text-action" id="reset-case" onClick={() => setValues(initialAssumptions)}>Reset</button></div>
        <p className="panel-note">Editable scenario in USD. These are not contract prices or measured time savings.</p>
        {inputs.map(([key,label,unit,min,max]) => <label key={key} className="case-field" htmlFor={`assume-${key}`}>
          <span>{label}</span><span><input id={`assume-${key}`} type="number" required min={min} max={max} step="any" value={values[key]}
            onChange={event => setValues({ ...values, [key]: event.target.value })}/>{unit}</span>
        </label>)}
        <p className="figure-note">Use time saved after checking the answer and correcting any errors. Count each completed task once, even if it took several prompts.</p>
      </section>
      <section className="paper scenario">
        <h2 className="panel-heading">What it takes to break even</h2>
        <p className="panel-note">Monthly license cost only. Training, deployment and other costs are excluded.</p>
        <div className="case-totals">
          <div><span>Value per task</span><strong>{ok ? usd(taskValue) : '—'}</strong></div>
          <div><span>Time to reuse per seat</span><strong>{ok && price ? `${fmt(price / rate * 60)} min` : '—'}</strong></div>
          <div><span>{seats ? `Cost for ${fmt(seats)} seats` : 'Cost per seat'}</span><strong>{ok ? usd(price * (seats || 1)) : '—'}</strong></div>
        </div>
        <h3>How the threshold changes with time saved</h3>
        {hasThreshold ? <div className="sensitivity">{[0.5,1,1.5].map(mult => {
          const tasks = Math.ceil(price / (taskValue * mult))
          return <div key={mult} className={mult === 1 ? 'selected' : ''}>
            <span>{Number((minutes * mult).toFixed(2))} min/task</span>
            <progress max={Math.ceil(price / (taskValue * .5))} value={tasks} aria-label="Tasks needed per seat"/>
            <strong>{plural(tasks, 'task')}</strong>
          </div>
        })}</div> : <p className="empty-chart">{subtitle}</p>}
        <p className="figure-note">{hasThreshold ? `At ${fmt(reuse)}% reuse, each task frees ${fmt(minutes * reuse / 100)} minutes for other work. ` : ''}{hasThreshold && seats > 0 ? `If all ${fmt(seats)} seats were paid, the team would need ${plural(Math.ceil(price * seats / taskValue), 'task')} per month in total.` : 'Count only time that can be put back to work.'}</p>
      </section>
    </div>
    <section className="paper next-trial">
      <h2 className="panel-heading">How to verify the return</h2>
      <div className="trial-steps">
        <div><b>01 &nbsp; Choose a recurring task</b><p>For example, ask a team to find a policy and cite the relevant passage. Agree on what counts as a correct answer before testing.</p></div>
        <div><b>02 &nbsp; Time comparable work</b><p>Have employees complete matched tasks with and without Gemini. Alternate the order. Include review time and track errors in both groups.</p></div>
        <div><b>03 &nbsp; Check the economics</b><p>Use the observed time difference and actual price. Compare monthly tasks per paid seat with the threshold, and verify that quality held up.</p></div>
      </div>
      <LinkButton id="case-return" onClick={() => onNavigate('overview')}>Return to the overview</LinkButton>
    </section>
  </div>
}

export default function OverviewTab({ data, days, isDark, onNavigate, businessCase }) {
  const [values, setValues] = useState(initialAssumptions)
  const [metric, setMetric] = useState('volume')
  const definitions = React.useRef(null)
  const figures = React.useRef(null)
  if (businessCase) return <BusinessCase data={data} values={values} setValues={setValues} onNavigate={onNavigate}/>
  const k = data.kpis
  const seats = data.total_licensed_seats
  const active = k.active_total_users
  const answers = k.succeeded_answers
  const attempts = k.total_answers + k.answer_errors
  const ratings = k.thumbs_up + k.thumbs_down
  const service = k.service_accounts
  const both = k.active_ge_users + k.active_nlm_users - active
  const assigned = data.departments.filter(d => d.seats_purchased > 0).reduce((n,d) => n + d.active_seats_est, 0)
  const eligible = seats && assigned <= seats && data.departments.every(d => d.active_seats_est <= d.seats_purchased || !d.seats_purchased)
  const dates = data.daily_trend
  const period = dates.length ? `${dates.length > 1 ? `${dayLabel.format(new Date(dates[0].date))} – ` : ''}${dateLabel.format(new Date(dates.at(-1).date))}` : `Last ${days} days`
  const previous = k.prev_ge_dates >= days && k.prev_answers > 0 && dates.length >= days
  const change = answers - k.prev_answers
  const intro = data.pilot_traffic ? 'Controlled pilot' : 'Overview'
  const noSource = answers - k.answers_with_sources
  const canCompare = k.search_answers > 0 && k.chat_answers > 0
  const takeaway = canCompare ? `Sources appeared in ${fmt(k.search_with_sources)} of ${fmt(k.search_answers)} search answers and ${fmt(k.chat_with_sources)} of ${fmt(k.chat_answers)} chat answers.` : null
  return <>
    <div className="brief-intro">
      <div className="section-heading">
        <div className="kicker">{intro} <span>/</span> {dates.length ? 'Activity: ' : ''}{period}</div>
        <h1>{answers ? `Gemini delivered ${plural(answers, 'answer')}, ${fmt(k.answers_with_sources)} with sources.` : 'No completed Gemini answers in this period.'}</h1>
        <p className="lead">{takeaway && `${takeaway} `}
          {answers && service > 0 ? `${plural(service, 'service account')} received ${fmt(k.service_answers)} answers.`
            : previous ? `Answer volume ${change === 0 ? 'was unchanged' : `${change > 0 ? 'rose' : 'fell'} ${pct(Math.abs(change), k.prev_answers)}`} compared with the preceding ${days} days.`
            : answers ? 'Track task time and quality to measure the benefit.' : 'Check the reporting window and data sources.'}</p>
      </div>
      <button className="case-button" id="model-costs" onClick={() => onNavigate('value')}>Explore break-even <ArrowRight size={16}/></button>
    </div>
    <section className="paper measures" aria-label="Performance indicators">
      <Measure name="Account reach" numerator={assigned} denominator={eligible ? seats : 0} color="blue" id="account-reach"
        note={eligible ? `${fmt(assigned)} active of ${fmt(seats)} allocated seats` : `${plural(active, 'active account')} · check seat allocation`} onClick={() => onNavigate('adoption')}/>
      <Measure name="Answer delivery" numerator={answers} denominator={attempts} color="teal" id="answer-delivery"
        note={attempts ? `${fmt(answers)} of ${plural(attempts,'request')} completed` : 'No answer requests'} onClick={() => { definitions.current.open = true; definitions.current.scrollIntoView({ block:'center' }) }}/>
      <Measure name="Source coverage" numerator={k.answers_with_sources} denominator={answers} color="blue" id="source-coverage"
        note={answers ? `${fmt(k.answers_with_sources)} of ${fmt(answers)} answers included sources` : 'No completed answers'} onClick={() => { setMetric('share'); figures.current.scrollIntoView({ block:'center' }) }}/>
      <Measure name="Positive feedback" numerator={k.thumbs_up} denominator={ratings} color="teal" id="positive-feedback"
        note={ratings ? `${fmt(k.thumbs_up)} of ${fmt(ratings)} ${data.pilot_traffic ? 'test ' : ''}ratings were positive` : 'No ratings submitted'} onClick={() => onNavigate('quality')}/>
    </section>
    <div className="evidence-grid" ref={figures}>
      <AnswerHistory data={data} isDark={isDark} metric={metric} setMetric={setMetric}/>
      <DepartmentTable data={data} onNavigate={onNavigate}/>
    </div>
    <section className="paper decisions">
      <h2 className="panel-heading">Where to focus next</h2>
      <div className="trial-steps">
        <div><b>{data.pilot_traffic ? 'Run an employee trial' : 'Check account participation'}</b>
          <p>{plural(active, 'account')} recorded activity{service ? `, including ${plural(service, 'service account')}` : ''}. {data.pilot_traffic ? 'Time a policy lookup with and without Gemini before expanding.' : 'Review frequency before reallocating seats.'}</p>
          <LinkButton id="frequency" onClick={() => onNavigate('adoption')}>Review adoption</LinkButton></div>
        <div><b>{noSource ? `Review ${plural(noSource,'answer')} without sources` : 'Verify answer quality'}</b>
          <p>{canCompare && k.chat_answers - k.chat_with_sources === noSource && noSource > 0 ? 'All were chat responses. ' : ''}Check which tasks required a reference and whether the answer matched the original material.</p>
          <LinkButton id="follow-quality" onClick={() => onNavigate('quality')}>Examine feedback</LinkButton></div>
        <div><b>Test research workflows</b><p>{plural(both, 'account')} used both tools. NotebookLM recorded {plural(k.notebook_questions, 'question')}. Compare time to a verified summary with and without assistance.</p>
          <LinkButton id="follow-notebooks" onClick={() => onNavigate('notebooklm')}>Explore NotebookLM</LinkButton></div>
      </div>
    </section>
    <details ref={definitions} className="paper definitions"><summary>How to read these figures<ChevronDown size={17}/></summary>
      <dl>
        <dt>Reporting period</dt><dd>{plural(dates.length,'UTC date')} with activity in the last {days} days. The chart spans the first and last completed answers.{!previous && ' No period comparison is shown without a prior baseline and enough days of activity.'}</dd>
        <dt>Reach</dt><dd>Distinct accounts with a non-error event in either product, matched to a department, divided by allocated seats. Accounts may include administrators and automation. Unidentified events and platform agents do not count toward reach.</dd>
        <dt>Delivery</dt><dd>{fmt(answers)} completed, {fmt(k.skipped_answers)} skipped, {fmt(k.total_answers - answers - k.skipped_answers)} failed after processing and {fmt(k.answer_errors)} request errors. Searches, ratings and notebook management do not count as answers.</dd>
        <dt>Sources and feedback</dt><dd>Source coverage means at least one reference was recorded, not that an answer was correct. Ratings are separate events, not a survey of all accounts.{data.pilot_traffic && ' Pilot ratings were scripted and do not represent employee opinions.'}</dd>
      </dl>
    </details>
  </>
}
