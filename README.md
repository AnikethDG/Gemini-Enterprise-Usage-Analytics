# Gemini Enterprise & NotebookLM Enterprise Usage Analytics

Production-grade observability, real-time BigQuery & GCS batch ingestion pipelines, and an **Executive Analytics Web UI** for **Google Cloud Gemini Enterprise** and **Gemini Notebook for business (NotebookLM Enterprise)** — without custom client-side instrumentation.

---

## Why This Architecture Matters (Even With Native Console Analytics)

Gemini Enterprise includes a built-in Looker-powered console dashboard (`Gemini Enterprise > App > Analytics`). However, regulated enterprises and CIO/CFO stakeholders rely on this **Audit Log -> BigQuery** pipeline to close critical production gaps:

| Capability | Native Console Analytics | This Pipeline + Executive UI |
| :--- | :--- | :--- |
| **Freshness** | ~6-hour refresh delay | **Near real-time (2–3 min Day-0 schema init; <10s steady state)** via BigQuery streaming sinks |
| **Retention & Export** | 30-day API export cap (max 5 calls/day) | **Unlimited** BigQuery retention & GCS archival |
| **CMEK Encryption** | App metrics unavailable with CMEK | **Full CMEK support** on BigQuery & Cloud Storage |
| **HR / Department Joins** | User-Level tab requires allowlist; no HR joins | **Native SQL joins** with Okta, Workday, and Cloud Billing for license reclamation & BU ROI |
| **Forensic Visibility** | Aggregated counts only | **Full prompts, replies, grounding citations, `skipped_reasons`, and jailbreak/adversarial flags** |
| **Token usage (`gen_ai.*`)** | Pooled quota bars only | **Real input, output, reasoning, and cache-read token counts** via `gen_ai.client.inference.operation.details` + `CoscientistRunCompletion` |
| **NotebookLM Enterprise** | Project-level create/share/audio counts | **9 isolated methods** via `notebooklm_enterprise_user_activity` |

---

## Architecture Overview (Dec 2026 Log Streams)

1. **Multi-Stream Cloud Logging Capture**:
   - `discoveryengine.googleapis.com%2Fgemini_enterprise_user_activity` — **18 RPC methods** (`Search`, `Assist`, `StreamAssist`, `AnswerQuery`, `WriteUserEvent`, `CreateAgent`, `UpdateAgent`, `DeleteAgent`, `CoscientistRunCompletion`, `SetIamPolicy`, `UpdateEngine`, `UpdateProject`, `UpdateDataConnector`, `AddContextFile`, `UploadSessionFile`, `GenerateGroundedContent`, `CreateEngine`, `CreateAgentRequest`).
   - `discoveryengine.googleapis.com%2Fnotebooklm_enterprise_user_activity` — **9 methods** (`CreateNotebook`, `ShareNotebook`, `DeleteNotebook`, `BatchDeleteNotebooks`, `GetNotebook`, `BatchCreateSources`, `UploadSourceFile`, `InteractSources`, `GenerateFreeFormStreamed`).
   - `discoveryengine.googleapis.com%2Fgen_ai.*` — **OpenTelemetry GenAI inference details** capturing real `gen_ai.usage.input_tokens`, `output_tokens`, `reasoning_output_tokens`, and `cache_read.input_tokens`.
   - **Companion streams** (enabled by default, overridable via `ENABLE_*` flags): `discoveryengine.googleapis.com%2Fapi_errors`, `discoveryengine.googleapis.com%2Fconnector_activity`, and `businessaicode.googleapis.com%2Finference_response` (AI developer tools / 3P model tokens).
2. **Method-Isolated Partitioned Datasets**: Eliminates BigQuery streaming schema collisions across polymorphic RPC payloads with least-privilege dataset-scoped IAM.
3. **Deduplicated Unified Views & Executive Decision Mart**: Deploys `ge_transformed.ge_logs`, `nlm_transformed.nlm_logs`, `ge_transformed.v_exec_genai_token_usage` (with Cloud `trace` correlation to attribute real OTel token usage back to individual IAM principals), `ge_transformed.v_exec_user_adoption`, and `v_exec_*` executive views cleanly on Day 0, deduplicating at-least-once streaming retries by `insertId` and separating `is_error` and Google-managed service-agent (`@gcp-sa-*`) rows from adoption totals.
4. **Executive dashboard**: A React and ECharts interface with a local Python service. Review account reach, completed answers, source coverage and ratings before considering a paid rollout.

