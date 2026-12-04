import React from 'react'
import { Database, Layers, CheckCircle2, Clock } from 'lucide-react'

export default function ArchitectureTab({ data }) {
  const health = data?.health || {}
  const comparison = data?.comparison || []

  return (
    <div className="space-y-6">
      {/* Live Pipeline Health */}
      <div className="bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/50 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
                Live BigQuery Pipeline Health &amp; Telemetry Verification
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Active BigQuery connection verified via server-side BFF using parameterized GoogleSQL.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300">
            <Clock className="w-3.5 h-3.5" />
            BQ Latency: {health.query_latency_ms ?? '—'} ms
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="p-4 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Connected GCP Project</div>
            <div className="font-mono text-sm font-semibold text-zinc-950 dark:text-zinc-50 mt-1">
              {health.project_id || '—'}
            </div>
          </div>
          <div className="p-4 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Provisioned Analytics Datasets</div>
            <div className="font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400 mt-1">
              {health.provisioned_analytics_datasets ?? 0} datasets active
            </div>
          </div>
          <div className="p-4 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Live Project GE Audit Rows</div>
            <div className="font-mono text-sm font-semibold text-blue-600 dark:text-blue-400 mt-1">
              {health.live_ge_records ?? 0} rows
            </div>
          </div>
          <div className="p-4 rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Live OTel gen_ai.* Token Rows</div>
            <div className="font-mono text-sm font-semibold text-violet-600 dark:text-violet-400 mt-1">
              {health.live_otel_token_records ?? 0} rows
            </div>
          </div>
        </div>
      </div>

      {/* Why Custom Audit-Log Analytics Remains Essential */}
      <div className="bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm overflow-hidden">
        <div className="p-5 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5">
          <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <div>
            <h3 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
              Native Console Analytics vs. Method-Isolated Real-Time BQ vs. GCS Batch
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Complementary architecture matrix for CIOs, CISOs, and Platform Engineering teams.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-zinc-100 dark:bg-zinc-900 text-xs uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="px-5 py-3">Capability</th>
                <th className="px-4 py-3">Native Console Analytics</th>
                <th className="px-4 py-3">Real-Time BQ Sinks (This Repo)</th>
                <th className="px-4 py-3">GCS Batch + External Table</th>
              </tr>
            </thead>
            <tbody>
              {comparison.map((row) => (
                <tr
                  key={row.capability}
                  className="border-b border-zinc-100 dark:border-zinc-800/80 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors"
                >
                  <td className="px-5 py-3.5 font-medium text-zinc-900 dark:text-zinc-100">
                    {row.capability}
                  </td>
                  <td className="px-4 py-3.5 text-zinc-600 dark:text-zinc-400">{row.native_console}</td>
                  <td className="px-4 py-3.5 text-emerald-700 dark:text-emerald-400 font-medium">
                    {row.realtime_bq_sink}
                  </td>
                  <td className="px-4 py-3.5 text-zinc-700 dark:text-zinc-300">{row.gcs_batch_sink}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Schema Isolation Explanation Card */}
      <div className="bg-white dark:bg-[#0c0c0f] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-sm p-6">
        <div className="flex items-center gap-2 mb-3">
          <Database className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
            Zero-Collision Dual-Log Ingestion Architecture (Dec 2026)
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
          <div className="p-4 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800">
            <div className="font-semibold text-zinc-900 dark:text-zinc-100 mb-1">
              1. Three Distinct Cloud Logging Streams
            </div>
            Captures <code className="text-blue-600 dark:text-blue-400">gemini_enterprise_user_activity</code> (18 RPC methods),{' '}
            <code className="text-violet-600 dark:text-violet-400">notebooklm_enterprise_user_activity</code> (9 methods), and{' '}
            <code className="text-emerald-600 dark:text-emerald-400">gen_ai.client.inference.operation.details</code> (real token counts).
          </div>
          <div className="p-4 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800">
            <div className="font-semibold text-zinc-900 dark:text-zinc-100 mb-1">
              2. Method-Isolated Partitioned Datasets
            </div>
            Isolates each RPC method into its own BigQuery dataset with dataset-scoped writer IAM, permanently eliminating streaming schema collision errors across polymorphic payloads.
          </div>
          <div className="p-4 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800">
            <div className="font-semibold text-zinc-900 dark:text-zinc-100 mb-1">
              3. Unified Views &amp; Executive Decision Mart
            </div>
            Reconstructs <code className="text-zinc-900 dark:text-zinc-200">ge_transformed.ge_logs</code>,{' '}
            <code className="text-zinc-900 dark:text-zinc-200">nlm_transformed.nlm_logs</code>, and{' '}
            <code className="text-zinc-900 dark:text-zinc-200">v_exec_*</code> views using native <code className="text-zinc-900 dark:text-zinc-200">TO_JSON</code> + case-safe <code className="text-zinc-900 dark:text-zinc-200">COALESCE</code>.
          </div>
        </div>
      </div>
    </div>
  )
}
