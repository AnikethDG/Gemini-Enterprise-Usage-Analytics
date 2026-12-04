# Gemini Enterprise & NotebookLM Enterprise Usage Analytics

Production-grade observability, real-time BigQuery & GCS batch ingestion pipelines, and an **Executive Analytics Web UI** for **Google Cloud Gemini Enterprise** and **Gemini Notebook for business (NotebookLM Enterprise)** — without custom client-side instrumentation.

---

## Why This Architecture Matters (Even With Native Console Analytics)

Gemini Enterprise includes a built-in Looker-powered console dashboard (`Gemini Enterprise > App > Analytics`). However, regulated enterprises and CIO/CFO stakeholders rely on this **Audit Log -> BigQuery** pipeline to close critical production gaps:

| Capability | Native Console Analytics | This Pipeline + Executive UI |
| :--- | :--- | :--- |
| **Freshness** | ~6-hour refresh delay | **Near real-time (<5s)** via BigQuery streaming sinks |
| **Retention & Export** | 30-day API export cap (max 5 calls/day) | **Unlimited** BigQuery retention & GCS archival |
| **CMEK Encryption** | App metrics unavailable with CMEK | **Full CMEK support** on BigQuery & Cloud Storage |
| **HR / Department Joins** | User-Level tab requires allowlist; no HR joins | **Native SQL joins** with Okta, Workday, and Cloud Billing for license reclamation & BU ROI |
| **Forensic Visibility** | Aggregated counts only | **Full prompts, replies, grounding citations, `skipped_reasons`, and jailbreak/adversarial flags** |
| **Tokenomics (`gen_ai.*`)** | Pooled quota bars only | **Real input, output, reasoning, and cache-read token counts** via `gen_ai.client.inference.operation.details` + `CoscientistRunCompletion` |
| **NotebookLM Enterprise** | Project-level create/share/audio counts | **9 isolated methods** via `notebooklm_enterprise_user_activity` |

---

## Architecture Overview (Dec 2026 Log Streams)

1. **Three Distinct Cloud Logging Streams**:
   - `discoveryengine.googleapis.com%2Fgemini_enterprise_user_activity` — **18 RPC methods** (`Search`, `Assist`, `StreamAssist`, `AnswerQuery`, `WriteUserEvent`, `CreateAgent`, `UpdateAgent`, `DeleteAgent`, `CoscientistRunCompletion`, `SetIamPolicy`, `UpdateEngine`, `UpdateProject`, `UpdateDataConnector`, `AddContextFile`, `UploadSessionFile`, `GenerateGroundedContent`, `CreateEngine`, `CreateAgentRequest`).
   - `discoveryengine.googleapis.com%2Fnotebooklm_enterprise_user_activity` — **9 methods** (`CreateNotebook`, `ShareNotebook`, `DeleteNotebook`, `BatchDeleteNotebooks`, `GetNotebook`, `BatchCreateSources`, `UploadSourceFile`, `InteractSources`, `GenerateFreeFormStreamed`).
   - `discoveryengine.googleapis.com%2Fgen_ai.*` — **OpenTelemetry GenAI inference details** capturing real `gen_ai.usage.input_tokens`, `output_tokens`, `reasoning_output_tokens`, and `cache_read.input_tokens`.
2. **Method-Isolated Partitioned Datasets**: Eliminates BigQuery streaming schema collisions across polymorphic RPC payloads with least-privilege dataset-scoped IAM.
3. **Unified Abstraction Views & Executive Decision Mart**: Deploys `ge_transformed.ge_logs`, `nlm_transformed.nlm_logs`, `ge_transformed.v_exec_genai_token_usage` (with Cloud `trace` correlation to attribute real OTel token usage back to individual IAM principals), `ge_transformed.v_exec_user_adoption`, and `v_exec_*` executive views cleanly on Day 0.
4. **Executive Usage Analytics Web UI (`dashboard/`)**: React + Vite + Tailwind + Apache ECharts frontend behind a security-hardened Python BFF on `http://127.0.0.1:8050`, featuring 7 executive modules including **Executive Overview & ROI**, **User-Level Adoption** (per-user model breadth, unique agents used, total tokens, prompt variety, Adoption Maturity Matrix, and User 360° profile drill-down), **Agents, Models & Tokens**, **Quality & Knowledge Gaps**, **NotebookLM Enterprise**, **Security & Forensic Audit**, and **Architecture & Health**.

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

### 4. Launch the Executive Usage Analytics Dashboard (`:8050`)

```bash
# Optional: Seed 90-day 5,000-seat enterprise benchmark data in BigQuery for executive demos
PROJECT_ID="YOUR_GCP_PROJECT_ID" python3 dashboard/seed_demo_bigquery.py

# Build and start the security-hardened BFF + React Executive Dashboard on 127.0.0.1:8050
GCP_PROJECT_ID="YOUR_GCP_PROJECT_ID" ./dashboard/start_dashboard.sh
```

Open **`http://127.0.0.1:8050`** in your browser and toggle between **Enterprise Demo (5K Seats)** and **Live Project Logs** directly in the top bar.

---

## Official Documentation

- [Gemini Enterprise: Set up usage audit logs](https://docs.cloud.google.com/gemini/enterprise/docs/set-up-usage-audit-logs)
- [Gemini Enterprise: Manage observability settings](https://docs.cloud.google.com/gemini/enterprise/docs/manage-observability-settings)
- [Gemini Notebook for business: Set up usage audit logs](https://docs.cloud.google.com/gemini/enterprise/notebooklm-enterprise/docs/set-up-usage-audit-logs-for-nblme)
- [Gemini Enterprise: View analytics](https://docs.cloud.google.com/gemini/enterprise/docs/view-analytics)
