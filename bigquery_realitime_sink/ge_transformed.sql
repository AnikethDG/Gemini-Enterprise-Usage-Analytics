-- =============================================================================
-- Gemini Enterprise Unified Transformed View (Dec 2026 Schema)
-- Reconstructs a deduplicated analytics model across all 18 method-isolated
-- datasets, including Agent telemetry (with SPIFFE ID), Model routing,
-- Feedback sentiment (canonical LIKE/DISLIKE + reasons[] + Model Armor dispute),
-- Safety flags, RPC error/status capture, Grounding metadata, and Co-Scientist
-- token counts.
-- =============================================================================

-- Step 1: Pre-create Day-0 placeholder tables so the view compiles cleanly
-- even before the first live log event arrives in a method dataset.
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}search.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}assist.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}streamassist.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}answerquery.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}createengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}updateengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}updateproject.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}setiampolicy.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}createagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}updateagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}deleteagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}createagentrequest.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}generategroundedcontent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}updatedataconnector.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}addcontextfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}uploadsessionfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}writeuserevent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);
CREATE TABLE IF NOT EXISTS `${PROJECT_ID}.${GE_DATASET_PREFIX}coscientistruncompletion.discoveryengine_googleapis_com_gemini_enterprise_user_activity` (jsonPayload STRUCT<_init BOOL>, timestamp TIMESTAMP, trace STRING, insertId STRING, severity STRING) PARTITION BY DATE(timestamp);

-- Ensure trace, insertId, and severity exist on any pre-existing tables
-- (insertId deduplicates at-least-once Cloud Logging streaming retries;
--  severity + status.code separate failed RPCs from successful interactions).
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}search.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}assist.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}streamassist.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}answerquery.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}createengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}updateengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}updateproject.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}setiampolicy.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}createagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}updateagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}deleteagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}createagentrequest.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}generategroundedcontent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}updatedataconnector.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}addcontextfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}uploadsessionfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}writeuserevent.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;
ALTER TABLE `${PROJECT_ID}.${GE_DATASET_PREFIX}coscientistruncompletion.discoveryengine_googleapis_com_gemini_enterprise_user_activity` ADD COLUMN IF NOT EXISTS trace STRING, ADD COLUMN IF NOT EXISTS insertId STRING, ADD COLUMN IF NOT EXISTS severity STRING;