---

## Quick Start (5 Minutes)

### 1. Enable Usage Audit Logging (App, Agents & NotebookLM)

```bash
export PROJECT_ID="YOUR_GCP_PROJECT_ID"
export APP_ID="YOUR_GEMINI_ENTERPRISE_APP_ID"   # Comma-separated for multiple apps
export LOCATION="global"                         # global, us, or eu
export ENABLE_ALL_AGENTS="true"                  # Also enables Workflow Builder & Deep Research agent logs
export SENSITIVE_LOGGING="true"                  # Set false for metadata-only compliance mode

./enable_audit_logging.sh
```

### 2. Deploy Real-Time BigQuery Sinks & Executive Views (Recommended)

See [`bigquery_realitime_sink/README.md`](./bigquery_realitime_sink/README.md) for full details, or run:

```bash
export BQ_LOCATION="US"
./bigquery_realitime_sink/setup_user_logs_raw.sh
./bigquery_realitime_sink/setup_transformed_views.sh
```

### 3. (Optional) Deploy Low-Cost GCS Batch Archival Pipeline

See [`gcs_batch_sink/README.md`](./gcs_batch_sink/README.md):

```bash
./gcs_batch_sink/deploy_gcs_pipeline.sh
```

### 4. Launch the executive dashboard

```bash
# Set PILOT_TRAFFIC=true when the project contains scripted tests.
GCP_PROJECT_ID="<GCP-PROJECT-ID>" MASK_PROJECT_ID=true ./dashboard/start_dashboard.sh
```

Open http://127.0.0.1:8050. The dashboard uses the configured project's analytics tables only. After changing frontend source, run `npm run build` in `dashboard/frontend` before starting the server. Keep this local application on loopback; account masking is a display preference, not an authorization boundary.

- **Profile:** `DASHBOARD_VIEWER_NAME` defaults to the workstation username. Set `DASHBOARD_VIEWER_EMAIL` only on a private local instance to show the viewer’s own email in the menu. These display values do not authenticate the user. The menu includes documentation, an email draft for feedback and application information. Only theme and reporting period use browser `sessionStorage` for the life of the tab.
- **Overview:** reach counts distinct mapped accounts across Gemini Enterprise and NotebookLM against directory allocations. Service accounts are not employees. Answer delivery includes failed answer requests in the denominator, while source coverage counts only completed answers. Feedback is the share of positive ratings among submitted ratings, not a satisfaction survey.
- **Adoption:** active users by day, week (Monday to Sunday) and month, split into new and returning; running reach against purchased seats; users by capability; days active per user; the path from purchased seats to repeat use; how concentrated requests are among the most active users; seat use by department; and 7-day and 28-day retention, growth and churn. Active users, retention, growth, churn and seats follow the definitions of the Adoption tab in Gemini Enterprise Analytics. The other measures are additions. Seat counts come from the department directory table.
- **Usage & quality:** answers delivered, source coverage, search requests, activity by type, ratings by day, reasons for negative ratings and skipped answers, and the prompts to review.
- **Agents & NotebookLM:** agent activity and answer status, model selection and daily token use, with a NotebookLM section for notebooks, sources and sharing.
- **Value:** adjust proposed license price, labor cost, net minutes saved per task and share of time reused. The break-even volume is a planning threshold, not an estimate of realized returns. Validate it with task timings and quality reviews.
- **Users and Activity review:** compare individual accounts, and search the audit events behind each figure. Reporting sources are linked from the page footer.

---

## Official Documentation

- [Gemini Enterprise: Set up usage audit logs](https://docs.cloud.google.com/gemini/enterprise/docs/set-up-usage-audit-logs)
- [Gemini Enterprise: Manage observability settings](https://docs.cloud.google.com/gemini/enterprise/docs/manage-observability-settings)
- [Gemini Notebook for business: Set up usage audit logs](https://docs.cloud.google.com/gemini/enterprise/notebooklm-enterprise/docs/set-up-usage-audit-logs-for-nblme)
- [Gemini Enterprise: View analytics](https://docs.cloud.google.com/gemini/enterprise/docs/view-analytics)
