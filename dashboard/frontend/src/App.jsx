import React, { useCallback, useEffect, useState } from 'react'
import {
  BarChart3,
  Users,
  Bot,
  ThumbsUp,
  BookOpen,
  ShieldCheck,
  Layers,
  Sun,
  Moon,
  RefreshCw,
  AlertCircle,
  Database,
} from 'lucide-react'
import OverviewTab from './components/OverviewTab.jsx'
import UsersTab from './components/UsersTab.jsx'
import AgentsModelsTab from './components/AgentsModelsTab.jsx'
import { QualityTab, NotebookLMTab } from './components/QualityNotebookTab.jsx'
import AuditTab from './components/AuditTab.jsx'
import ArchitectureTab from './components/ArchitectureTab.jsx'

const TABS = [
  { id: 'overview', label: 'Executive Overview & ROI', icon: BarChart3 },
  { id: 'users', label: 'User-Level Adoption', icon: Users },
  { id: 'agents', label: 'Agents, Models & Tokens', icon: Bot },
  { id: 'quality', label: 'Quality & Knowledge Gaps', icon: ThumbsUp },
  { id: 'notebooklm', label: 'NotebookLM Enterprise', icon: BookOpen },
  { id: 'audit', label: 'Security & Forensic Audit', icon: ShieldCheck },
  { id: 'architecture', label: 'Architecture & Health', icon: Layers },
]

const DAY_OPTIONS = [7, 14, 30, 60, 90]

