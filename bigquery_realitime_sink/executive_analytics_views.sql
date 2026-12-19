-- =============================================================================
-- Executive Analytics Views (CIO, CFO, VP Eng & CISO Decision Mart)
-- Built directly on top of `ge_transformed.ge_logs`, `nlm_transformed.nlm_logs`,
-- and the companion Discovery Engine / AI developer tools log streams.
-- =============================================================================

-- 1. Daily Adoption & Cross-Product Engagement (GE + NotebookLM)
CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_daily_adoption` AS
WITH ge_daily AS (
  SELECT
    DATE(timestamp) AS activity_date,
    COUNT(DISTINCT IF(NOT is_error AND NOT is_service_agent AND NULLIF(userIamPrincipal, '') IS NOT NULL AND userIamPrincipal != '<elided>', userIamPrincipal, NULL)) AS ge_dau,
    COUNTIF(NOT is_error AND NOT is_service_agent) AS ge_interactions,
    COUNT(DISTINCT IF(NOT is_error AND NOT is_service_agent, session_id, NULL)) AS ge_sessions,
    COUNTIF(NOT is_error AND NOT is_service_agent AND methodName IN ('Assist', 'StreamAssist', 'AnswerQuery', 'GenerateGroundedContent')) AS assist_calls,
    COUNTIF(NOT is_error AND NOT is_service_agent AND methodName = 'Search') AS search_calls,
    COUNTIF(NOT is_error AND NOT is_service_agent AND methodName = 'WriteUserEvent' AND feedback_type IN ('LIKE', 'FEEDBACK_TYPE_POSITIVE')) AS thumbs_up,
    COUNTIF(NOT is_error AND NOT is_service_agent AND methodName = 'WriteUserEvent' AND feedback_type IN ('DISLIKE', 'FEEDBACK_TYPE_NEGATIVE')) AS thumbs_down,
    COUNTIF(NOT is_error AND NOT is_service_agent AND methodName = 'CoscientistRunCompletion') AS coscientist_runs,
    SUM(IF(NOT is_error AND NOT is_service_agent, COALESCE(coscientist_input_tokens, 0) + COALESCE(coscientist_output_tokens, 0), 0)) AS coscientist_tokens,
    COUNTIF(is_error) AS error_calls,
    COUNTIF(is_service_agent) AS service_agent_events
  FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
  WHERE timestamp IS NOT NULL
  GROUP BY activity_date
),
nlm_daily AS (
  SELECT
    DATE(timestamp) AS activity_date,
    COUNT(DISTINCT IF(NOT is_error AND NOT is_service_agent AND NULLIF(userIamPrincipal, '') IS NOT NULL AND userIamPrincipal != '<elided>', userIamPrincipal, NULL)) AS nlm_dau,
    COUNTIF(NOT is_error AND NOT is_service_agent) AS nlm_interactions,
    COUNTIF(NOT is_error AND NOT is_service_agent AND methodName = 'CreateNotebook') AS notebooks_created,
    COUNTIF(NOT is_error AND NOT is_service_agent AND methodName = 'ShareNotebook') AS notebooks_shared,
    COUNTIF(NOT is_error AND NOT is_service_agent AND methodName IN ('UploadSourceFile', 'BatchCreateSources')) AS sources_added,
    COUNTIF(is_error) AS nlm_error_calls
  FROM `${PROJECT_ID}.${NLM_TRANSFORMED_DATASET}.nlm_logs`
  WHERE timestamp IS NOT NULL
  GROUP BY activity_date
),
combined_dau AS (
  SELECT activity_date, COUNT(DISTINCT user_principal) AS total_dau
  FROM (
    SELECT DATE(timestamp) AS activity_date, userIamPrincipal AS user_principal
    FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
    WHERE timestamp IS NOT NULL AND NOT is_error AND NOT is_service_agent
      AND NULLIF(userIamPrincipal, '') IS NOT NULL AND userIamPrincipal != '<elided>'
    UNION DISTINCT
    SELECT DATE(timestamp) AS activity_date, userIamPrincipal AS user_principal
    FROM `${PROJECT_ID}.${NLM_TRANSFORMED_DATASET}.nlm_logs`
    WHERE timestamp IS NOT NULL AND NOT is_error AND NOT is_service_agent
      AND NULLIF(userIamPrincipal, '') IS NOT NULL AND userIamPrincipal != '<elided>'
  )
  GROUP BY activity_date
)
SELECT
  COALESCE(g.activity_date, n.activity_date) AS activity_date,
  COALESCE(c.total_dau, 0) AS total_dau,
  COALESCE(g.ge_dau, 0) AS ge_dau,
  COALESCE(n.nlm_dau, 0) AS nlm_dau,
  COALESCE(g.ge_interactions, 0) AS ge_interactions,
  COALESCE(n.nlm_interactions, 0) AS nlm_interactions,
  COALESCE(g.ge_sessions, 0) AS ge_sessions,
  COALESCE(g.assist_calls, 0) AS assist_calls,
  COALESCE(g.search_calls, 0) AS search_calls,
  COALESCE(g.thumbs_up, 0) AS thumbs_up,
  COALESCE(g.thumbs_down, 0) AS thumbs_down,
  COALESCE(g.coscientist_runs, 0) AS coscientist_runs,
  COALESCE(g.coscientist_tokens, 0) AS coscientist_tokens,
  COALESCE(g.error_calls, 0) AS error_calls,
  COALESCE(g.service_agent_events, 0) AS service_agent_events,
  COALESCE(n.notebooks_created, 0) AS notebooks_created,
  COALESCE(n.notebooks_shared, 0) AS notebooks_shared,
  COALESCE(n.sources_added, 0) AS sources_added,
  COALESCE(n.nlm_error_calls, 0) AS nlm_error_calls
FROM ge_daily g
FULL OUTER JOIN nlm_daily n ON g.activity_date = n.activity_date
LEFT JOIN combined_dau c ON COALESCE(g.activity_date, n.activity_date) = c.activity_date
ORDER BY activity_date DESC;

-- 2. Agent & Model Routing Breakdown (excludes service-agent & failed RPCs from invocations)
CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_agent_model_mix` AS
SELECT
  COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), IF(is_core_assistant, 'Core Assistant', 'Platform API')) AS agent_name,
  COALESCE(NULLIF(agent_kind, ''), IF(is_core_assistant, 'CORE_ASSISTANT', 'STANDARD')) AS agent_kind,
  COALESCE(NULLIF(model_used, ''), 'auto-routed') AS model_used,
  COALESCE(NULLIF(model_selection_mode, ''), 'UNSPECIFIED') AS model_selection_mode,
  COUNTIF(NOT is_error) AS invocations,
  COUNTIF(is_error) AS error_calls,
  COUNT(DISTINCT IF(NOT is_error AND NULLIF(userIamPrincipal, '') IS NOT NULL AND userIamPrincipal != '<elided>', userIamPrincipal, NULL)) AS unique_users,
  COUNT(DISTINCT IF(NOT is_error, session_id, NULL)) AS unique_sessions,
  ROUND(AVG(IF(NOT is_error, grounding_reference_count, NULL)), 2) AS avg_grounding_refs,
  COUNTIF(NOT is_error AND (answer_state = 'SKIPPED' OR ARRAY_LENGTH(COALESCE(JSON_VALUE_ARRAY(skipped_reasons), CAST([] AS ARRAY<STRING>))) > 0)) AS skipped_count
FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
WHERE methodName IN ('Assist', 'StreamAssist', 'AnswerQuery', 'GenerateGroundedContent', 'Search')
  AND NOT is_service_agent
GROUP BY 1, 2, 3, 4
ORDER BY invocations DESC, error_calls DESC;

-- 3. OpenTelemetry GenAI Token & Tool-Call Telemetry View (Dec 2026 `gen_ai.*` logs)
-- Deduplicates at-least-once streaming retries by `insertId` and correlates Cloud Logging
-- `trace` ID with `ge_logs` to attribute real OTel tokens to the true IAM user principal
-- even when ADK/Vertex emits placeholder user_id='user'.
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}genai_otel.discoveryengine_googleapis_com_gen_ai_client_inference_operation_details` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING) PARTITION BY DATE(timestamp);
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}genai_otel.discoveryengine_googleapis_com_gen_ai_client_inference_operation_details` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING;

CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_genai_token_usage` AS
WITH otel_raw AS (
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId
  FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}genai_otel.discoveryengine_googleapis_com_gen_ai_client_inference_operation_details`
  WHERE timestamp IS NOT NULL
  QUALIFY insertId IS NULL
       OR insertId = ''
       OR ROW_NUMBER() OVER (PARTITION BY insertId, DATE(timestamp) ORDER BY timestamp) = 1
),
trace_users AS (
  SELECT
    trace,
    ANY_VALUE(userIamPrincipal) AS resolved_user
  FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
  WHERE trace IS NOT NULL AND NULLIF(userIamPrincipal, '') IS NOT NULL AND userIamPrincipal != '<elided>'
  GROUP BY trace
)
SELECT
  o.timestamp,
  DATE(o.timestamp) AS activity_date,
  o.trace,
  o.insertId,
  COALESCE(JSON_VALUE(o.jp, '$.gen_ai_agent_name'), JSON_VALUE(o.jp, '$."gen_ai.agent.name"')) AS agent_name,
  COALESCE(JSON_VALUE(o.jp, '$.gen_ai_conversation_id'), JSON_VALUE(o.jp, '$."gen_ai.conversation.id"')) AS conversation_id,
  COALESCE(JSON_VALUE(o.jp, '$.gcp_vertex_agent_invocation_id'), JSON_VALUE(o.jp, '$."gcp.vertex.agent.invocation_id"')) AS invocation_id,
  COALESCE(
    NULLIF(NULLIF(COALESCE(JSON_VALUE(o.jp, '$.user_id'), JSON_VALUE(o.jp, '$."user.id"')), ''), 'user'),
    tu.resolved_user,
    COALESCE(JSON_VALUE(o.jp, '$.user_id'), JSON_VALUE(o.jp, '$."user.id"'))
  ) AS user_id,
  COALESCE(
    LAX_INT64(JSON_QUERY(o.jp, '$.gen_ai_usage_input_tokens')),
    LAX_INT64(JSON_QUERY(o.jp, '$."gen_ai.usage.input_tokens"')),
    0
  ) AS input_tokens,
  COALESCE(
    LAX_INT64(JSON_QUERY(o.jp, '$.gen_ai_usage_output_tokens')),
    LAX_INT64(JSON_QUERY(o.jp, '$."gen_ai.usage.output_tokens"')),
    0
  ) AS output_tokens,
  COALESCE(
    LAX_INT64(JSON_QUERY(o.jp, '$.gen_ai_usage_reasoning_output_tokens')),
    LAX_INT64(JSON_QUERY(o.jp, '$."gen_ai.usage.reasoning_output_tokens"')),
    0
  ) AS reasoning_output_tokens,
  COALESCE(
    LAX_INT64(JSON_QUERY(o.jp, '$.gen_ai_usage_cache_read_input_tokens')),
    LAX_INT64(JSON_QUERY(o.jp, '$."gen_ai.usage.cache_read.input_tokens"')),
    0
  ) AS cache_read_input_tokens,
  COALESCE(JSON_QUERY(o.jp, '$.gen_ai_response_finish_reasons'), JSON_QUERY(o.jp, '$."gen_ai.response.finish_reasons"')) AS finish_reasons