-- Step 2: Create or replace the unified, deduplicated Gemini Enterprise view
CREATE OR REPLACE VIEW `${PROJECT_ID}.${GE_TRANSFORMED_DATASET}.ge_logs` AS
WITH raw_combined AS (
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}search.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}assist.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}streamassist.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}answerquery.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}createengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}updateengine.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}updateproject.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}setiampolicy.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}createagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}updateagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}deleteagent.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}createagentrequest.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}generategroundedcontent.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}updatedataconnector.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}addcontextfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}uploadsessionfile.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}writeuserevent.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
  UNION ALL
  SELECT TO_JSON(jsonPayload, stringify_wide_numbers => TRUE) AS jp, timestamp, trace, insertId, severity FROM `${PROJECT_ID}.${GE_DATASET_PREFIX}coscientistruncompletion.discoveryengine_googleapis_com_gemini_enterprise_user_activity`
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
      JSON_VALUE(jp, '$.userIamPrincipal'),
      JSON_VALUE(jp, '$.coscientistruninfo.starteruserprincipal'),
      JSON_VALUE(jp, '$.coscientistRunInfo.starterUserPrincipal'),
      JSON_VALUE(jp, '$.coscientist_run_info.starter_user_principal')
    ) AS userIamPrincipal,
    COALESCE(
      JSON_VALUE(jp, '$.request.query.text'),
      JSON_VALUE(jp, '$.request.query.parts[0].text'),
      JSON_VALUE(jp, '$.request.query'),
      JSON_VALUE(jp, '$.request.userevent.searchinfo.searchquery'),
      JSON_VALUE(jp, '$.request.userEvent.searchInfo.searchQuery'),
      JSON_VALUE(jp, '$.request.userevent.feedback.conversationinfo.query.text'),
      JSON_VALUE(jp, '$.request.userEvent.feedback.conversationInfo.query.text'),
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
    -- StreamAssist places assistToken at top level of jsonPayload (in addition to response)
    COALESCE(
      JSON_VALUE(jp, '$.assisttoken'),
      JSON_VALUE(jp, '$.assistToken'),
      JSON_VALUE(jp, '$.response.assisttoken'),
      JSON_VALUE(jp, '$.response.assistToken'),
      JSON_VALUE(jp, '$.response.attributiontoken'),
      JSON_VALUE(jp, '$.response.attributionToken'),
      JSON_VALUE(jp, '$.response.answerquerytoken'),
      JSON_VALUE(jp, '$.response.answerQueryToken'),
      JSON_VALUE(jp, '$.request.userevent.attributiontoken'),
      JSON_VALUE(jp, '$.request.userEvent.attributionToken'),
      JSON_VALUE(jp, '$.request.userevent.feedback.conversationinfo.assisttoken'),
      JSON_VALUE(jp, '$.request.userEvent.feedback.conversationInfo.assistToken')
    ) AS serviceAttributionToken,
    COALESCE(
      JSON_VALUE(jp, '$.logmetadata.servicename'),
      JSON_VALUE(jp, '$.logMetadata.serviceName')
    ) AS serviceName,
    COALESCE(
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.response.answer.name'), r'/sessions/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.session'), r'/sessions/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.name'), r'/sessions/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.userevent.feedback.conversationinfo.session'), r'/sessions/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.userEvent.feedback.conversationInfo.session'), r'/sessions/([^/]+)')
    ) AS session_id,
    REGEXP_EXTRACT(JSON_VALUE(jp, '$.response.answer.name'), r'/assistAnswers/([^/]+)') AS answer_id,
    -- SetIamPolicy / CreateEngine / UpdateEngine / UpdateAgent expose engine ID via logMetadata.name or request.engine.name
    COALESCE(
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.logmetadata.name'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.logMetadata.name'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.name'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.engine.name'), r'/engines/([^/]+)'),
      JSON_VALUE(jp, '$.request.engineid'),
      JSON_VALUE(jp, '$.request.engineId'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.servingconfig'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.servingConfig'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.parent'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.userevent.engine'), r'/engines/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.userEvent.engine'), r'/engines/([^/]+)')
    ) AS engine_id,
    -- Agent telemetry (StreamAssist / Assist / AgentService / WriteUserEvent)
    COALESCE(
      JSON_VALUE(jp, '$.response.agentinfo.agent'),
      JSON_VALUE(jp, '$.response.agentInfo.agent'),
      JSON_VALUE(jp, '$.response.agent_info.agent'),
      JSON_VALUE(jp, '$.request.agentid'),
      JSON_VALUE(jp, '$.request.agentId'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.response.name'), r'/agents/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.request.agent.name'), r'/agents/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.logmetadata.name'), r'/agents/([^/]+)'),
      REGEXP_EXTRACT(JSON_VALUE(jp, '$.logMetadata.name'), r'/agents/([^/]+)'),
      JSON_VALUE(jp, '$.request.userevent.agentspaceinfo.agentinfo.agentid'),
      JSON_VALUE(jp, '$.request.userEvent.agentspaceInfo.agentInfo.agentId')
    ) AS agent_id,
    COALESCE(
      JSON_VALUE(jp, '$.response.agentinfo.displayname'),
      JSON_VALUE(jp, '$.response.agentInfo.displayName'),
      JSON_VALUE(jp, '$.response.agent_info.display_name'),
      JSON_VALUE(jp, '$.request.agent.displayname'),
      JSON_VALUE(jp, '$.request.agent.displayName'),
      JSON_VALUE(jp, '$.response.displayname'),
      JSON_VALUE(jp, '$.response.displayName')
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
    COALESCE(
      JSON_VALUE(jp, '$.response.agentinfo.spiffeid'),
      JSON_VALUE(jp, '$.response.agentInfo.spiffeId'),
      JSON_VALUE(jp, '$.response.agent_info.spiffe_id')
    ) AS agent_spiffe_id,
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
    -- Quality & skipped answer diagnostics (AnswerQuery uses answerSkippedReasons; AssistAnswer uses assistSkippedReasons/skippedReasons)
    COALESCE(
      JSON_VALUE(jp, '$.response.answer.state'),
      JSON_VALUE(jp, '$.response.answerState')
    ) AS answer_state,
    COALESCE(
      JSON_QUERY(jp, '$.response.answer.answerskippedreasons'),
      JSON_QUERY(jp, '$.response.answer.answerSkippedReasons'),
      JSON_QUERY(jp, '$.response.answer.answer_skipped_reasons'),
      JSON_QUERY(jp, '$.response.answer.assistskippedreasons'),
      JSON_QUERY(jp, '$.response.answer.assistSkippedReasons'),
      JSON_QUERY(jp, '$.response.answer.skippedreasons'),
      JSON_QUERY(jp, '$.response.answer.skippedReasons'),
      JSON_QUERY(jp, '$.response.answer.skipped_reasons')
    ) AS skipped_reasons,
    -- WriteUserEvent feedback, reasons[], Model Armor dispute & page navigation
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
    COALESCE(
      JSON_QUERY(jp, '$.request.userevent.feedback.reasons'),
      JSON_QUERY(jp, '$.request.userEvent.feedback.reasons')
    ) AS feedback_reasons,
    COALESCE(
      JSON_VALUE(jp, '$.request.userevent.feedback.feedbacksource'),
      JSON_VALUE(jp, '$.request.userEvent.feedback.feedbackSource')
    ) AS feedback_source,
    COALESCE(
      JSON_VALUE(jp, '$.request.userevent.feedback.modelarmordisputeinfo.expectedlabel'),
      JSON_VALUE(jp, '$.request.userEvent.feedback.modelArmorDisputeInfo.expectedLabel')
    ) AS model_armor_dispute_label,
    COALESCE(
      JSON_VALUE(jp, '$.request.userevent.agentspaceinfo.agentspacepagetype'),
      JSON_VALUE(jp, '$.request.userEvent.agentspaceInfo.agentspacePageType')
    ) AS page_type,
    -- Security & safety flags
    COALESCE(
      SAFE_CAST(JSON_VALUE(jp, '$.request.answergenerationspec.ignorejailbreakingquery') AS BOOL),
      SAFE_CAST(JSON_VALUE(jp, '$.request.answerGenerationSpec.ignoreJailBreakingQuery') AS BOOL)
    ) AS ignore_jailbreaking_flag,
    COALESCE(
      SAFE_CAST(JSON_VALUE(jp, '$.request.answergenerationspec.ignoreadversarialquery') AS BOOL),
      SAFE_CAST(JSON_VALUE(jp, '$.request.answerGenerationSpec.ignoreAdversarialQuery') AS BOOL)
    ) AS ignore_adversarial_flag,
    -- Grounding references count (StreamAssist uses replies[0].groundedcontent..., AnswerQuery uses answer.references/citations)
    COALESCE(
      NULLIF(ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.answer.replies[0].groundedcontent.textgroundingmetadata.references')), 0),
      NULLIF(ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.answer.replies[0].groundedContent.textGroundingMetadata.references')), 0),
      NULLIF(ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.answer.references')), 0),
      NULLIF(ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.answer.citations')), 0),
      NULLIF(ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.groundingmetadata.supportchunks')), 0),
      NULLIF(ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.groundingMetadata.supportChunks')), 0),
      NULLIF(ARRAY_LENGTH(JSON_QUERY_ARRAY(jp, '$.response.results')), 0),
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
    -- RPC error status (e.g., gRPC code 9 FAILED_PRECONDITION for missing license)
    LAX_INT64(JSON_QUERY(jp, '$.status.code')) AS status_code,
    JSON_VALUE(jp, '$.status.message') AS status_message,
    trace,
    timestamp,
    insertId,
    severity
  FROM deduped
)
SELECT
  * EXCEPT(answer_state, skipped_reasons, feedback_reasons),
  IF(
    ARRAY_LENGTH(COALESCE(JSON_VALUE_ARRAY(skipped_reasons), CAST([] AS ARRAY<STRING>))) > 0
      AND COALESCE(answer_state, '') IN ('', 'SUCCEEDED'),
    'SKIPPED',
    answer_state
  ) AS answer_state,
  IF(ARRAY_LENGTH(COALESCE(JSON_VALUE_ARRAY(skipped_reasons), CAST([] AS ARRAY<STRING>))) > 0, skipped_reasons, NULL) AS skipped_reasons,
  IF(ARRAY_LENGTH(COALESCE(JSON_VALUE_ARRAY(feedback_reasons), CAST([] AS ARRAY<STRING>))) > 0, feedback_reasons, NULL) AS feedback_reasons,
  (COALESCE(status_code, 0) != 0 OR UPPER(COALESCE(severity, '')) IN ('ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY')) AS is_error,
  CONTAINS_SUBSTR(LOWER(COALESCE(userIamPrincipal, '')), '@gcp-sa-') AS is_service_agent
FROM parsed;