export default function App() {
  const [isDark, setIsDark] = useState(true)
  const [activeTab, setActiveTab] = useState('overview')
  const [mode, setMode] = useState('demo')
  const [days, setDays] = useState(30)
  const [health, setHealth] = useState(null)
  const [tabData, setTabData] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [userFilters, setUserFilters] = useState({
    dept: 'all',
    tier: 'all',
    sort: 'tokens',
    q: '',
    page: 1,
    page_size: 25,
    unmask: false,
  })
  const [auditFilters, setAuditFilters] = useState({
    product: 'all',
    category: 'all',
    method: '',
    q: '',
    page: 1,
    page_size: 25,
    unmask: false,
  })

  useEffect(() => {
    const root = document.documentElement
    if (isDark) root.classList.add('dark')
    else root.classList.remove('dark')
  }, [isDark])

  const fetchJson = useCallback(async (url) => {
    const resp = await fetch(url, { headers: { Accept: 'application/json' } })
    const body = await resp.json().catch(() => ({}))
    if (!resp.ok) {
      throw new Error(body.error || `Request failed with status ${resp.status}`)
    }
    return body
  }, [])

  const loadHealth = useCallback(
    async (refresh = false) => {
      try {
        const res = await fetchJson(`/api/health?mode=${mode}&refresh=${refresh}`)
        setHealth(res)
      } catch {
        // surfaced cleanly by active tab call if backend unreachable
      }
    },
    [fetchJson, mode]
  )

  const loadActiveTab = useCallback(
    async (refresh = false) => {
      setLoading(true)
      setError('')
      try {
        let url = ''
        if (activeTab === 'overview') {
          url = `/api/overview?mode=${mode}&days=${days}&refresh=${refresh}`
        } else if (activeTab === 'users') {
          const qs = new URLSearchParams({
            mode,
            days: String(days),
            dept: userFilters.dept,
            tier: userFilters.tier,
            sort: userFilters.sort,
            q: userFilters.q,
            page: String(userFilters.page),
            page_size: String(userFilters.page_size),
            unmask: String(userFilters.unmask),
            refresh: String(refresh),
          })
          url = `/api/users?${qs.toString()}`
        } else if (activeTab === 'agents') {
          url = `/api/agents-models?mode=${mode}&days=${days}&refresh=${refresh}`
        } else if (activeTab === 'quality') {
          url = `/api/quality?mode=${mode}&days=${days}&refresh=${refresh}`
        } else if (activeTab === 'notebooklm') {
          url = `/api/notebooklm?mode=${mode}&days=${days}&refresh=${refresh}`
        } else if (activeTab === 'audit') {
          const qs = new URLSearchParams({
            mode,
            days: String(days),
            product: auditFilters.product,
            category: auditFilters.category,
            method: auditFilters.method,
            q: auditFilters.q,
            page: String(auditFilters.page),
            page_size: String(auditFilters.page_size),
            unmask: String(auditFilters.unmask),
            refresh: String(refresh),
          })
          url = `/api/audit?${qs.toString()}`
        } else {
          url = `/api/architecture?mode=${mode}&refresh=${refresh}`
        }
        const payload = await fetchJson(url)
        setTabData((prev) => ({ ...prev, [activeTab]: payload }))
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load analytics data.')
      } finally {
        setLoading(false)
      }
    },
    [activeTab, mode, days, userFilters, auditFilters, fetchJson]
  )

  useEffect(() => {
    loadHealth(false)
  }, [loadHealth])

  useEffect(() => {
    loadActiveTab(false)
  }, [loadActiveTab])

  const handleRefresh = () => {
    loadHealth(true)
    loadActiveTab(true)
  }

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-[#09090b] text-zinc-950 dark:text-zinc-50 transition-colors duration-200">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6">
        {/* Header Row */}
        <header className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
                Gemini Enterprise Executive Analytics
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/50">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                BigQuery Live
              </span>
            </div>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              CIO Adoption, CFO Seat ROI, Model Tokenomics, NotebookLM Insights &amp; CISO Forensic Audit powered by Cloud Logging Audit Sinks.
            </p>
          </div>

          <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
            {/* Segmented Mode Control */}
            <div className="inline-flex items-center bg-zinc-200/70 dark:bg-zinc-900 p-1 rounded-lg border border-zinc-200 dark:border-zinc-800 shrink-0">
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  if (mode !== 'demo') {
                    setTabData({})
                    setMode('demo')
                  }
                }}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-all flex items-center gap-1.5 disabled:opacity-60 ${
                  mode === 'demo'
                    ? 'bg-white dark:bg-zinc-800 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <Database className="w-3.5 h-3.5" />
                Enterprise Demo (5K)
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  if (mode !== 'live') {
                    setTabData({})
                    setMode('live')
                  }
                }}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-all flex items-center gap-1.5 disabled:opacity-60 ${
                  mode === 'live'
                    ? 'bg-white dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                Live Logs
                {health && (
                  <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-zinc-100 dark:bg-zinc-950 text-zinc-600 dark:text-zinc-300">
                    {(health.live_ge_records || 0) + (health.live_otel_token_records || 0)}
                  </span>
                )}
              </button>
            </div>

            {/* Timeframe Selector */}
            <div className="inline-flex items-center bg-zinc-200/70 dark:bg-zinc-900 p-1 rounded-lg border border-zinc-200 dark:border-zinc-800">
              {DAY_OPTIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={loading}
                  onClick={() => setDays(d)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-mono font-medium transition-all disabled:opacity-60 ${
                    days === d
                      ? 'bg-white dark:bg-zinc-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  {d}D
                </button>
              ))}
            </div>

            {/* Refresh */}
            <button
              type="button"
              disabled={loading}
              onClick={handleRefresh}
              aria-label="Refresh analytics"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 shadow-sm transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>

            {/* Dark/Light Theme Toggle */}
            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label="Toggle dark mode"
              className="p-2 rounded-lg bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 shadow-sm transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Underline Navigation Tabs */}
        <nav className="flex items-center gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800 mt-2 mb-6">
          {TABS.map((t) => {
            const Icon = t.icon
            const isActive = activeTab === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                  isActive
                    ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                    : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 hover:border-zinc-300 dark:hover:border-zinc-700'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            )
          })}
        </nav>

        {/* Error Alert */}
        {error && (
          <div className="mb-6 p-4 rounded-lg bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800/40 text-rose-800 dark:text-rose-300 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={handleRefresh}
              className="px-3 py-1 rounded-md text-xs font-medium bg-rose-600 text-white hover:bg-rose-700 transition-colors"
            >
              Retry
            </button>
          </div>
        )}

        {/* Loading Skeleton on initial empty tab */}
        {loading && !tabData[activeTab] ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-32 rounded-xl animate-pulse bg-zinc-200 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              ))}
            </div>
            <div className="h-80 rounded-xl animate-pulse bg-zinc-200 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
          </div>
        ) : (
          <main>
            {activeTab === 'overview' && (
              <OverviewTab data={tabData.overview} days={days} mode={mode} isDark={isDark} />
            )}
            {activeTab === 'users' && (
              <UsersTab
                data={tabData.users}
                filters={userFilters}
                setFilters={setUserFilters}
                loading={loading}
                mode={mode}
                days={days}
                isDark={isDark}
              />
            )}
            {activeTab === 'agents' && <AgentsModelsTab data={tabData.agents} isDark={isDark} />}
            {activeTab === 'quality' && <QualityTab data={tabData.quality} isDark={isDark} />}
            {activeTab === 'notebooklm' && (
              <NotebookLMTab data={tabData.notebooklm} isDark={isDark} />
            )}
            {activeTab === 'audit' && (
              <AuditTab
                data={tabData.audit}
                filters={auditFilters}
                setFilters={setAuditFilters}
                loading={loading}
              />
            )}
            {activeTab === 'architecture' && <ArchitectureTab data={tabData.architecture} />}
          </main>
        )}

        {/* Minimal Footer */}
        <footer className="mt-10 pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-500">
          <span>
            Gemini Enterprise &amp; NotebookLM Usage Analytics · Zero-Collision BigQuery Pipeline + Executive Command Center
          </span>
          <span className="font-mono">
            Project: {health?.project_id || '—'} · Mode: {mode} · Loopback BFF :8050
          </span>
        </footer>
      </div>
    </div>
  )
}