FROM otel_raw o
LEFT JOIN trace_users tu ON o.trace = tu.trace;

-- 4. Security, Governance & Admin Audit Signals (includes API_ERROR, UpdateProject, CreateAgentRequest)
CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_security_governance` AS
SELECT
  timestamp,
  methodName,
  userIamPrincipal,
  engine_id,
  agent_id,
  agent_spiffe_id,
  severity,
  status_code,
  status_message,
  is_error,
  is_service_agent,
  CASE
    WHEN ignore_jailbreaking_flag = TRUE OR ignore_adversarial_flag = TRUE THEN 'SAFETY_OVERRIDE'
    WHEN model_armor_dispute_label IS NOT NULL AND model_armor_dispute_label != '' THEN 'MODEL_ARMOR_DISPUTE'
    WHEN is_error = TRUE THEN 'API_ERROR'
    WHEN methodName IN ('SetIamPolicy', 'CreateEngine', 'UpdateEngine', 'UpdateProject', 'UpdateDataConnector') THEN 'ADMIN_CHANGE'
    WHEN methodName IN ('CreateAgent', 'UpdateAgent', 'DeleteAgent', 'CreateAgentRequest') THEN 'AGENT_LIFECYCLE'
    WHEN methodName IN ('AddContextFile', 'UploadSessionFile') THEN 'FILE_INGESTION'
    WHEN answer_state = 'SKIPPED' OR ARRAY_LENGTH(COALESCE(JSON_VALUE_ARRAY(skipped_reasons), CAST([] AS ARRAY<STRING>))) > 0 THEN 'ANSWER_SKIPPED'
    ELSE 'GENERAL'
  END AS governance_category,
  userQuery,
  answer_state,
  skipped_reasons,
  feedback_type,
  feedback_reasons,
  model_armor_dispute_label
FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
WHERE methodName IN (
  'SetIamPolicy', 'CreateEngine', 'UpdateEngine', 'UpdateProject', 'UpdateDataConnector',
  'CreateAgent', 'UpdateAgent', 'DeleteAgent', 'CreateAgentRequest',
  'AddContextFile', 'UploadSessionFile'
)
OR is_error = TRUE
OR ignore_jailbreaking_flag = TRUE
OR ignore_adversarial_flag = TRUE
OR (model_armor_dispute_label IS NOT NULL AND model_armor_dispute_label != '')
OR answer_state = 'SKIPPED';

-- 5. User-Level Adoption, Model Breadth, Agent Breadth, Query Variety & Tokenomics
-- Excludes failed RPCs and Google-managed service agents (`@gcp-sa-*`) from adoption totals
-- while exposing `error_calls` for troubleshooting. `active_days` uses distinct unioned GE+NLM dates.
CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_user_adoption` AS
WITH ge_users AS (
  SELECT
    COALESCE(NULLIF(userIamPrincipal, ''), '<elided>') AS user_principal,
    COUNTIF(NOT is_error) AS ge_interactions,
    COUNTIF(is_error) AS ge_error_calls,
    COUNT(DISTINCT IF(NOT is_error, session_id, NULL)) AS unique_sessions,
    COUNT(DISTINCT IF(NOT is_error, NULLIF(model_used, ''), NULL)) AS unique_models,
    COUNT(DISTINCT IF(NOT is_error, COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), IF(is_core_assistant, 'Core Assistant', NULL)), NULL)) AS unique_agents,
    COUNT(DISTINCT IF(NOT is_error, NULLIF(methodName, ''), NULL)) AS unique_methods,
    COUNT(DISTINCT IF(NOT is_error AND userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2, LOWER(TRIM(userQuery)), NULL)) AS query_variety,
    COUNTIF(NOT is_error AND answer_state = 'SUCCEEDED') AS succeeded_answers,
    COUNTIF(NOT is_error AND feedback_type IN ('LIKE', 'FEEDBACK_TYPE_POSITIVE')) AS likes,
    COUNTIF(NOT is_error AND feedback_type IN ('DISLIKE', 'FEEDBACK_TYPE_NEGATIVE')) AS dislikes,
    SUM(IF(NOT is_error, COALESCE(coscientist_input_tokens, 0) + COALESCE(coscientist_output_tokens, 0), 0)) AS coscientist_tokens,
    MAX(IF(NOT is_error, timestamp, NULL)) AS last_active_ts
  FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
  WHERE timestamp IS NOT NULL AND NOT is_service_agent
  GROUP BY user_principal
),
nlm_users AS (
  SELECT
    COALESCE(NULLIF(userIamPrincipal, ''), '<elided>') AS user_principal,
    COUNTIF(NOT is_error) AS nlm_interactions,
    COUNTIF(is_error) AS nlm_error_calls,
    COUNT(DISTINCT IF(NOT is_error, NULLIF(notebook_id, ''), NULL)) AS unique_notebooks,
    MAX(IF(NOT is_error, timestamp, NULL)) AS nlm_last_ts
  FROM `${PROJECT_ID}.${NLM_TRANSFORMED_DATASET}.nlm_logs`
  WHERE timestamp IS NOT NULL AND NOT is_service_agent
  GROUP BY user_principal
),
combined_dates AS (
  SELECT user_principal, COUNT(DISTINCT activity_date) AS active_days
  FROM (
    SELECT COALESCE(NULLIF(userIamPrincipal, ''), '<elided>') AS user_principal, DATE(timestamp) AS activity_date
    FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
    WHERE timestamp IS NOT NULL AND NOT is_error AND NOT is_service_agent
    UNION DISTINCT
    SELECT COALESCE(NULLIF(userIamPrincipal, ''), '<elided>') AS user_principal, DATE(timestamp) AS activity_date
    FROM `${PROJECT_ID}.${NLM_TRANSFORMED_DATASET}.nlm_logs`
    WHERE timestamp IS NOT NULL AND NOT is_error AND NOT is_service_agent
  )
  GROUP BY user_principal
),
tok_users AS (
  SELECT
    COALESCE(NULLIF(user_id, ''), '<elided>') AS user_principal,
    SUM(input_tokens) AS otel_input_tokens,
    SUM(output_tokens) AS otel_output_tokens,
    SUM(reasoning_output_tokens) AS otel_reasoning_tokens,
    SUM(cache_read_input_tokens) AS otel_cache_tokens
  FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_genai_token_usage`
  GROUP BY user_principal
)
SELECT
  COALESCE(g.user_principal, n.user_principal) AS user_principal,
  COALESCE(g.ge_interactions, 0) AS ge_interactions,
  COALESCE(n.nlm_interactions, 0) AS nlm_interactions,
  COALESCE(g.ge_interactions, 0) + COALESCE(n.nlm_interactions, 0) AS total_interactions,
  COALESCE(g.ge_error_calls, 0) + COALESCE(n.nlm_error_calls, 0) AS error_calls,
  COALESCE(cd.active_days, 0) AS active_days,
  COALESCE(g.unique_sessions, 0) AS unique_sessions,
  COALESCE(g.unique_models, 0) AS unique_models,
  COALESCE(g.unique_agents, 0) AS unique_agents,
  COALESCE(g.unique_methods, 0) AS unique_methods,
  COALESCE(g.query_variety, 0) AS query_variety,
  COALESCE(n.unique_notebooks, 0) AS unique_notebooks,
  COALESCE(t.otel_input_tokens, 0) AS otel_input_tokens,
  COALESCE(t.otel_output_tokens, 0) AS otel_output_tokens,
  COALESCE(t.otel_reasoning_tokens, 0) AS otel_reasoning_tokens,
  COALESCE(t.otel_cache_tokens, 0) AS otel_cache_tokens,
  COALESCE(g.coscientist_tokens, 0) AS coscientist_tokens,
  COALESCE(t.otel_input_tokens, 0) + COALESCE(t.otel_output_tokens, 0) + COALESCE(t.otel_reasoning_tokens, 0) + COALESCE(g.coscientist_tokens, 0) AS total_tokens,
  COALESCE(g.succeeded_answers, 0) AS succeeded_answers,
  COALESCE(g.likes, 0) AS likes,
  COALESCE(g.dislikes, 0) AS dislikes,
  CASE
    WHEN g.last_active_ts IS NULL AND n.nlm_last_ts IS NULL THEN NULL
    ELSE GREATEST(COALESCE(g.last_active_ts, TIMESTAMP('1970-01-01')), COALESCE(n.nlm_last_ts, TIMESTAMP('1970-01-01')))
  END AS last_active_ts
FROM ge_users g
FULL OUTER JOIN nlm_users n ON g.user_principal = n.user_principal
LEFT JOIN combined_dates cd ON COALESCE(g.user_principal, n.user_principal) = cd.user_principal
LEFT JOIN tok_users t ON COALESCE(g.user_principal, n.user_principal) = t.user_principal
ORDER BY total_tokens DESC, total_interactions DESC;

-- 6. Discovery Engine API Errors (`discoveryengine.googleapis.com/api_errors`)
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}api_errors.discoveryengine_googleapis_com_api_errors` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}api_errors.discoveryengine_googleapis_com_api_errors` ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;

CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_api_errors` AS
WITH raw_err AS (
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, insertId, severity
  FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}api_errors.discoveryengine_googleapis_com_api_errors`
  WHERE timestamp IS NOT NULL
  QUALIFY insertId IS NULL
       OR insertId = ''
       OR ROW_NUMBER() OVER (PARTITION BY insertId, DATE(timestamp) ORDER BY timestamp) = 1
)
SELECT
  timestamp,
  DATE(timestamp) AS activity_date,
  insertId,
  severity,
  COALESCE(
    JSON_VALUE(jp, '$.context.reportLocation.functionName'),
    JSON_VALUE(jp, '$.context.reportlocation.functionname')
  ) AS rpc_method,
  COALESCE(
    LAX_INT64(JSON_QUERY(jp, '$.context.httpRequest.responseStatusCode')),
    LAX_INT64(JSON_QUERY(jp, '$.context.httprequest.responsestatuscode'))
  ) AS http_status,
  LAX_INT64(JSON_QUERY(jp, '$.status.code')) AS grpc_code,
  COALESCE(
    JSON_VALUE(jp, '$.status.message'),
    JSON_VALUE(jp, '$.message')
  ) AS error_message,
  COALESCE(
    JSON_VALUE(jp, '$.requestPayload.parent'),
    JSON_VALUE(jp, '$.requestpayload.parent')
  ) AS request_parent,
  COALESCE(
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.requestPayload.userEvent.engine'), r'/engines/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.requestpayload.userevent.engine'), r'/engines/([^/]+)')
  ) AS engine_id,
  COALESCE(
    JSON_VALUE(jp, '$.serviceContext.service'),
    JSON_VALUE(jp, '$.servicecontext.service')
  ) AS service_name,
  jp AS raw_payload
FROM raw_err
ORDER BY timestamp DESC;

-- 7. Connector Activity (`discoveryengine.googleapis.com/connector_activity`)
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}connector_activity.discoveryengine_googleapis_com_connector_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}connector_activity.discoveryengine_googleapis_com_connector_activity` ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;

CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_connector_activity` AS
WITH raw_conn AS (
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, insertId, severity
  FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}connector_activity.discoveryengine_googleapis_com_connector_activity`
  WHERE timestamp IS NOT NULL
  QUALIFY insertId IS NULL
       OR insertId = ''
       OR ROW_NUMBER() OVER (PARTITION BY insertId, DATE(timestamp) ORDER BY timestamp) = 1
)
SELECT
  timestamp,
  DATE(timestamp) AS activity_date,
  insertId,
  severity,
  COALESCE(JSON_VALUE(jp, '$.logMetadata.methodName'), JSON_VALUE(jp, '$.logmetadata.methodname'), JSON_VALUE(jp, '$.eventType'), JSON_VALUE(jp, '$.event_type')) AS event_type,
  COALESCE(JSON_VALUE(jp, '$.connectorName'), JSON_VALUE(jp, '$.connector_name'), JSON_VALUE(jp, '$.dataConnector'), JSON_VALUE(jp, '$.data_connector')) AS connector_name,
  COALESCE(JSON_VALUE(jp, '$.userIamPrincipal'), JSON_VALUE(jp, '$.useriamprincipal')) AS userIamPrincipal,
  COALESCE(JSON_VALUE(jp, '$.status.message'), JSON_VALUE(jp, '$.message')) AS status_message,
  LAX_INT64(JSON_QUERY(jp, '$.status.code')) AS status_code,
  jp AS raw_payload
