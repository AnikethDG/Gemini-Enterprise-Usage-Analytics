import React, { useState } from 'react'
import {
  Search,
  Eye,
  EyeOff,
  X,
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
} from 'lucide-react'
import KpiCard from './KpiCard.jsx'

const countFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const fmtNum = (n) => n == null ? '—' : countFormat.format(n)
const maskEmails = (text) => String(text ?? '').replace(/\S+/g, (word) => word.includes('@') ? '[email hidden]' : word)

const categories = new Map([
  ['SAFETY_OVERRIDE', 'Safety flags'],
  ['MODEL_ARMOR_DISPUTE', 'Model Armor disputes'],
  ['API_ERROR', 'API errors'],
  ['ADMIN_CHANGE', 'Admin events'],
  ['AGENT_LIFECYCLE', 'Agent changes'],
  ['FILE_INGESTION', 'File activity'],
  ['ANSWER_SKIPPED', 'Skipped answers'],
  ['FEEDBACK', 'User events and feedback'],
])

const eventTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

function dateLabel(timestamp) {
  const date = Date.parse(timestamp)
  return Number.isFinite(date) ? eventTime.format(date) : '—'
}

function EventDetails({ row, account, onClose }) {
  const isNotebook = row.product === 'nlm'
  const status = row.is_error ? `Error (code ${row.status_code ?? '—'})` : row.severity || '—'
  const details = [
    ['Product', isNotebook ? 'NotebookLM Enterprise' : 'Gemini Enterprise'],
    ['Log status', status],
    ['Model', row.model_used],
    ['Agent', row.agent_name],
    ['References', row.grounding_reference_count],
    ['Answer status', row.answer_state],
  ]
  const notes = [
    ['Prompt', row.userQuery],
    ['Response excerpt', row.serviceTextReply],
    [`Status message (code ${row.status_code ?? '—'})`, row.status_message],
    ['Feedback', [row.feedback_type, row.feedback_source].filter(Boolean).join(' · ')],
    ['Feedback reasons', row.feedback_reasons],
    ['Feedback comment', row.feedback_comment],
    [isNotebook ? 'Empty answer reason' : 'Skip reasons', row.skipped_reasons],
    ['Model Armor dispute', row.model_armor_dispute_label],
  ]

  return (
    <aside id="event-details" aria-labelledby="event-detail-title" className="order-first lg:order-last w-full lg:w-1/3 min-w-0 p-5 border-b lg:border-b-0 lg:border-l border-zinc-200 dark:border-zinc-800 space-y-4 [overflow-wrap:anywhere]">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">{dateLabel(row.timestamp)} UTC</p>
          <h4 id="event-detail-title" className="text-base font-semibold text-zinc-950 dark:text-zinc-50 mt-1">
            {maskEmails(row.methodName) || 'Event details'}
          </h4>
        </div>
        <button
          type="button"
          aria-label="Close details panel"
          onClick={onClose}
          className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <dl className="grid grid-cols-2 gap-3 text-xs">
        <div className="col-span-2">
          <dt className="text-zinc-600 dark:text-zinc-400">
            Account{row.is_service_agent ? ' (Google-managed service agent)' : ''}
          </dt>
          <dd className="font-mono mt-1">{account}</dd>
        </div>
        {details.map(([label, value]) => (
          <div key={label}>
            <dt className="text-zinc-600 dark:text-zinc-400">{label}</dt>
            <dd className="mt-1 font-medium">{maskEmails(value) || '—'}</dd>
          </div>
        ))}
      </dl>

      {notes.map(([label, value]) => value ? (
        <div key={label} className="pt-3 border-t border-zinc-200 dark:border-zinc-800">
          <div className="text-xs text-zinc-600 dark:text-zinc-400 mb-1">{label}</div>
          <p className="text-sm text-zinc-900 dark:text-zinc-100 leading-relaxed whitespace-pre-wrap">{maskEmails(value)}</p>
        </div>
      ) : null)}

      <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs font-mono space-y-1.5 text-zinc-600 dark:text-zinc-400">
        <div>Category: {maskEmails(row.governance_category) || '—'}</div>
        {isNotebook ? (
          <div>Notebook ID: {maskEmails(row.session_id) || '—'}</div>
        ) : (
          <>
            <div>Engine: {maskEmails(row.engine_id) || '—'}</div>
            <div>Session: {maskEmails(row.session_id) || '—'}</div>
          </>
        )}
        <div>Attribution: {maskEmails(row.serviceAttributionToken) || '—'}</div>
        {row.agent_spiffe_id && <div>SPIFFE ID: {maskEmails(row.agent_spiffe_id)}</div>}
        {row.ignore_jailbreaking_flag && <div>ignore_jailbreaking_flag: true</div>}
        {row.ignore_adversarial_flag && <div>ignore_adversarial_flag: true</div>}
        {Number(row.coscientist_tokens) > 0 && <div>Co-Scientist tokens: {fmtNum(row.coscientist_tokens)}</div>}
      </div>
    </aside>
  )
}

