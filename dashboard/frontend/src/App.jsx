import React, { useEffect, useState } from 'react'
import { Sun, Moon, RefreshCw, CalendarDays, ChevronDown, UserRound, BookOpen, MessageSquare, Info, X, ExternalLink } from 'lucide-react'
import OverviewTab from './components/OverviewTab.jsx'
import AdoptionTab from './components/AdoptionTab.jsx'
import UsersTab from './components/UsersTab.jsx'
import AgentsModelsTab from './components/AgentsModelsTab.jsx'
import { QualityTab, NotebookLMTab } from './components/QualityNotebookTab.jsx'
import AuditTab from './components/AuditTab.jsx'
import ArchitectureTab from './components/ArchitectureTab.jsx'

// Each report answers one question: id -> [name, endpoint, heading].
const TABS = {
  overview: ['Overview', 'overview'],
  adoption: ['Adoption', 'adoption', 'Who is using Gemini Enterprise?'],
  quality: ['Usage & quality', 'quality', 'How much is it used, and how well does it answer?'],
  agents: ['Agents & NotebookLM', 'agents-models', 'Which agents and models are in use?'],
  value: ['Value', 'overview'],
  users: ['Users', 'users', 'What does each account do?'],
  audit: ['Activity review', 'audit', 'Which events need review?'],
  architecture: ['Data sources', 'architecture', 'How is usage measured?'],
}
// Data sources is reference material, reached from the footer rather than the report bar.
const REPORTS = Object.entries(TABS).filter(([id]) => id !== 'architecture')
// The two sections of the Agents & NotebookLM report.
const VIEWS = {
  agents: ['Agents and models', 'agents-models', 'Which agents and models are in use?'],
  notebooklm: ['NotebookLM', 'notebooklm', 'How are teams using NotebookLM?'],
}
const PERIODS = [7, 14, 30, 60, 90]
const ACCOUNT_DEFAULTS = { dept: 'all', tier: 'all', sort: 'interactions', q: '', page: 1, page_size: 25, unmask: false }
const AUDIT_DEFAULTS = { product: 'all', category: 'all', method: '', q: '', page: 1, page_size: 25, unmask: false }
const initial = new URLSearchParams(window.location.search)
// Links saved before NotebookLM moved under Agents still open the right section.
const firstView = initial.get('tab') === 'notebooklm' || initial.get('view') === 'notebooklm' ? 'notebooklm' : 'agents'
const firstTab = initial.get('tab') === 'notebooklm' ? 'agents' : Object.hasOwn(TABS, initial.get('tab')) ? initial.get('tab') : 'overview'
const settingsKey = 'ge-analytics:preferences'

// Never persist identities, filter text, or account reveal choices.
function initialPreferences() {
  let saved
  try { saved = JSON.parse(window.sessionStorage.getItem(settingsKey)) } catch { /* Memory-only if storage is disabled. */ }
  const theme = initial.get('theme') ?? saved?.theme
  const days = Number(initial.get('days') ?? saved?.days)
  return { dark: theme === 'dark', days: PERIODS.includes(days) ? days : 30 }
}
const preferences = initialPreferences()
const asOf = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

function DataStamp({ data }) {
  const materialized = data?.materialized === true
  const timestamp = materialized ? data.materialized_at_utc : data?.data_as_of_utc || data?.health?.checked_at_utc
  const time = typeof timestamp === 'string' ? Date.parse(timestamp) : NaN
  if (!Number.isFinite(time)) {
    return materialized ? <span id="data-stamp" className="stamp">Refresh time unavailable</span> : null
  }
  return (
    <span id="data-stamp" className="stamp">
      {materialized ? 'Data refreshed' : 'As of'} <time dateTime={new Date(time).toISOString()}>{asOf.format(time)} UTC</time>
    </span>
  )
}

