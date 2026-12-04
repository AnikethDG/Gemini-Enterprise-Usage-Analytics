-- =============================================================================
-- Gemini Notebook for business (NotebookLM Enterprise) Unified View (Dec 2026)
-- Reads from the official `notebooklm_enterprise_user_activity` log stream
-- across all 9 method-isolated datasets.
-- =============================================================================

CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}createnotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}sharenotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}deletenotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}batchdeletenotebooks.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}getnotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}batchcreatesources.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}uploadsourcefile.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}interactsources.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${NLM_DATASET_PREFIX}generatefreeformstreamed.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP) PARTITION BY DATE(timestamp);

CREATE OR REPLACE VIEW `${PROJECT_ID}.${NLM_TRANSFORMED_DATASET}.nlm_logs` AS
WITH raw_combined AS (
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}createnotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}sharenotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}deletenotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}batchdeletenotebooks.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}getnotebook.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}batchcreatesources.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}uploadsourcefile.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}interactsources.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp FROM `${PROJECT_ID}.${NLM_DATASET_PREFIX}generatefreeformstreamed.discoveryengine_googleapis_com_notebooklm_enterprise_user_activity`
)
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
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.name'), r'/notebooks/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.notebook.name'), r'/notebooks/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.parent'), r'/notebooks/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.response.name'), r'/notebooks/([^/]+)')
  ) AS notebook_id,
  COALESCE(
    JSON_VALUE(jp, '$.response.title'),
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
  timestamp
FROM raw_combined;
