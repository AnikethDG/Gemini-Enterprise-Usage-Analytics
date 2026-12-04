-- =============================================================================
-- Executive Analytics Views (CIO, CFO, VP Eng & CISO Decision Mart)
-- Built directly on top of `ge_transformed.ge_logs` and `nlm_transformed.nlm_logs`.
-- =============================================================================

-- 1. Daily Adoption & Cross-Product Engagement (GE + NotebookLM)
CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_daily_adoption` AS
WITH ge_daily AS (
  SELECT
    DATE(timestamp) AS activity_date,
    COUNT(DISTINCT userIamPrincipal) AS ge_dau,
    COUNT(*) AS ge_interactions,
    COUNT(DISTINCT session_id) AS ge_sessions,
    COUNTIF(methodName IN ('Assist', 'StreamAssist', 'AnswerQuery', 'GenerateGroundedContent')) AS assist_calls,
    COUNTIF(methodName = 'Search') AS search_calls,
    COUNTIF(methodName = 'WriteUserEvent' AND feedback_type = 'FEEDBACK_TYPE_POSITIVE') AS thumbs_up,
    COUNTIF(methodName = 'WriteUserEvent' AND feedback_type = 'FEEDBACK_TYPE_NEGATIVE') AS thumbs_down,
    COUNTIF(methodName = 'CoscientistRunCompletion') AS coscientist_runs,
    SUM(COALESCE(coscientist_input_tokens, 0) + COALESCE(coscientist_output_tokens, 0)) AS coscientist_tokens
  FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
  WHERE timestamp IS NOT NULL
  GROUP BY activity_date
),
nlm_daily AS (
  SELECT
    DATE(timestamp) AS activity_date,
    COUNT(DISTINCT userIamPrincipal) AS nlm_dau,
    COUNT(*) AS nlm_interactions,
    COUNTIF(methodName = 'CreateNotebook') AS notebooks_created,
    COUNTIF(methodName = 'ShareNotebook') AS notebooks_shared,
    COUNTIF(methodName IN ('UploadSourceFile', 'BatchCreateSources')) AS sources_added
  FROM `${PROJECT_ID}.${NLM_TRANSFORMED_DATASET}.nlm_logs`
  WHERE timestamp IS NOT NULL
  GROUP BY activity_date
)
SELECT
  COALESCE(g.activity_date, n.activity_date) AS activity_date,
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
  COALESCE(n.notebooks_created, 0) AS notebooks_created,
  COALESCE(n.notebooks_shared, 0) AS notebooks_shared,
  COALESCE(n.sources_added, 0) AS sources_added
FROM ge_daily g
FULL OUTER JOIN nlm_daily n ON g.activity_date = n.activity_date
ORDER BY activity_date DESC;

-- 2. Agent & Model Routing Breakdown
CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_agent_model_mix` AS
SELECT
  COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), IF(is_core_assistant, 'Core Assistant', 'Platform API')) AS agent_name,
  COALESCE(NULLIF(agent_kind, ''), IF(is_core_assistant, 'CORE_ASSISTANT', 'STANDARD')) AS agent_kind,
  COALESCE(NULLIF(model_used, ''), 'auto-routed') AS model_used,
  COALESCE(NULLIF(model_selection_mode, ''), 'UNSPECIFIED') AS model_selection_mode,
  COUNT(*) AS invocations,
  COUNT(DISTINCT userIamPrincipal) AS unique_users,
  COUNT(DISTINCT session_id) AS unique_sessions,
  ROUND(AVG(grounding_reference_count), 2) AS avg_grounding_refs,
  COUNTIF(answer_state = 'SKIPPED' OR skipped_reasons IS NOT NULL) AS skipped_count
FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
WHERE methodName IN ('Assist', 'StreamAssist', 'AnswerQuery', 'GenerateGroundedContent', 'Search')
GROUP BY 1, 2, 3, 4
ORDER BY invocations DESC;

-- 4. OpenTelemetry GenAI Token & Tool-Call Telemetry View (Dec 2026 `gen_ai.*` logs)
-- Correlates Cloud Logging `trace` ID with `ge_logs` to attribute real OTel tokens
-- to the true IAM user principal even when ADK/Vertex emits placeholder user_id='user'.
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}genai_otel.discoveryengine_googleapis_com_gen_ai_client_inference_operation_details` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}genai_otel.discoveryengine_googleapis_com_gen_ai_client_inference_operation_details` ADD COLUMN IF NOT EXISTS trace STRING;

CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_genai_token_usage` AS
WITH otel_raw AS (
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace
  FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}genai_otel.discoveryengine_googleapis_com_gen_ai_client_inference_operation_details`
  WHERE timestamp IS NOT NULL
),
trace_users AS (
  SELECT
    trace,
    ANY_VALUE(userIamPrincipal) AS resolved_user
  FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
  WHERE trace IS NOT NULL AND userIamPrincipal IS NOT NULL AND userIamPrincipal != ''
  GROUP BY trace
)
SELECT
  o.timestamp,
  DATE(o.timestamp) AS activity_date,
  o.trace,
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