function Profile({ viewerName, isDark, setIsDark }) {
  const [open, setOpen] = useState(false)
  const container = React.useRef(null)
  const trigger = React.useRef(null)
  const dialog = React.useRef(null)
  const [page, setPage] = useState('docs')
  const [profile, setProfile] = useState(null)
  const display = profile?.name || viewerName
  const name = typeof display === 'string' && /^[\p{L}\p{M}\p{N} _.'’-]{1,80}$/u.test(display) ? display.trim() : ''

  useEffect(() => {
    if (!open || profile) return
    const controller = new AbortController()
    fetch('/api/profile', { cache: 'no-store', signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(value => {
        if (!controller.signal.aborted && typeof value?.email === 'string') setProfile(value)
      })
      .catch(() => { /* Optional metadata should not prevent using the menu. */ })
    return () => controller.abort()
  }, [open, profile])

  function showPage(next) {
    setOpen(false)
    setPage(next)
    dialog.current.showModal()
  }

  useEffect(() => {
    if (!open) return
    function closeOutside(event) {
      if (!container.current?.contains(event.target)) setOpen(false)
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        setOpen(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div className="profile" ref={container}>
      <button id="profile-button" type="button" className="profile-button" ref={trigger}
        aria-label={name ? `Profile and theme for ${name}` : 'Profile and theme'} aria-expanded={open}
        aria-controls="profile-panel" onClick={() => setOpen(v => !v)}>
        {name && <span className="viewer-name">{name}</span>}
        <span className="profile-avatar"><UserRound size={20} aria-hidden="true"/></span>
      </button>
      <section id="profile-panel" className="profile-panel" aria-labelledby="profile-name" hidden={!open}>
        <div className="profile-identity">
          <strong id="profile-name">{name || 'Profile'}</strong>
          {open && profile?.email && <p id="profile-email">{profile.email}</p>}
        </div>
        <fieldset id="theme" className="theme-options">
          <legend>Theme</legend>
          <div>
            <label><Sun size={16} aria-hidden="true"/> Light
              <input id="theme-light" type="radio" name="theme" value="light" checked={!isDark} onChange={() => setIsDark(false)}/>
            </label>
            <label><Moon size={16} aria-hidden="true"/> Dark
              <input id="theme-dark" type="radio" name="theme" value="dark" checked={isDark} onChange={() => setIsDark(true)}/>
            </label>
          </div>
        </fieldset>
        <div className="profile-actions">
          <button id="profile-docs" type="button" onClick={() => showPage('docs')}><BookOpen size={17} aria-hidden="true"/>Documentation</button>
          <a id="profile-feedback" href="mailto:?subject=Gemini%20Enterprise%20Adoption%20%26%20value%20feedback" title="Open an email draft and choose a recipient" onClick={() => setOpen(false)}><MessageSquare size={17} aria-hidden="true"/>Send feedback</a>
          <button id="profile-about" type="button" onClick={() => showPage('about')}><Info size={17} aria-hidden="true"/>About this application</button>
        </div>
      </section>
      <dialog className="profile-dialog" ref={dialog} aria-labelledby="profile-dialog-title" onClose={() => trigger.current?.focus()}>
        <div className="panel-top">
          <h2 id="profile-dialog-title">{page === 'docs' ? 'Documentation' : 'About this application'}</h2>
          <button className="profile-close" type="button" aria-label="Close dialog" onClick={() => dialog.current.close()}><X size={19}/></button>
        </div>
        {page === 'docs' ? <>
          <p><strong>Overview.</strong> Select a metric to explore its breakdown. Select a department to see its active accounts. Expand “How to read these figures” for the definitions.</p>
          <p><strong>Adoption, Usage &amp; quality, Agents &amp; NotebookLM.</strong> These cover the measures on the Analytics page of Gemini Enterprise, then add seats, departments, sources, review prompts and token use.</p>
          <p><strong>Value.</strong> Adjust the cost and time assumptions to see the monthly break-even point. These are estimates, not measured savings.</p>
          <p><strong>Users and Activity review.</strong> Compare individual accounts, or search the audit events behind every figure.</p>
          <p><strong>Reporting period.</strong> The top bar changes the date range. Dates use UTC. Your theme and period apply only to this browser tab.</p>
          <a href="https://docs.cloud.google.com/gemini/enterprise/docs/view-analytics" target="_blank" rel="noopener noreferrer">Gemini Enterprise analytics guide <ExternalLink size={14}/></a>
        </> : <>
          <p><strong>Gemini Enterprise · Adoption &amp; value</strong></p>
          <p>This dashboard uses Gemini Enterprise and NotebookLM activity in BigQuery to show account adoption, answer delivery, feedback and usage by department.</p>
          <p>The local profile identifies the viewer for display only. It does not grant access to any Google Cloud resources.</p>
        </>}
      </dialog>
    </div>
  )
}

export default function App() {
  const [isDark, setIsDark] = useState(preferences.dark)
  const [tab, setTab] = useState(firstTab)
  const [view, setView] = useState(firstView)
  const [days, setDays] = useState(preferences.days)
  const [userFilters, setUserFilters] = useState(ACCOUNT_DEFAULTS)
  const [auditFilters, setAuditFilters] = useState(AUDIT_DEFAULTS)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState(null)
  const [label, endpoint, heading] = tab === 'agents' ? VIEWS[view] : TABS[tab]
  const filters = tab === 'users' ? userFilters : tab === 'audit' ? auditFilters : {}
  const query = new URLSearchParams({ mode: 'live', days, ...filters })
  const path = `/api/${endpoint}?${query}`
  const key = `${path}:${revision}`
  const loading = result?.key !== key
  const data = loading ? null : result?.data
  const error = !loading && !data
  const pendingRefresh = React.useRef(false)
  const refresh = () => {
    pendingRefresh.current = true
    setRevision(n => n + 1)
  }

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark)
    try {
      window.sessionStorage.setItem(settingsKey, JSON.stringify({ theme: isDark ? 'dark' : 'light', days }))
    } catch { /* React state still works in browsers that disallow storage. */ }
  }, [isDark, days])

  useEffect(() => {
    // Keep report deep links shareable without carrying the viewer's preferences.
    window.history.replaceState(null, '', `?tab=${tab}${tab === 'agents' && view === 'notebooklm' ? '&view=notebooklm' : ''}`)
  }, [tab, view])

  useEffect(() => {
    const controller = new AbortController()
    const force = pendingRefresh.current
    pendingRefresh.current = false
    const load = async () => {
      try {
        const response = await fetch(`${path}&refresh=${force}`, {
          signal: controller.signal, headers: { Accept: 'application/json' }, cache: 'no-store',
        })
        if (!response.ok) throw new Error('Unavailable')
        const body = await response.json()
        if ((body.mode ?? body.health?.active_mode) !== 'live') throw new Error('Unexpected data source')
        if (!controller.signal.aborted) setResult({ key, data: body })
      } catch {
        if (!controller.signal.aborted) setResult({ key, data: null })
      }
    }
    load()
    return () => controller.abort()
  }, [key, path])

  function navigate(target, department) {
    const next = target === 'notebooklm' ? 'agents' : target
    if (!Object.hasOwn(TABS, next)) return
    setUserFilters({ ...ACCOUNT_DEFAULTS, dept: department || 'all' })
    setAuditFilters(AUDIT_DEFAULTS)
    setView(target === 'notebooklm' ? 'notebooklm' : 'agents')
    setTab(next)
    window.scrollTo(0, 0)
  }
  function setPeriod(event) {
    const period = Number(event.target.value)
    if (!PERIODS.includes(period)) return
    setDays(period)
    setUserFilters(f => ({ ...f, tier: 'all', page: 1, unmask: false }))
    setAuditFilters(f => ({ ...f, page: 1, unmask: false }))
  }
  return (
    <div className="review-shell">
      <header className="report-header">
        <div className="page-width masthead">
          <div className="wordmark">
            <img id="gemini-enterprise-logo" src="/assets/gemini-enterprise.png" width="31" height="31" alt="Gemini Enterprise" aria-hidden="true"/>
            <span className="brand-name">Gemini Enterprise <span className="tool-name">Adoption &amp; value</span></span>
          </div>
          <div className="mast-actions">
            <DataStamp data={data}/>
            {tab !== 'architecture' && tab !== 'value' && (
              <label className="period-control"><CalendarDays size={15}/>
                <select id="period" aria-label="Reporting period" value={days} onChange={setPeriod} disabled={loading}>
                  {PERIODS.map(d => <option key={d} value={d}>Last {d} days</option>)}
                </select><ChevronDown size={14}/>
              </label>
            )}
            <button id="refresh" type="button" className="head-action" onClick={refresh} aria-label="Refresh data" title="Refresh data" disabled={loading}>
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''}/>
            </button>
          </div>
          <Profile viewerName={result?.data?.viewer_name} isDark={isDark} setIsDark={setIsDark}/>
        </div>
        <label className="page-width mobile-nav">Report
          <select id="report-select" aria-label="Report" value={tab} onChange={e => navigate(e.target.value)}>
            {REPORTS.map(([id, [name]]) => <option key={id} value={id}>{name}</option>)}
            {tab === 'architecture' && <option value="architecture">Data sources</option>}
          </select><ChevronDown size={16}/>
        </label>
        <nav className="page-width report-nav" aria-label="Reports">
          {REPORTS.map(([id, [name]]) => (
            <button id={`nav-${id}`} key={id} type="button" aria-current={tab === id ? 'page' : undefined}
              onClick={event => { navigate(id); event.currentTarget.scrollIntoView({block:'nearest', inline:'nearest'}) }}>
              {name}
            </button>
          ))}
        </nav>
      </header>
      <main className="page-width report-content" aria-busy={loading}>
        {error && <div className="paper data-error" role="alert"><h1>We couldn’t load this report.</h1><p>Check access to the project and its reporting tables, then try again.</p><button className="text-action" onClick={refresh}>Try again →</button></div>}
        {tab === 'agents' && (
          <div className="switch view-switch" role="group" aria-label="Section of this report">
            {Object.entries(VIEWS).map(([id, [name]]) => (
              <button key={id} id={`view-${id}`} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{name}</button>
            ))}
          </div>
        )}
        {loading && <div className="report-wait" role="status">Loading {label}…<div className="animate-pulse"/><div className="animate-pulse"/></div>}
        {data && <>
          {heading && <div className="section-heading"><div className="kicker">{label}{data.pilot_traffic && tab !== 'architecture' && ' / Controlled pilot'}</div><h1>{heading}</h1>
            {data.pilot_traffic && tab === 'quality' && <p className="lead">Pilot requests and ratings were scripted to test the measurement. They do not show employee demand or satisfaction.</p>}
            {data.pilot_traffic && tab === 'adoption' && Number(data.totals?.service_accounts) > 0 && (
              <p className="lead">{Number(data.totals.service_accounts)} of {Number(data.totals.total_users)} active users are service accounts sending scripted pilot traffic. Read these charts as a test of the measurement, not as employee adoption.</p>
            )}
          </div>}
          {endpoint === 'overview' && <OverviewTab data={data} days={days} isDark={isDark} onNavigate={navigate} businessCase={tab === 'value'} />}
          {tab === 'adoption' && <AdoptionTab data={data} days={days} isDark={isDark} onNavigate={navigate}/>}
          {tab === 'users' && <UsersTab data={data} filters={userFilters} setFilters={setUserFilters} loading={loading} days={days} isDark={isDark}/>}
          {tab === 'agents' && view === 'agents' && <AgentsModelsTab data={data} isDark={isDark}/>}
          {tab === 'quality' && <QualityTab data={data} isDark={isDark}/>}
          {tab === 'agents' && view === 'notebooklm' && <NotebookLMTab data={data} isDark={isDark}/>}
          {tab === 'audit' && <AuditTab data={data} filters={auditFilters} setFilters={setAuditFilters} loading={loading}/>}
          {tab === 'architecture' && <ArchitectureTab data={data}/>}
        </>}
      </main>
      <footer className="page-width report-foot"><span>Gemini Enterprise &amp; NotebookLM</span><span>Source: Google Cloud usage data · All times UTC · <button type="button" id="foot-sources" className="foot-link" onClick={() => navigate('architecture')}>Data sources</button></span></footer>
    </div>
  )
}
