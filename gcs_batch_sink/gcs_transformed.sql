-- =============================================================================
-- GCS Batched Audit Logs External Table & Unified Executive View (Dec 2026)
-- Covers Gemini Enterprise (`gemini_enterprise_user_activity`), Gemini Notebook
-- for business (`notebooklm_enterprise_user_activity`), GenAI OTel (`gen_ai.*`),
-- Discovery Engine API errors, connector activity, and AI developer tools tokens.
-- Deduplicates by Cloud Logging `insertId` + UTC date.
-- =============================================================================

CREATE OR REPLACE EXTERNAL TABLE `${PROJECT_ID}.${GCS_DATASET}.raw_audit_logs`
(
  logName STRING,
  insertId STRING,
  severity STRING,
  trace STRING,
  timestamp TIMESTAMP,
  labels JSON,
  jsonPayload JSON
)
OPTIONS (
  format = 'JSON',
  uris = ['${GCS_URI}/*'],
  ignore_unknown_values = true
);

CREATE OR REPLACE VIEW `${PROJECT_ID}.${GCS_DATASET}.gcs_ge_logs` AS
WITH deduped AS (
  SELECT logName, insertId, severity, trace, timestamp, labels, jsonPayload
  FROM `${PROJECT_ID}.${GCS_DATASET}.raw_audit_logs`
  WHERE timestamp IS NOT NULL
  QUALIFY insertId IS NULL
       OR insertId = ''
       OR ROW_NUMBER() OVER (PARTITION BY insertId, DATE(timestamp) ORDER BY timestamp) = 1
),
parsed AS (
  SELECT
    CASE
      WHEN CONTAINS_SUBSTR(logName, 'discoveryengine.googleapis.com%2Fgen_ai')
        OR CONTAINS_SUBSTR(logName, 'discoveryengine.googleapis.com/gen_ai') THEN 'GenAI_OTel'
      WHEN CONTAINS_SUBSTR(logName, 'connector_activity') THEN 'ConnectorActivity'
      WHEN CONTAINS_SUBSTR(logName, 'api_errors') THEN 'ApiErrors'
      WHEN CONTAINS_SUBSTR(logName, 'businessaicode.googleapis.com') THEN 'AIDevTools'
      WHEN CONTAINS_SUBSTR(logName, 'notebooklm_enterprise_user_activity') THEN 'NotebookLM'
      ELSE 'GeminiEnterprise'
    END AS product_surface,
    logName,
    insertId,
    severity,
    trace,
    JSON_QUERY(jsonPayload, '$.request') AS request,
    JSON_QUERY(jsonPayload, '$.response') AS response,
    JSON_VALUE(jsonPayload, '$.logMetadata.serviceLabel') AS serviceLabel,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.logMetadata.methodName'),
      JSON_VALUE(jsonPayload, '$.context.reportLocation.functionName')
    ) AS methodName,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.userIamPrincipal'),
      JSON_VALUE(jsonPayload, '$.coscientistRunInfo.starterUserPrincipal'),
      JSON_VALUE(jsonPayload, '$.coscientist_run_info.starter_user_principal'),
      JSON_VALUE(labels, '$.user_id')
    ) AS userIamPrincipal,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.request.query.text'),
      JSON_VALUE(jsonPayload, '$.request.query.parts[0].text'),
      JSON_VALUE(jsonPayload, '$.request.query'),
      JSON_VALUE(jsonPayload, '$.request.userQuery'),
      JSON_VALUE(jsonPayload, '$.request.user_query'),
      JSON_VALUE(jsonPayload, '$.request.freeFormAction.userQuery'),
      JSON_VALUE(jsonPayload, '$.request.userEvent.searchInfo.searchQuery'),
      JSON_VALUE(jsonPayload, '$.request.userEvent.feedback.conversationInfo.query.text')
    ) AS userQuery,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.serviceTextReply'),
      JSON_VALUE(jsonPayload, '$.response.answer.replies[0].groundedContent.text'),
      JSON_VALUE(jsonPayload, '$.response.answer.response')
    ) AS serviceTextReply,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.assistToken'),
      JSON_VALUE(jsonPayload, '$.response.assistToken'),
      JSON_VALUE(jsonPayload, '$.response.attributionToken'),
      JSON_VALUE(jsonPayload, '$.request.userEvent.attributionToken'),
      JSON_VALUE(jsonPayload, '$.request.userEvent.feedback.conversationInfo.assistToken')
    ) AS serviceAttributionToken,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.logMetadata.serviceName'),
      JSON_VALUE(jsonPayload, '$.serviceContext.service')
    ) AS serviceName,
    COALESCE(
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.response.answer.name'), r'/sessions/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.session'), r'/sessions/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.name'), r'/sessions/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.userEvent.feedback.conversationInfo.session'), r'/sessions/([^/]+)')
    ) AS session_id,
    REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.response.answer.name'), r'/assistAnswers/([^/]+)') AS answer_id,
    COALESCE(
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.logMetadata.name'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.name'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.engine.name'), r'/engines/([^/]+)'),
      JSON_VALUE(jsonPayload, '$.request.engineId'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.servingConfig'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.parent'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.userEvent.engine'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.requestPayload.userEvent.engine'), r'/engines/([^/]+)')
    ) AS engine_id,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.response.agentInfo.agent'),
      JSON_VALUE(jsonPayload, '$.response.agent_info.agent'),
      JSON_VALUE(jsonPayload, '$.request.agentId'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.response.name'), r'/agents/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.request.agent.name'), r'/agents/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jsonPayload, '$.logMetadata.name'), r'/agents/([^/]+)')
    ) AS agent_id,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.response.agentInfo.displayName'),
      JSON_VALUE(jsonPayload, '$.response.agent_info.display_name'),
      JSON_VALUE(jsonPayload, '$.request.agent.displayName'),
      JSON_VALUE(jsonPayload, '$.response.displayName')
    ) AS agent_display_name,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.response.agentInfo.spiffeId'),
      JSON_VALUE(jsonPayload, '$.response.agent_info.spiffe_id')
    ) AS agent_spiffe_id,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.response.modelInfo.model'),
      JSON_VALUE(jsonPayload, '$.response.model_info.model'),
      JSON_VALUE(labels, '$.model')
    ) AS model_used,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.response.modelInfo.modelSelectionMode'),
      JSON_VALUE(jsonPayload, '$.response.model_info.model_selection_mode')
    ) AS model_selection_mode,
    JSON_VALUE(jsonPayload, '$.response.answer.state') AS answer_state,
    JSON_VALUE(jsonPayload, '$.request.userEvent.eventType') AS event_type,
    JSON_VALUE(jsonPayload, '$.request.userEvent.feedback.feedbackType') AS feedback_type,
    JSON_QUERY(jsonPayload, '$.request.userEvent.feedback.reasons') AS feedback_reasons,
    JSON_VALUE(jsonPayload, '$.request.userEvent.feedback.feedbackSource') AS feedback_source,
    COALESCE(
      SAFE_CAST(JSON_VALUE(jsonPayload, '$.coscientistRunInfo.inputTokenCount') AS INT64),
      SAFE_CAST(JSON_VALUE(jsonPayload, '$.coscientist_run_info.input_token_count') AS INT64)
    ) AS coscientist_input_tokens,
    COALESCE(
      SAFE_CAST(JSON_VALUE(jsonPayload, '$.coscientistRunInfo.outputTokenCount') AS INT64),
      SAFE_CAST(JSON_VALUE(jsonPayload, '$.coscientist_run_info.output_token_count') AS INT64)
    ) AS coscientist_output_tokens,
    LAX_INT64(JSON_QUERY(jsonPayload, '$.status.code')) AS status_code,
    COALESCE(
      JSON_VALUE(jsonPayload, '$.status.message'),
      JSON_VALUE(jsonPayload, '$.message')
    ) AS status_message,
    timestamp
  FROM deduped
)
SELECT
  *,
  (COALESCE(status_code, 0) != 0 OR UPPER(COALESCE(severity, '')) IN ('ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY')) AS is_error,
  CONTAINS_SUBSTR(LOWER(COALESCE(userIamPrincipal, '')), '@gcp-sa-') AS is_service_agent
FROM parsed;
