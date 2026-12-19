import React from 'react'

const checkTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
})

export default function ArchitectureTab({ data }) {
  const health = data?.health || {}
  const comparison = data?.comparison || []
  const checkedAt = Date.parse(health.checked_at_utc)
  const duration = health.query_latency_ms

  return (
    <div className="space-y-6">
      <section className="paper" aria-labelledby="project-check-title">
        <h3 id="project-check-title" className="panel-heading">BigQuery project check</h3>
        <p className="panel-note">
          The check covers the whole project, regardless of date range. Check duration is not a measure of data freshness.
        </p>
        <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 pt-4 mt-4 border-t border-zinc-200 dark:border-zinc-800 text-sm">
          <div>
            <dt className="text-xs text-zinc-600 dark:text-zinc-400">Project ID</dt>
            <dd className="font-mono mt-1 [overflow-wrap:anywhere]">{health.project_id || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-600 dark:text-zinc-400">Analytics datasets found</dt>
            <dd className="font-semibold tabular-nums mt-1">{health.provisioned_analytics_datasets ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-600 dark:text-zinc-400">Last check</dt>
            <dd className="font-medium tabular-nums mt-1">
              {Number.isFinite(checkedAt) ? <time dateTime={health.checked_at_utc}>{checkTime.format(checkedAt)}</time> : 'Not available'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-600 dark:text-zinc-400">Check duration</dt>
            <dd className="font-semibold tabular-nums mt-1">
              {Number.isFinite(duration) ? `${duration.toLocaleString('en-US')} ms` : '—'}
            </dd>
          </div>
        </dl>
      </section>

      <section className="paper" aria-labelledby="data-flow-title">
        <h3 id="data-flow-title" className="panel-heading">How activity becomes a usage metric</h3>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-4 text-sm leading-relaxed">
          <li>
            <h4 className="font-semibold mb-1">1. Collect activity</h4>
            <p className="text-zinc-600 dark:text-zinc-400">
              Cloud Logging records Gemini Enterprise and NotebookLM events. Prompts and replies depend on the project’s logging settings.
            </p>
          </li>
          <li>
            <h4 className="font-semibold mb-1">2. Separate event types</h4>
            <p className="text-zinc-600 dark:text-zinc-400">
              Each API method writes to its own BigQuery dataset. This keeps fields with different formats in separate tables.
            </p>
          </li>
          <li>
            <h4 className="font-semibold mb-1">3. Count usage</h4>
            <p className="text-zinc-600 dark:text-zinc-400">
              BigQuery views remove duplicate events. Adoption totals exclude failed calls and Google-managed service agents, which remain available for audit.
            </p>
          </li>
        </ol>
        <details className="mt-5 pt-4 border-t border-zinc-200 dark:border-zinc-800 text-sm">
          <summary className="cursor-pointer font-medium text-[#2359c4] dark:text-blue-300 hover:underline">Log names and BigQuery views</summary>
          <dl className="mt-4 grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-x-6 gap-y-2 leading-relaxed text-zinc-600 dark:text-zinc-400 [overflow-wrap:anywhere]">
            <dt className="font-medium">Activity logs</dt>
            <dd>
              <code>gemini_enterprise_user_activity</code> (18 methods) and <code>notebooklm_enterprise_user_activity</code> (9 methods).
            </dd>
            <dt className="font-medium">Additional sources</dt>
            <dd>
              OpenTelemetry <code>gen_ai.*</code> token events, <code>api_errors</code>, <code>connector_activity</code> and <code>businessaicode/inference_response</code>, when enabled.
            </dd>
            <dt className="font-medium">Write permissions</dt>
            <dd>Each log sink’s writer receives access to its destination dataset. Raw tables are partitioned by date.</dd>
            <dt className="font-medium">Reporting views</dt>
            <dd>
              The default views <code>ge_transformed.ge_logs</code> and <code>nlm_transformed.nlm_logs</code> use <code>TO_JSON</code> to standardize fields and <code>insertId</code> to identify duplicates within a day. The <code>v_exec_*</code> views support reporting.
            </dd>
            <dt className="font-medium">Usage exclusions</dt>
            <dd>Events marked <code>is_error</code> or <code>is_service_agent</code> (for example, <code>@gcp-sa-*</code> accounts) do not count toward adoption.</dd>
          </dl>
        </details>
      </section>

      <section className="paper !p-0 overflow-hidden" aria-labelledby="source-comparison-title">
        <div className="p-[var(--space)] border-b border-[var(--rule)]">
          <h3 id="source-comparison-title" className="panel-heading">BigQuery supports event review, while Cloud Storage archives events in batches</h3>
          <p className="panel-note">This dashboard uses BigQuery. Reporting options depend on your configuration and permissions.</p>
        </div>
        <div className="overflow-x-auto">
          <table aria-labelledby="source-comparison-title" className="w-full min-w-[760px] text-sm text-left leading-relaxed">
            <thead className="bg-zinc-100 dark:bg-zinc-900 text-xs text-zinc-600 dark:text-zinc-400">
              <tr>
                <th className="px-5 py-3 w-1/5">Reporting need</th>
                <th className="px-4 py-3 w-1/4">Google Cloud console</th>
                <th className="px-4 py-3 text-[#2359c4] dark:text-blue-300">BigQuery streaming</th>
                <th className="px-4 py-3 w-1/4">Cloud Storage batches</th>
              </tr>
            </thead>
            <tbody>
              {comparison.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-zinc-500 dark:text-zinc-400">
                    The reporting comparison is unavailable. Refresh to try again.
                  </td>
                </tr>
              ) : comparison.map((row) => (
                <tr key={row.capability} className="align-top border-b border-zinc-100 dark:border-zinc-800/80 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors">
                  <th scope="row" className="px-5 py-3.5 font-medium text-zinc-900 dark:text-zinc-100">{row.capability}</th>
                  <td className="px-4 py-3.5 text-zinc-600 dark:text-zinc-400">{row.native_console}</td>
                  <td className="px-4 py-3.5 bg-blue-50/50 dark:bg-blue-950/20">{row.realtime_bq_sink}</td>
                  <td className="px-4 py-3.5 text-zinc-600 dark:text-zinc-400">{row.gcs_batch_sink}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
