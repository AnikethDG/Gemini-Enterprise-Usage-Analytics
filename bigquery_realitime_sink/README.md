# Real-Time BigQuery Sink: Usage Analytics

Automates provisioning of method-isolated BigQuery datasets, Cloud Logging sinks, least-privilege dataset-scoped IAM bindings, Day-0 unified views, and Executive KPI mart views for **Gemini Enterprise** and **Gemini Notebook for business (NotebookLM Enterprise)**.

## Key Engineering Highlights

- **Zero Schema Collisions**: Routes each Discovery Engine RPC method to a dedicated time-partitioned BigQuery dataset, then unifies payloads with `TO_JSON` + case-safe `COALESCE` in `ge_transformed.ge_logs` and `nlm_transformed.nlm_logs`.
- **Dec 2026 Multi-Stream Coverage**:
  - **18 Gemini Enterprise RPC methods** (`gemini_enterprise_user_activity`) including `DeleteAgent`, `UpdateProject`, `WriteUserEvent`, and `CoscientistRunCompletion`.
  - **OpenTelemetry GenAI Token Sink** (`discoveryengine.googleapis.com%2Fgen_ai.*`) capturing real `gen_ai.usage.input_tokens`, `output_tokens`, `reasoning_output_tokens`, and `cache_read.input_tokens`.
  - **9 Gemini Notebook for business methods** (`notebooklm_enterprise_user_activity`) including `DeleteNotebook`, `BatchCreateSources`, and `UploadSourceFile`.
  - **Companion streams** (enabled by default; toggle with `ENABLE_API_ERRORS_SINK`, `ENABLE_CONNECTOR_ACTIVITY_SINK`, `ENABLE_AI_DEV_TOKENS_SINK`): `api_errors`, `connector_activity`, and `businessaicode.googleapis.com%2Finference_response`.
- **Deduplication & Error Separation**: Deduplicates at-least-once Cloud Logging streaming retries by `insertId` + UTC date (`QUALIFY ROW_NUMBER()`), and exposes `is_error`, `status_code`, `status_message`, and `is_service_agent` (`@gcp-sa-*`) so failed RPCs and platform service agents are excluded from human adoption totals.
- **Day-0 Safe Deployment**: Pre-creates partitioned placeholder tables so all views compile cleanly even before the first live log event arrives.
- **Least-Privilege IAM**: Grants dataset-scoped `WRITER` ACL permissions to each sink's writer identity rather than project-wide BigQuery Data Editor.

## Deployment

### Interactive Wizard

```bash
./interactive_runner.sh
```

### Non-Interactive / CI Deployment

```bash
export PROJECT_ID="YOUR_GCP_PROJECT_ID"
export APP_ID="YOUR_APP_ID"
export LOCATION="global"          # global, us, or eu
export BQ_LOCATION="US"
export ENABLE_ALL_AGENTS="true"

../enable_audit_logging.sh
./setup_user_logs_raw.sh
./setup_transformed_views.sh
```

## Example Executive SQL Queries

### 1. Daily Adoption, Model Routing & Grounding Coverage

```sql
SELECT
  DATE(timestamp) AS activity_date,
  COUNT(DISTINCT userIamPrincipal) AS dau,
  COUNT(*) AS total_interactions,
  ROUND(100.0 * SAFE_DIVIDE(COUNTIF(answer_state = 'SUCCEEDED'), GREATEST(COUNTIF(answer_state IS NOT NULL), 1)), 1) AS answer_success_pct
FROM `YOUR_GCP_PROJECT_ID.ge_transformed.ge_logs`
WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 30 DAY)
  AND NOT is_error
  AND NOT is_service_agent
GROUP BY activity_date
ORDER BY activity_date DESC;
```

### 2. Real-Time OTel Token Consumption & Prompt Cache Savings

```sql
SELECT
  activity_date,
  agent_name,
  SUM(input_tokens) AS total_input_tokens,
  SUM(output_tokens) AS total_output_tokens,
  SUM(reasoning_output_tokens) AS total_reasoning_tokens,
  SUM(cache_read_input_tokens) AS total_cache_read_tokens
FROM `YOUR_GCP_PROJECT_ID.ge_transformed.v_exec_genai_token_usage`
GROUP BY activity_date, agent_name
ORDER BY activity_date DESC;
```

### 3. Gemini Notebook for business Collaboration Metrics

```sql
SELECT
  methodName,
  COUNT(*) AS events,
  COUNT(DISTINCT userIamPrincipal) AS unique_users
FROM `YOUR_GCP_PROJECT_ID.nlm_transformed.nlm_logs`
WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 30 DAY)
  AND NOT is_error
  AND NOT is_service_agent
GROUP BY methodName
ORDER BY events DESC;
```