-- 3. Security, Governance & Admin Audit Signals
CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_security_governance` AS
SELECT
  timestamp,
  methodName,
  userIamPrincipal,
  engine_id,
  agent_id,
  CASE
    WHEN ignore_jailbreaking_flag = TRUE OR ignore_adversarial_flag = TRUE THEN 'SAFETY_OVERRIDE'
    WHEN methodName IN ('SetIamPolicy', 'CreateEngine', 'UpdateEngine', 'UpdateDataConnector') THEN 'ADMIN_CHANGE'
    WHEN methodName IN ('CreateAgent', 'UpdateAgent', 'DeleteAgent') THEN 'AGENT_LIFECYCLE'
    WHEN methodName IN ('AddContextFile', 'UploadSessionFile') THEN 'FILE_INGESTION'
    WHEN answer_state = 'SKIPPED' OR (skipped_reasons IS NOT NULL AND TO_JSON_STRING(skipped_reasons) != 'null') THEN 'ANSWER_SKIPPED'
    ELSE 'GENERAL'
  END AS governance_category,
  userQuery,
  answer_state,
  skipped_reasons
FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
WHERE methodName IN (
  'SetIamPolicy', 'CreateEngine', 'UpdateEngine', 'UpdateDataConnector',
  'CreateAgent', 'UpdateAgent', 'DeleteAgent',
  'AddContextFile', 'UploadSessionFile'
)
OR ignore_jailbreaking_flag = TRUE
OR ignore_adversarial_flag = TRUE
OR answer_state = 'SKIPPED';

-- 5. User-Level Adoption, Model Breadth, Agent Breadth, Query Variety & Tokenomics
CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_user_adoption` AS
WITH ge_users AS (
  SELECT
    COALESCE(NULLIF(userIamPrincipal, ''), '<elided>') AS user_principal,
    COUNT(*) AS ge_interactions,
    COUNT(DISTINCT DATE(timestamp)) AS active_days,
    COUNT(DISTINCT session_id) AS unique_sessions,
    COUNT(DISTINCT NULLIF(model_used, '')) AS unique_models,
    COUNT(DISTINCT COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), IF(is_core_assistant, 'Core Assistant', NULL))) AS unique_agents,
    COUNT(DISTINCT NULLIF(methodName, '')) AS unique_methods,
    COUNT(DISTINCT IF(userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2, LOWER(TRIM(userQuery)), NULL)) AS query_variety,
    COUNTIF(answer_state = 'SUCCEEDED') AS succeeded_answers,
    COUNTIF(feedback_type = 'FEEDBACK_TYPE_POSITIVE') AS likes,
    COUNTIF(feedback_type = 'FEEDBACK_TYPE_NEGATIVE') AS dislikes,
    SUM(COALESCE(coscientist_input_tokens, 0) + COALESCE(coscientist_output_tokens, 0)) AS coscientist_tokens,
    MAX(timestamp) AS last_active_ts
  FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs`
  WHERE timestamp IS NOT NULL
  GROUP BY user_principal
),
nlm_users AS (
  SELECT
    COALESCE(NULLIF(userIamPrincipal, ''), '<elided>') AS user_principal,
    COUNT(*) AS nlm_interactions,
    COUNT(DISTINCT NULLIF(notebook_id, '')) AS unique_notebooks,
    COUNT(DISTINCT DATE(timestamp)) AS nlm_active_days,
    MAX(timestamp) AS nlm_last_ts
  FROM `${PROJECT_ID}.${NLM_TRANSFORMED_DATASET}.nlm_logs`
  WHERE timestamp IS NOT NULL
  GROUP BY user_principal
),
tok_users AS (
  SELECT
    COALESCE(NULLIF(user_id, ''), '<elided>') AS user_principal,
    SUM(input_tokens) AS otel_input_tokens,
    SUM(output_tokens) AS otel_output_tokens,
    SUM(cache_read_input_tokens) AS otel_cache_tokens
  FROM `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_genai_token_usage`
  GROUP BY user_principal
)
SELECT
  COALESCE(g.user_principal, n.user_principal) AS user_principal,
  COALESCE(g.ge_interactions, 0) AS ge_interactions,
  COALESCE(n.nlm_interactions, 0) AS nlm_interactions,
  COALESCE(g.ge_interactions, 0) + COALESCE(n.nlm_interactions, 0) AS total_interactions,
  GREATEST(COALESCE(g.active_days, 0), COALESCE(n.nlm_active_days, 0)) AS active_days,
  COALESCE(g.unique_sessions, 0) AS unique_sessions,
  COALESCE(g.unique_models, 0) AS unique_models,
  COALESCE(g.unique_agents, 0) AS unique_agents,
  COALESCE(g.unique_methods, 0) AS unique_methods,
  COALESCE(g.query_variety, 0) AS query_variety,
  COALESCE(n.unique_notebooks, 0) AS unique_notebooks,
  COALESCE(t.otel_input_tokens, 0) AS otel_input_tokens,
  COALESCE(t.otel_output_tokens, 0) AS otel_output_tokens,
  COALESCE(t.otel_cache_tokens, 0) AS otel_cache_tokens,
  COALESCE(g.coscientist_tokens, 0) AS coscientist_tokens,
  COALESCE(t.otel_input_tokens, 0) + COALESCE(t.otel_output_tokens, 0) + COALESCE(g.coscientist_tokens, 0) AS total_tokens,
  COALESCE(g.succeeded_answers, 0) AS succeeded_answers,
  COALESCE(g.likes, 0) AS likes,
  COALESCE(g.dislikes, 0) AS dislikes,
  GREATEST(COALESCE(g.last_active_ts, TIMESTAMP('1970-01-01')), COALESCE(n.nlm_last_ts, TIMESTAMP('1970-01-01'))) AS last_active_ts
FROM ge_users g
FULL OUTER JOIN nlm_users n ON g.user_principal = n.user_principal
LEFT JOIN tok_users t ON COALESCE(g.user_principal, n.user_principal) = t.user_principal
ORDER BY total_tokens DESC, total_interactions DESC;
