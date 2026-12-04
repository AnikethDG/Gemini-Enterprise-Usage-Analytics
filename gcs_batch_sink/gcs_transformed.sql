-- =============================================================================
-- GCS Batched Audit Logs External Table & Unified Executive View (Dec 2026)
-- Covers both Gemini Enterprise (`gemini_enterprise_user_activity`) and
-- Gemini Notebook for business (`notebooklm_enterprise_user_activity`) logs.
-- =============================================================================

CREATE OR REPLACE EXTERNAL TABLE `${PROJECT_ID}.${GCS_DATASET}.raw_audit_logs`
(
  logName STRING,
  timestamp TIMESTAMP,
  jsonPayload JSON
)
OPTIONS (
  format = 'JSON',
  uris = ['${GCS_URI}/*'],
  ignore_unknown_values = true
);

CREATE OR REPLACE VIEW `${PROJECT_ID}.${GCS_DATASET}.gcs_ge_logs` AS
SELECT
  CASE
    WHEN CONTAINS_SUBSTR(logName, 'notebooklm_enterprise_user_activity') THEN 'NotebookLM'
    ELSE 'GeminiEnterprise'
  END AS product_surface,
  JSON_QUERY(jsonPayload, '$.request') AS request,
  JSON_QUERY(jsonPayload, '$.response') AS response,
  JSON_VALUE(jsonPayload, '$.logMetadata.serviceLabel') AS serviceLabel,
  JSON_VALUE(jsonPayload, '$.logMetadata.methodName') AS methodName,
  COALESCE(
    JSON_VALUE(jsonPayload, '$.userIamPrincipal'),
    JSON_VALUE(jsonPayload, '$.coscientistRunInfo.starterUserPrincipal'),
    JSON_VALUE(jsonPayload, '$.coscientist_run_info.starter_user_principal')
  ) AS userIamPrincipal,
  COALESCE(
    JSON_VALUE(jsonPayload, '$.request.query.text'),
    JSON_VALUE(jsonPayload, '$.request.query.parts[0].text'),
    JSON_VALUE(jsonPayload, '$.request.query'),
    JSON_VALUE(jsonPayload, '$.request.userQuery'),
    JSON_VALUE(jsonPayload, '$.request.user_query'),
    JSON_VALUE(jsonPayload, '$.request.userEvent.searchInfo.searchQuery')
  ) AS userQuery,
  COALESCE(
    JSON_VALUE(jsonPayload, '$.serviceTextReply'),
    JSON_VALUE(jsonPayload, '$.response.answer.replies[0].groundedContent.text'),
    JSON_VALUE(jsonPayload, '$.response.answer.response')
  ) AS serviceTextReply,
  COALESCE(
    JSON_VALUE(jsonPayload, '$.response.assistToken'),
    JSON_VALUE(jsonPayload, '$.response.attributionToken'),
    JSON_VALUE(jsonPayload, '$.request.userEvent.attributionToken')
  ) AS serviceAttributionToken,
  JSON_VALUE(jsonPayload, '$.logMetadata.serviceName') AS serviceName,
  COALESCE(
    REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.response.answer.name'), r'/sessions/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.name'), r'/sessions/([^/]+)')
  ) AS session_id,
  REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.response.answer.name'), r'/assistAnswers/([^/]+)') AS answer_id,
  COALESCE(
    REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.name'), r'/engines/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.servingConfig'), r'/engines/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.userEvent.engine'), r'/engines/([^/]+)')
  ) AS engine_id,
  COALESCE(
    JSON_VALUE(jsonPayload, '$.response.agentInfo.agent'),
    JSON_VALUE(jsonPayload, '$.response.agent_info.agent')
  ) AS agent_id,
  COALESCE(
    JSON_VALUE(jsonPayload, '$.response.agentInfo.displayName'),
    JSON_VALUE(jsonPayload, '$.response.agent_info.display_name')
  ) AS agent_display_name,
  COALESCE(
    JSON_VALUE(jsonPayload, '$.response.modelInfo.model'),
    JSON_VALUE(jsonPayload, '$.response.model_info.model')
  ) AS model_used,
  COALESCE(
    JSON_VALUE(jsonPayload, '$.response.modelInfo.modelSelectionMode'),
    JSON_VALUE(jsonPayload, '$.response.model_info.model_selection_mode')
  ) AS model_selection_mode,
  JSON_VALUE(jsonPayload, '$.response.answer.state') AS answer_state,
  JSON_VALUE(jsonPayload, '$.request.userEvent.eventType') AS event_type,
  JSON_VALUE(jsonPayload, '$.request.userEvent.feedback.feedbackType') AS feedback_type,
  COALESCE(
    SAFE_CAST(JSON_VALUE(jsonPayload, '$.coscientistRunInfo.inputTokenCount') AS INT64),
    SAFE_CAST(JSON_VALUE(jsonPayload, '$.coscientist_run_info.input_token_count') AS INT64)
  ) AS coscientist_input_tokens,
  COALESCE(
    SAFE_CAST(JSON_VALUE(jsonPayload, '$.coscientistRunInfo.outputTokenCount') AS INT64),
    SAFE_CAST(JSON_VALUE(jsonPayload, '$.coscientist_run_info.output_token_count') AS INT64)
  ) AS coscientist_output_tokens,
  timestamp
FROM `${PROJECT_ID}.${GCS_DATASET}.raw_audit_logs`
WHERE timestamp IS NOT NULL;
