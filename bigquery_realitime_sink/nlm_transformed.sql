-- =============================================================================
-- Gemini Notebook for business (NotebookLM Enterprise) Unified View (Dec 2026)
-- Reads from the official `notebooklm_enterprise_user_activity` log stream
-- across all 9 method-isolated datasets, deduplicated by Cloud Logging insertId.
-- =============================================================================

CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}createnotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}sharenotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}deletenotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}batchdeletenotebooks.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}getnotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}batchcreatesources.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}uploadsourcefile.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}interactsources.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}generatefreeformstreamed.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);

ALTER TABLE `${PROJECT_ID}.${NLM_DATASET_PREFIX}createnotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${NLM_DATASET_PREFIX}sharenotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${NLM_DATASET_PREFIX}deletenotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${NLM_DATASET_PREFIX}batchdeletenotebooks.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${NLM_DATASET_PREFIX}getnotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${NLM_DATASET_PREFIX}batchcreatesources.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${NLM_DATASET_PREFIX}uploadsourcefile.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${NLM_DATASET_PREFIX}interactsources.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${NLM_DATASET_PREFIX}generatefreeformstreamed.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;

CREATE OR REPLACE VIEW `${PROJECT_ID}.${NLM_TRANSFORMED_DATASET}.nlm_logs` AS
WITH raw_combined AS (
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}createnotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}sharenotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}deletenotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}batchdeletenotebooks.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}getnotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}batchcreatesources.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}uploadsourcefile.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}interactsources.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}generatefreeformstreamed.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
),
deduped AS (
  SELECT jp, timestamp, trace, insertId, severity
  FROM raw_combined
  WHERE timestamp IS NOT NULL
  QUALIFY insertId IS NULL
       OR insertId = ''
       OR ROW_NUMBER() OVER (PARTITION BY insertId, DATE(timestamp) ORDER BY timestamp) = 1
),
parsed AS (
  SELECT
    JSON_QUERY(jp, '$.request') AS request,
    JSON_QUERY(jp, '$.response') AS response,
    COALESCE(
      JSON_VALUE(jp, '$.logmetadata.servicelabel'),
      JSON_VALUE(jp, '$.logMetadata.serviceLabel')
    ) AS serviceLabel,
    COALESCE(
      JSON_VALUE(jp, '$.logmetadata.methodname'),
      JSON_VALUE(jp, '$.logMetadata.methodName')
    ) AS methodName,
    COALESCE(
      JSON_VALUE(jp, '$.useriamprincipal'),
      JSON_VALUE(jp, '$.userIamPrincipal')
    ) AS userIamPrincipal,
    COALESCE(
      JSON_VALUE(jp, '$.request.userquery'),
      JSON_VALUE(jp, '$.request.userQuery'),
      JSON_VALUE(jp, '$.request.user_query'),
      JSON_VALUE(jp, '$.request.freeformaction.userquery'),
      JSON_VALUE(jp, '$.request.freeFormAction.userQuery'),
      JSON_VALUE(jp, '$.request.free_form_action.user_query'),
      JSON_VALUE(jp, '$.request.freeformaction'),
      JSON_VALUE(jp, '$.request.freeFormAction'),
      JSON_VALUE(jp, '$.request.free_form_action')
    ) AS userQuery,
    COALESCE(
      JSON_VALUE(jp, '$.servicetextreply'),
      JSON_VALUE(jp, '$.serviceTextReply'),
      JSON_VALUE(jp, '$.response.answer.response'),
      JSON_VALUE(jp, '$.response.response.response')
    ) AS serviceTextReply,
    COALESCE(
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.logmetadata.name'), r'/notebooks/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.logMetadata.name'), r'/notebooks/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.name'), r'/notebooks/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.notebook.name'), r'/notebooks/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.names[0]'), r'/notebooks/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.parent'), r'/notebooks/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.response.name'), r'/notebooks/([^/]+)')
    ) AS notebook_id,
    COALESCE(
      JSON_VALUE(jp, '$.response.title'),
      JSON_VALUE(jp, '$.response.sources[0].title'),
      JSON_VALUE(jp, '$.request.blob.filename')
    ) AS artifact_title,
    COALESCE(
      JSON_VALUE(jp, '$.response.answer.emptyanswerreason'),
      JSON_VALUE(jp, '$.response.answer.emptyAnswerReason'),
      JSON_VALUE(jp, '$.response.response.emptyanswerreason'),
      JSON_VALUE(jp, '$.response.response.emptyAnswerReason')
    ) AS empty_answer_reason,
    COALESCE(
      ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.citations')),
      ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.response.citations')),
      0
    ) AS citation_count,
    CAST(NULL AS STRING) AS serviceAttributionToken,
    COALESCE(
      JSON_VALUE(jp, '$.logmetadata.servicename'),
      JSON_VALUE(jp, '$.logMetadata.serviceName')
    ) AS serviceName,
    LAX_INT64(JSON_QUERY(jp, '$.status.code')) AS status_code,
    JSON_VALUE(jp, '$.status.message') AS status_message,
    trace,
    timestamp,
    insertId,
    severity
  FROM deduped
)
SELECT
  *,
  (COALESCE(status_code, 0) != 0 OR UPPER(COALESCE(severity, '')) IN ('ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY')) AS is_error,
  CONTAINS_SUBSTR(LOWER(COALESCE(userIamPrincipal, '')), '@gcp-sa-') AS is_service_agent
FROM parsed;
