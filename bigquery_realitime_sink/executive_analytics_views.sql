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
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}genai_otel.discoveryengine_googleapis_com_gen_ai_client_inference_operation_details` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP) PARTITION BY DATE(timestamp);

CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.v_exec_genai_token_usage` AS
WITH otel_raw AS (
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp
  FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}genai_otel.discoveryengine_googleapis_com_gen_ai_client_inference_operation_details`
  WHERE timestamp IS NOT NULL
)
SELECT
  timestamp,
  DATE(timestamp) AS activity_date,
  COALESCE(JSON_VALUE(jp, '$.gen_ai_agent_name'), JSON_VALUE(jp, '$."gen_ai.agent.name"')) AS agent_name,
  COALESCE(JSON_VALUE(jp, '$.gen_ai_conversation_id'), JSON_VALUE(jp, '$."gen_ai.conversation.id"')) AS conversation_id,
  COALESCE(JSON_VALUE(jp, '$.gcp_vertex_agent_invocation_id'), JSON_VALUE(jp, '$."gcp.vertex.agent.invocation_id"')) AS invocation_id,
  COALESCE(JSON_VALUE(jp, '$.user_id'), JSON_VALUE(jp, '$."user.id"')) AS user_id,
  COALESCE(
    LAX_INT64(JSON_QUERY(jp, '$.gen_ai_usage_input_tokens')),
    LAX_INT64(JSON_QUERY(jp, '$."gen_ai.usage.input_tokens"')),
    0
  ) AS input_tokens,
  COALESCE(
    LAX_INT64(JSON_QUERY(jp, '$.gen_ai_usage_output_tokens')),
    LAX_INT64(JSON_QUERY(jp, '$."gen_ai.usage.output_tokens"')),
    0
  ) AS output_tokens,
  COALESCE(
    LAX_INT64(JSON_QUERY(jp, '$.gen_ai_usage_reasoning_output_tokens')),
    LAX_INT64(JSON_QUERY(jp, '$."gen_ai.usage.reasoning_output_tokens"')),
    0
  ) AS reasoning_output_tokens,
  COALESCE(
    LAX_INT64(JSON_QUERY(jp, '$.gen_ai_usage_cache_read_input_tokens')),
    LAX_INT64(JSON_QUERY(jp, '$."gen_ai.usage.cache_read.input_tokens"')),
    0
  ) AS cache_read_input_tokens,
  COALESCE(JSON_QUERY(jp, '$.gen_ai_response_finish_reasons'), JSON_QUERY(jp, '$."gen_ai.response.finish_reasons"')) AS finish_reasons
FROM otel_raw;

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