FROM raw_conn
ORDER BY timestamp DESC;

-- 8. AI Developer Tools Token Usage (`businessaicode.googleapis.com/inference_response`)
-- Per official docs, `cachedContentTokenCount` is a SUBSET of `promptTokenCount`;
-- do NOT add it to `promptTokenCount` or `totalTokenCount`.
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}ai_dev_tokens.businessaicode_googleapis_com_inference_response` (jsonPayload STRUCT<_init BOOL>, labels STRUCT<_init BOOL>, timestamp TIMESTAMP, insertId STRING) PARTITION BY DATE(timestamp);
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}ai_dev_tokens.businessaicode_googleapis_com_inference_response` ADD COLUMN IF NOT EXISTS labels STRUCT<_init BOOL>, ADD COLUMN IF NOT EXISTS insertId STRING;

CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_ai_dev_tokens` AS
WITH raw_tok AS (
  SELECT
    TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp,
    TO_JSON(labels, stringify_wide_numbers => TRUE) AS lb,
    timestamp,
    insertId
  FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}ai_dev_tokens.businessaicode_googleapis_com_inference_response`
  WHERE timestamp IS NOT NULL
  QUALIFY insertId IS NULL
       OR insertId = ''
       OR ROW_NUMBER() OVER (PARTITION BY insertId, DATE(timestamp) ORDER BY timestamp) = 1
)
SELECT
  timestamp,
  DATE(timestamp) AS activity_date,
  insertId,
  JSON_VALUE(lb, '$.model') AS model,
  JSON_VALUE(lb, '$.model_provider') AS model_provider,
  JSON_VALUE(lb, '$.client_name') AS client_name,
  JSON_VALUE(lb, '$.user_id') AS user_id,
  JSON_VALUE(lb, '$.trajectory_id') AS trajectory_id,
  JSON_VALUE(lb, '$.request_id') AS request_id,
  COALESCE(LAX_INT64(JSON_QUERY(jp, '$.metadata.promptTokenCount')), LAX_INT64(JSON_QUERY(jp, '$.metadata.prompttokencount')), 0) AS input_tokens,
  COALESCE(LAX_INT64(JSON_QUERY(jp, '$.metadata.candidatesTokenCount')), LAX_INT64(JSON_QUERY(jp, '$.metadata.candidatestokencount')), 0) AS output_tokens,
  COALESCE(LAX_INT64(JSON_QUERY(jp, '$.metadata.cachedContentTokenCount')), LAX_INT64(JSON_QUERY(jp, '$.metadata.cachedcontenttokencount')), 0) AS cached_tokens,
  COALESCE(LAX_INT64(JSON_QUERY(jp, '$.metadata.thoughtsTokenCount')), LAX_INT64(JSON_QUERY(jp, '$.metadata.thoughtstokencount')), 0) AS thoughts_tokens,
  COALESCE(LAX_INT64(JSON_QUERY(jp, '$.metadata.totalTokenCount')), LAX_INT64(JSON_QUERY(jp, '$.metadata.totaltokencount')), 0) AS total_tokens
FROM raw_tok
ORDER BY timestamp DESC;
