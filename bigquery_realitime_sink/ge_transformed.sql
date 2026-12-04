-- =============================================================================
-- Gemini Enterprise Unified Transformed View (Dec 2026 Schema)
-- Reconstructs a clean analytics model across all 17 method-isolated datasets,
-- including Agent telemetry, Model routing, Feedback sentiment, Safety flags,
-- Grounding metadata, and Co-Scientist token counts.
-- =============================================================================

-- Step 1: Pre-create Day-0 placeholder tables so the view compiles cleanly
-- even before the first live log event arrives in a method dataset.
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}search.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}assist.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}streamassist.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}answerquery.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}createengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}updateengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}updateproject.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}setiampolicy.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}createagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}updateagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}deleteagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}createagentrequest.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}generategroundedcontent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}updatedataconnector.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}addcontextfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}uploadsessionfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}writeuserevent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}coscientistruncompletion.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING) PARTITION BY DATE(timestamp);

-- Ensure trace column exists on any pre-existing Day-0 placeholder tables for OTel token correlation
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}search.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}assist.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}streamassist.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}answerquery.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}createengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}updateengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}updateproject.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}setiampolicy.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}createagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}updateagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}deleteagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}createagentrequest.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}generategroundedcontent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}updatedataconnector.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}addcontextfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}uploadsessionfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}writeuserevent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}coscientistruncompletion.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING;