export default function AuditTab({ data, filters, setFilters, loading }) {
  const [selectedKey, setSelectedKey] = useState(null)
  const [searchText, setSearchText] = useState(filters.q || '')
  const summary = data?.summary || {}
  const rows = data?.rows || []
  const totalMatching = Number(summary.total_matching || 0)
  const page = Number(filters.page || 1)
  const pageSize = Number(filters.page_size || 25)
  const totalPages = Math.max(1, Math.ceil(totalMatching / pageSize))
  const lastPage = Math.min(totalPages, 500) // The audit API accepts page numbers up to 500.
  const rowKey = (row, idx) => `${page}-${idx}-${row.timestamp}-${row.methodName}`
  const selectedRow = !loading && rows.find((row, idx) => rowKey(row, idx) === selectedKey)

  React.useEffect(() => {
    if (!selectedKey) return
    const close = event => { if (event.key === 'Escape') setSelectedKey(null) }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [selectedKey])

  // Never show the previous unmasked account while a masked response is pending.
  const accountLabel = (row) => {
    if (data?.pii_masked === true && row.userIamPrincipal?.includes('@')) {
      return row.is_service_agent ? 'Platform agent' : row.userIamPrincipal.endsWith('gserviceaccount.com') ? 'Service account' : 'User account'
    }
    if (data?.pii_masked === true || (filters.unmask && data?.pii_masked === false)) {
      return row.userIamPrincipal === '<elided>' ? 'Withheld' : row.userIamPrincipal || '—'
    }
    return 'Hidden'
  }

  const updateFilters = (changes) => {
    setSelectedKey(null)
    setFilters((previous) => ({ ...previous, page: 1, ...changes }))
  }
  const filtered = filters.q || filters.product !== 'all' || filters.category !== 'all' || filters.method

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <KpiCard
          title="Admin events"
          value={fmtNum(summary.admin_changes)}
          subtitle="Access and configuration changes, notebook shares and deletions"
        />
        <KpiCard
          title="Agent changes"
          value={fmtNum(summary.agent_lifecycle_events)}
          subtitle="Requests to create, update or delete agents"
        />
        <KpiCard
          title="File activity"
          value={fmtNum(summary.file_uploads)}
          subtitle="Context files, uploads and batch imports"
        />
        <KpiCard
          title="API errors"
          value={fmtNum(summary.api_errors)}
          subtitle="Calls classified as errors, excluded from usage totals"
        />
        <KpiCard
          title="Safety flags"
          value={fmtNum(summary.safety_events)}
          subtitle="Requests with jailbreak or adversarial filtering flags"
        />
      </div>

      <section
        aria-labelledby="audit-table-title"
        aria-busy={loading}
        className="paper !p-0 overflow-hidden"
      >
        <div className="p-[var(--space)] space-y-4 border-b border-[var(--rule)]">
          <div>
            <h3 id="audit-table-title" className="panel-heading" aria-live="polite">
              {loading ? 'Updating audit events…' : `${fmtNum(totalMatching)} matching audit ${totalMatching === 1 ? 'event' : 'events'}`}
            </h3>
            <p className="panel-note">
              Each event has one category. Select a row to review available request and response details.
            </p>
          </div>
          <div className="relative z-30 flex flex-wrap items-center gap-3">
            <form
              role="search"
              className="flex items-center gap-2 flex-1 min-w-[min(100%,280px)]"
              onSubmit={(event) => {
                event.preventDefault()
                if (!loading && searchText.trim() !== filters.q) updateFilters({ q: searchText.trim() })
              }}
            >
              <input
                type="search"
                aria-label="Search prompts, methods, agents, feedback and status messages"
                placeholder="Search prompts, methods or agents"
                maxLength={120}
                value={searchText}
                disabled={loading}
                onChange={(e) => setSearchText(e.target.value)}
                className="flex-1 min-w-0 px-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
              <button
                type="submit"
                disabled={loading || searchText.trim() === filters.q}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-[#2359c4] hover:bg-blue-800 text-white disabled:opacity-60 transition-colors"
              >
                <Search className="w-4 h-4" />
                Search
              </button>
            </form>
            <select
              aria-label="Filter by product"
              value={filters.product}
              disabled={loading}
              onChange={(e) => updateFilters({ product: e.target.value })}
              className="w-full sm:w-auto px-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 disabled:opacity-60"
            >
              <option value="all">All products</option>
              <option value="ge">Gemini Enterprise</option>
              <option value="nlm">NotebookLM Enterprise</option>
            </select>
            <select
              aria-label="Filter by governance category"
              value={filters.category}
              disabled={loading}
              onChange={(e) => updateFilters({ category: e.target.value })}
              className="w-full sm:w-auto px-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 disabled:opacity-60"
            >
              <option value="all">All categories</option>
              {Array.from(categories, ([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <button
              type="button"
              disabled={loading}
              onClick={() => updateFilters({ unmask: !filters.unmask, page })}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border transition-colors disabled:opacity-50 ${
                filters.unmask
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                  : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              {filters.unmask ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              {filters.unmask ? 'Mask accounts' : 'Reveal accounts'}
            </button>
            {filtered && (
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setSearchText('')
                  updateFilters({ product: 'all', category: 'all', method: '', q: '' })
                }}
                className="text-sm text-[#2359c4] dark:text-blue-300 hover:underline disabled:opacity-50"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col lg:flex-row">
          <div className={`${selectedRow ? 'w-full lg:w-2/3' : 'w-full'} min-w-0 transition-all duration-300`}>
            <div className="overflow-auto max-h-[600px]">
              <table aria-labelledby="audit-table-title" className="w-full text-sm text-left">
                <thead className="sticky top-0 z-10 bg-zinc-100 dark:bg-zinc-900 text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                  <tr>
                    <th className="px-4 py-3">Time (UTC)</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Method</th>
                    <th className="px-4 py-3">Account</th>
                    <th className="px-4 py-3">Prompt or event</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-10 text-center text-zinc-500 dark:text-zinc-400">
                        {loading ? 'Loading events…' : page > 1 ? 'No events on this page. Return to the first page.' : filtered ? 'No matching events. Clear the filters or try a longer date range.' : 'No audit events recorded. Try a longer date range.'}
                      </td>
                    </tr>
                  ) : rows.map((row, idx) => {
                    const key = rowKey(row, idx)
                    const isSelected = selectedRow === row
                    const date = dateLabel(row.timestamp)
                    return (
                      <tr
                        key={key}
                        onClick={() => { if (!loading) setSelectedKey(isSelected ? null : key) }}
                        className={`border-b border-zinc-100 dark:border-zinc-800/80 cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50 dark:bg-blue-900/40' : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/70'
                        }`}
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={loading}
                            aria-expanded={isSelected}
                            aria-controls={isSelected ? 'event-details' : undefined}
                            aria-label={`Event details for ${maskEmails(row.methodName)} at ${date}`}
                            className="tabular-nums text-xs text-[#2359c4] dark:text-blue-300 hover:underline"
                          >
                            {date}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          {categories.get(row.governance_category) || 'Interaction'}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                          {maskEmails(row.methodName)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-zinc-600 dark:text-zinc-300 max-w-[220px] truncate">
                          {accountLabel(row)}
                        </td>
                        <td className="px-4 py-3 text-zinc-800 dark:text-zinc-200 max-w-xs truncate">
                          {maskEmails(row.userQuery || row.feedback_comment || row.status_message || row.agent_name) || '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap gap-3 items-center justify-between text-xs text-zinc-600 dark:text-zinc-400">
              <span>
                Page {fmtNum(page)} of {fmtNum(lastPage)}
                {totalPages > lastPage ? ' · Narrow the filters to see more results.' : ''}
              </span>
              <div className="flex items-center gap-1">
                {[
                  ['First page', ChevronsLeft, 1],
                  ['Previous page', ChevronLeft, page - 1],
                  ['Next page', ChevronRight, page + 1],
                  ['Last page', ChevronsRight, lastPage],
                ].map(([label, Icon, target]) => (
                  <button
                    key={label}
                    type="button"
                    aria-label={label}
                    disabled={loading || target < 1 || target > lastPage || target === page}
                    onClick={() => updateFilters({ page: target })}
                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {selectedRow && <EventDetails row={selectedRow} account={accountLabel(selectedRow)} onClose={() => setSelectedKey(null)} />}
        </div>
      </section>
    </div>
  )
}
