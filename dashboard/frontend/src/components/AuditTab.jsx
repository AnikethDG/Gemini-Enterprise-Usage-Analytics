import React, { useState } from 'react'
import { format, parseISO } from 'date-fns'
import {
  ShieldAlert,
  KeyRound,
  Bot,
  FileUp,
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

function fmtNum(n) {
  return new Intl.NumberFormat('en-US').format(Math.round(Number(n || 0)))
}

const CATEGORY_BADGES = {
  SAFETY_OVERRIDE: 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400',
  ADMIN_CHANGE: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  AGENT_LIFECYCLE: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400',
  FILE_INGESTION: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400',
  ANSWER_SKIPPED: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400',
  FEEDBACK: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  INTERACTION: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
}

export default function AuditTab({ data, filters, setFilters, loading }) {
  const [selectedRow, setSelectedRow] = useState(null)
  const summary = data?.summary || {}
  const rows = data?.rows || []
  const totalMatching = Number(summary.total_matching || 0)
  const page = Number(filters.page || 1)
  const pageSize = Number(filters.page_size || 25)
  const totalPages = Math.max(1, Math.ceil(totalMatching / pageSize))

  return (
    <div className="space-y-6">
      {/* CISO Governance KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          title="Safety / Jailbreak Flags"
          value={fmtNum(summary.safety_events)}
          icon={ShieldAlert}
          accent="rose"
          subtitle="Tracks ignore_jail_breaking_query & adversarial blocks"
        />
        <KpiCard
          title="Admin & IAM Changes"
          value={fmtNum(summary.admin_changes)}
          icon={KeyRound}
          accent="amber"
          subtitle="SetIamPolicy, UpdateEngine, UpdateDataConnector, ShareNotebook"
        />
        <KpiCard
          title="Agent Lifecycle Events"
          value={fmtNum(summary.agent_lifecycle_events)}
          icon={Bot}
          accent="violet"
          subtitle="CreateAgent, UpdateAgent, DeleteAgent audit trail"
        />
        <KpiCard
          title="Session & Source Uploads"
          value={fmtNum(summary.file_uploads)}
          icon={FileUp}
          accent="blue"
          subtitle="AddContextFile, UploadSessionFile, UploadSourceFile"
        />
      </div>

      {/* Filter Toolbar (relative z-30 ensures dropdowns stack above sticky headers) */}
      <div className="relative z-30 bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter prompts, RPC methods, or agent names..."
            value={filters.q}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value, page: 1 }))}
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>

        <select
          aria-label="Filter by product"
          value={filters.product}
          onChange={(e) => setFilters((f) => ({ ...f, product: e.target.value, page: 1 }))}
          className="px-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
        >
          <option value="all">All Products</option>
          <option value="ge">Gemini Enterprise</option>
          <option value="nlm">NotebookLM Enterprise</option>
        </select>

        <select
          aria-label="Filter by governance category"
          value={filters.category}
          onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value, page: 1 }))}
          className="px-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090b] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
        >
          <option value="all">All Categories</option>
          <option value="SAFETY_OVERRIDE">Safety / Jailbreak Flags</option>
          <option value="ADMIN_CHANGE">Admin &amp; IAM Changes</option>
          <option value="AGENT_LIFECYCLE">Agent Lifecycle</option>
          <option value="FILE_INGESTION">File Uploads</option>
          <option value="ANSWER_SKIPPED">Skipped Answers</option>
          <option value="FEEDBACK">User Feedback</option>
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
          {filters.unmask ? 'PII Unmasked (Admin)' : 'PII Masked'}
        </button>
      </div>

      {/* Main Split: Forensic Table + Conditional Slide-In Inspection Panel */}
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        <div
          className={`${
            selectedRow ? 'w-full lg:w-2/3' : 'w-full'
          } transition-all duration-300 bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm overflow-hidden`}
        >
          <div className="overflow-x-auto max-h-[600px]">
            <table className="w-full text-sm text-left">
              <thead className="sticky top-0 z-10 bg-zinc-100 dark:bg-zinc-900 text-xs uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Principal</th>
                  <th className="px-4 py-3">Prompt / Event</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-zinc-500 dark:text-zinc-400">
                      No audit records match the active filter criteria.
                    </td>
                  </tr>
                ) : (
                  rows.map((r, idx) => {
                    const isSelected = selectedRow === r
                    const badgeCls =
                      CATEGORY_BADGES[r.governance_category] || CATEGORY_BADGES.INTERACTION
                    let formattedDate = r.timestamp || '—'
                    try {
                      formattedDate = format(parseISO(r.timestamp), 'MMM dd, yyyy HH:mm')
                    } catch {
                      // keep raw
                    }
                    return (
                      <tr
                        key={`${idx}-${r.timestamp}-${r.methodName}`}
                        onClick={() => setSelectedRow(r)}
                        className={`border-b border-zinc-100 dark:border-zinc-800/80 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-50 dark:bg-blue-900/40 hover:bg-blue-100 dark:hover:bg-blue-900/60'
                            : 'hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                        }`}
                      >
                        <td className="px-4 py-3 font-mono text-xs whitespace-nowrap text-zinc-600 dark:text-zinc-400">
                          {formattedDate}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${badgeCls}`}>
                            {r.governance_category}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                          {r.methodName}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                          {r.userIamPrincipal}
                        </td>
                        <td className="px-4 py-3 text-zinc-800 dark:text-zinc-200 max-w-xs truncate">
                          {r.userQuery || r.feedback_comment || r.agent_name || '—'}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Icon-Only Pagination Controls */}
          <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>
              Showing page <strong className="font-mono text-zinc-900 dark:text-zinc-100">{page}</strong> of{' '}
              <strong className="font-mono text-zinc-900 dark:text-zinc-100">{totalPages}</strong> ({fmtNum(totalMatching)} records)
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

        {/* Forensic Inspection Side Panel */}
        {selectedRow && (
          <aside className="w-full lg:w-1/3 bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  Forensic Audit Record
                </span>
                <h4 className="text-base font-semibold text-zinc-950 dark:text-zinc-50 mt-0.5">
                  {selectedRow.methodName}
                </h4>
              </div>
              <button
                type="button"
                aria-label="Close details panel"
                onClick={() => setSelectedRow(null)}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-zinc-500 dark:text-zinc-400">Principal</div>
                <div className="font-mono text-zinc-900 dark:text-zinc-100 mt-0.5 break-all">
                  {selectedRow.userIamPrincipal}
                </div>
              </div>
              <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-zinc-500 dark:text-zinc-400">Model / Surface</div>
                <div className="font-mono text-zinc-900 dark:text-zinc-100 mt-0.5">
                  {selectedRow.model_used || selectedRow.product}
                </div>
              </div>
              <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-zinc-500 dark:text-zinc-400">Agent</div>
                <div className="text-zinc-900 dark:text-zinc-100 mt-0.5 font-medium">
                  {selectedRow.agent_name || '—'}
                </div>
              </div>
              <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-zinc-500 dark:text-zinc-400">Grounding Citations</div>
                <div className="font-mono text-zinc-900 dark:text-zinc-100 mt-0.5">
                  {selectedRow.grounding_reference_count ?? 0} refs · {selectedRow.answer_state || 'OK'}
                </div>
              </div>
            </div>

            {selectedRow.userQuery && (
              <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">User Prompt / Query</div>
                <p className="text-xs text-zinc-900 dark:text-zinc-100 leading-relaxed whitespace-pre-wrap">
                  {selectedRow.userQuery}
                </p>
              </div>
            )}

            {selectedRow.serviceTextReply && (
              <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">Service Reply Excerpt</div>
                <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">
                  {selectedRow.serviceTextReply}
                </p>
              </div>
            )}

            {(selectedRow.skipped_reasons || selectedRow.feedback_comment) && (
              <div className="p-3 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs">
                <div className="font-medium text-amber-800 dark:text-amber-300 mb-1">Diagnostic Signal</div>
                <div className="font-mono text-amber-900 dark:text-amber-200 break-all">
                  {selectedRow.skipped_reasons || selectedRow.feedback_comment}
                </div>
              </div>
            )}

            <div className="p-3 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] font-mono space-y-1 text-zinc-500 dark:text-zinc-400">
              <div>Engine: {selectedRow.engine_id || '—'}</div>
              <div>Session: {selectedRow.session_id || '—'}</div>
              <div>Attribution: {selectedRow.serviceAttributionToken || '—'}</div>
              {Number(selectedRow.coscientist_tokens || 0) > 0 && (
                <div>Co-Scientist Tokens: {fmtNum(selectedRow.coscientist_tokens)}</div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