-- Step 2: Create or replace the unified Gemini Enterprise abstraction view
CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs` AS
WITH raw_combined AS (
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}search.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}assist.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}streamassist.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}answerquery.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}createengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}updateengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}updateproject.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}setiampolicy.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}createagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}updateagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}deleteagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}createagentrequest.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}generategroundedcontent.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}updatedataconnector.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}addcontextfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}uploadsessionfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}writeuserevent.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}coscientistruncompletion.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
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
    JSON_VALUE(jp, '$.userIamPrincipal'),
    JSON_VALUE(jp, '$.coscientistruninfo.starteruserprincipal'),
    JSON_VALUE(jp, '$.coscientistRunInfo.starterUserPrincipal'),
    JSON_VALUE(jp, '$.coscientist_run_info.starter_user_principal')
  ) AS userIamPrincipal,
  -- Coalesce user query across Search, Assist, StreamAssist, AnswerQuery, and WriteUserEvent
  COALESCE(
    JSON_VALUE(jp, '$.request.query.text'),
    JSON_VALUE(jp, '$.request.query.parts[0].text'),
    JSON_VALUE(jp, '$.request.query'),
    JSON_VALUE(jp, '$.request.userevent.searchinfo.searchquery'),
    JSON_VALUE(jp, '$.request.userEvent.searchInfo.searchQuery'),
    JSON_VALUE(jp, '$.request.userevent.feedback.conversationinfo.query'),
    JSON_VALUE(jp, '$.request.userEvent.feedback.conversationInfo.query')
  ) AS userQuery,
  COALESCE(
    JSON_VALUE(jp, '$.servicetextreply'),
    JSON_VALUE(jp, '$.serviceTextReply'),
    JSON_VALUE(jp, '$.response.answer.replies[0].groundedcontent.text'),
    JSON_VALUE(jp, '$.response.answer.replies[0].groundedContent.text'),
    JSON_VALUE(jp, '$.response.answer.answertext'),
    JSON_VALUE(jp, '$.response.answer.answerText')
  ) AS serviceTextReply,
  COALESCE(
    JSON_VALUE(jp, '$.response.assisttoken'),
    JSON_VALUE(jp, '$.response.assistToken'),
    JSON_VALUE(jp, '$.response.attributiontoken'),
    JSON_VALUE(jp, '$.response.attributionToken'),
    JSON_VALUE(jp, '$.response.answerquerytoken'),
    JSON_VALUE(jp, '$.response.answerQueryToken'),
    JSON_VALUE(jp, '$.request.userevent.attributiontoken'),
    JSON_VALUE(jp, '$.request.userEvent.attributionToken')
  ) AS serviceAttributionToken,
  COALESCE(
    JSON_VALUE(jp, '$.logmetadata.servicename'),
    JSON_VALUE(jp, '$.logMetadata.serviceName')
  ) AS serviceName,
  COALESCE(
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.response.answer.name'), r'/sessions/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.session'), r'/sessions/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.name'), r'/sessions/([^/]+)')
  ) AS session_id,
  REGEXP_EXTRACT(JSON_VALUE(jp, '$.response.answer.name'), r'/assistAnswers/([^/]+)') AS answer_id,
  COALESCE(
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.name'), r'/engines/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.servingconfig'), r'/engines/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.servingConfig'), r'/engines/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.parent'), r'/engines/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.userevent.engine'), r'/engines/([^/]+)'),
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.userEvent.engine'), r'/engines/([^/]+)')
  ) AS engine_id,
  -- Agent telemetry (StreamAssist / Assist / AgentService)
  COALESCE(
    JSON_VALUE(jp, '$.response.agentinfo.agent'),
    JSON_VALUE(jp, '$.response.agentInfo.agent'),
    JSON_VALUE(jp, '$.response.agent_info.agent'),
    JSON_VALUE(jp, '$.request.agentid'),
    JSON_VALUE(jp, '$.request.agentId')
  ) AS agent_id,
  COALESCE(
    JSON_VALUE(jp, '$.response.agentinfo.displayname'),
    JSON_VALUE(jp, '$.response.agentInfo.displayName'),
    JSON_VALUE(jp, '$.response.agent_info.display_name'),
    JSON_VALUE(jp, '$.request.agent.displayname'),
    JSON_VALUE(jp, '$.request.agent.displayName')
  ) AS agent_display_name,
  COALESCE(
    JSON_VALUE(jp, '$.response.agentinfo.agentkind'),
    JSON_VALUE(jp, '$.response.agentInfo.agentKind'),
    JSON_VALUE(jp, '$.response.agent_info.agent_kind')
  ) AS agent_kind,
  COALESCE(
    SAFE_CAST(JSON_VALUE(jp, '$.response.agentinfo.coreassistant') AS BOOL),
    SAFE_CAST(JSON_VALUE(jp, '$.response.agentInfo.coreAssistant') AS BOOL),
    SAFE_CAST(JSON_VALUE(jp, '$.response.agent_info.core_assistant') AS BOOL)
  ) AS is_core_assistant,
  -- Model routing telemetry (StreamAssist / AnswerQuery)
  COALESCE(
    JSON_VALUE(jp, '$.response.modelinfo.model'),
    JSON_VALUE(jp, '$.response.modelInfo.model'),
    JSON_VALUE(jp, '$.response.model_info.model'),
    JSON_VALUE(jp, '$.request.answergenerationspec.modelspec.modelversion'),
    JSON_VALUE(jp, '$.request.answerGenerationSpec.modelSpec.modelVersion')
  ) AS model_used,
  COALESCE(
    JSON_VALUE(jp, '$.response.modelinfo.requestedmodel'),
    JSON_VALUE(jp, '$.response.modelInfo.requestedModel'),
    JSON_VALUE(jp, '$.response.model_info.requested_model')
  ) AS requested_model,
  COALESCE(
    JSON_VALUE(jp, '$.response.modelinfo.modelselectionmode'),
    JSON_VALUE(jp, '$.response.modelInfo.modelSelectionMode'),
    JSON_VALUE(jp, '$.response.model_info.model_selection_mode')
  ) AS model_selection_mode,
  -- Quality & skipped answer diagnostics
  COALESCE(
    JSON_VALUE(jp, '$.response.answer.state'),
    JSON_VALUE(jp, '$.response.answerState')
  ) AS answer_state,
  COALESCE(
    JSON_QUERY(jp, '$.response.answer.skippedreasons'),
    JSON_QUERY(jp, '$.response.answer.skippedReasons'),
    JSON_QUERY(jp, '$.response.answer.skipped_reasons')
  ) AS skipped_reasons,
  -- WriteUserEvent feedback & click telemetry
  COALESCE(
    JSON_VALUE(jp, '$.request.userevent.eventtype'),
    JSON_VALUE(jp, '$.request.userEvent.eventType')
  ) AS event_type,
  COALESCE(
    JSON_VALUE(jp, '$.request.userevent.feedback.feedbacktype'),
    JSON_VALUE(jp, '$.request.userEvent.feedback.feedbackType')
  ) AS feedback_type,
  COALESCE(
    JSON_VALUE(jp, '$.request.userevent.feedback.comment'),
    JSON_VALUE(jp, '$.request.userEvent.feedback.comment')
  ) AS feedback_comment,
  -- Security & safety flags
  COALESCE(
    SAFE_CAST(JSON_VALUE(jp, '$.request.answergenerationspec.ignorejailbreakingquery') AS BOOL),
    SAFE_CAST(JSON_VALUE(jp, '$.request.answerGenerationSpec.ignoreJailBreakingQuery') AS BOOL)
  ) AS ignore_jailbreaking_flag,
  COALESCE(
    SAFE_CAST(JSON_VALUE(jp, '$.request.answergenerationspec.ignoreadversarialquery') AS BOOL),
    SAFE_CAST(JSON_VALUE(jp, '$.request.answerGenerationSpec.ignoreAdversarialQuery') AS BOOL)
  ) AS ignore_adversarial_flag,
  -- Grounding references count
  COALESCE(
    ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.answer.replies[0].groundedcontent.textgroundingmetadata.references')),
    ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.answer.replies[0].groundedContent.textGroundingMetadata.references')),
    ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.groundingmetadata.supportchunks')),
    ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.groundingMetadata.supportChunks')),
    ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.results')),
    0
  ) AS grounding_reference_count,
  -- Co-Scientist token & duration telemetry
  COALESCE(
    LAX_INT64(JSON_QUERY(jp, '$.coscientistruninfo.inputtokencount')),
    LAX_INT64(JSON_QUERY(jp, '$.coscientistRunInfo.inputTokenCount')),
    LAX_INT64(JSON_QUERY(jp, '$.coscientist_run_info.input_token_count'))
  ) AS coscientist_input_tokens,
  COALESCE(
    LAX_INT64(JSON_QUERY(jp, '$.coscientistruninfo.outputtokencount')),
    LAX_INT64(JSON_QUERY(jp, '$.coscientistRunInfo.outputTokenCount')),
    LAX_INT64(JSON_QUERY(jp, '$.coscientist_run_info.output_token_count'))
  ) AS coscientist_output_tokens,
  COALESCE(
    JSON_VALUE(jp, '$.coscientistruninfo.duration'),
    JSON_VALUE(jp, '$.coscientistRunInfo.duration'),
    JSON_VALUE(jp, '$.coscientist_run_info.duration')
  ) AS coscientist_duration,
  trace,
  timestamp
FROM raw_combined;
