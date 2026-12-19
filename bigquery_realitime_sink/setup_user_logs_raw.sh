#!/bin/bash
# ==============================================================================
# Script: setup_user_logs_raw.sh
# Description: Provisions method-isolated BigQuery datasets and Cloud Logging
#              sinks for Gemini Enterprise (18 RPC methods + OTel gen_ai,
#              api_errors, connector_activity, and AI developer tools tokens)
#              and Gemini Notebook for business / NotebookLM Enterprise (9 methods)
#              with least-privilege dataset-scoped IAM bindings.
# ==============================================================================

set -eo pipefail

# ------------------------------------------------------------------------------
# Configuration Variables (Overridable via Environment)
# ------------------------------------------------------------------------------
PROJECT_ID="${PROJECT_ID:-}"
BQ_LOCATION="${BQ_LOCATION:-US}"

GE_DATASET_PREFIX="${GE_DATASET_PREFIX:-ge_raw_logs_}"
GE_SINK_PREFIX="${GE_SINK_PREFIX:-ge_raw_logs_}"

NLM_DATASET_PREFIX="${NLM_DATASET_PREFIX:-nlm_raw_logs_}"
NLM_SINK_PREFIX="${NLM_SINK_PREFIX:-nlm_raw_logs_}"

ENABLE_GENAI_OTEL_SINK="${ENABLE_GENAI_OTEL_SINK:-true}"
ENABLE_API_ERRORS_SINK="${ENABLE_API_ERRORS_SINK:-true}"
ENABLE_CONNECTOR_ACTIVITY_SINK="${ENABLE_CONNECTOR_ACTIVITY_SINK:-true}"
ENABLE_AI_DEV_TOKENS_SINK="${ENABLE_AI_DEV_TOKENS_SINK:-true}"

if [[ -z "$PROJECT_ID" || "$PROJECT_ID" == "your_project_id" ]]; then
    echo "[Error] PROJECT_ID is required. Export PROJECT_ID=<your-gcp-project-id> before running." >&2
    exit 1
fi

# ------------------------------------------------------------------------------
# Method Definitions (Aligned with Official Dec 2026 Discovery Engine Audit Docs)
# ------------------------------------------------------------------------------
GE_METHODS=(
  "Search"
  "Assist"
  "StreamAssist"
  "AnswerQuery"
  "CreateEngine"
  "UpdateEngine"
  "UpdateProject"
  "SetIamPolicy"
  "CreateAgent"
  "UpdateAgent"
  "DeleteAgent"
  "CreateAgentRequest"
  "GenerateGroundedContent"
  "UpdateDataConnector"
  "AddContextFile"
  "UploadSessionFile"
  "WriteUserEvent"
  "CoscientistRunCompletion"
)

NLM_METHODS=(
  "CreateNotebook"
  "ShareNotebook"
  "DeleteNotebook"
  "BatchDeleteNotebooks"
  "GetNotebook"
  "BatchCreateSources"
  "UploadSourceFile"
  "InteractSources"
  "GenerateFreeFormStreamed"
)

GE_LOG_NAME="projects/${PROJECT_ID}/logs/discoveryengine.googleapis.com%2Fgemini_enterprise_user_activity"
NLM_LOG_NAME="projects/${PROJECT_ID}/logs/discoveryengine.googleapis.com%2Fnotebooklm_enterprise_user_activity"

grant_dataset_writer_iam() {
    local DATASET_NAME="$1"
    local WRITER_IDENTITY="$2"
    if [[ -z "$WRITER_IDENTITY" ]]; then
        return 0
    fi
    # Least-privilege dataset-scoped WRITER ACL binding
    local TMP_ACL
    TMP_ACL="$(mktemp)"
    bq --project_id="${PROJECT_ID}" show --format=prettyjson "${PROJECT_ID}:${DATASET_NAME}" | \
        python3 -c "
import sys, json
d = json.load(sys.stdin)
member = sys.argv[1].replace('serviceAccount:', '')
access = d.setdefault('access', [])
if not any(a.get('userByEmail') == member and a.get('role') == 'WRITER' for a in access):
    access.append({'role': 'WRITER', 'userByEmail': member})
print(json.dumps(d))
" "$WRITER_IDENTITY" > "$TMP_ACL"
    bq --project_id="${PROJECT_ID}" update --source "$TMP_ACL" "${PROJECT_ID}:${DATASET_NAME}" >/dev/null
    rm -f "$TMP_ACL"
}

deploy_method_sink() {
    local METHOD="$1"
    local DATASET_PREFIX="$2"
    local SINK_PREFIX="$3"
    local LOG_NAME="$4"
    local LABEL="$5"

    local LOWER_METHOD
    LOWER_METHOD="$(echo "$METHOD" | tr '[:upper:]' '[:lower:]')"
    local DATASET_NAME="${DATASET_PREFIX}${LOWER_METHOD}"
    local SINK_NAME="${SINK_PREFIX}${LOWER_METHOD}"

    echo "-> [${LABEL}] Method: ${METHOD} -> ${PROJECT_ID}:${DATASET_NAME}"

    bq mk -f -d --location="${BQ_LOCATION}" "${PROJECT_ID}:${DATASET_NAME}" >/dev/null 2>&1 || true

    local FILTER="logName=\"${LOG_NAME}\" AND jsonPayload.logMetadata.methodName=\"${METHOD}\""
    local DESTINATION="bigquery.googleapis.com/projects/${PROJECT_ID}/datasets/${DATASET_NAME}"

    local SINK_PARAMS
    if gcloud logging sinks describe "$SINK_NAME" --project="${PROJECT_ID}" >/dev/null 2>&1; then
        SINK_PARAMS=$(gcloud logging sinks update "$SINK_NAME" "$DESTINATION" \
            --project="${PROJECT_ID}" \
            --log-filter="${FILTER}" \
            --use-partitioned-tables \
            --format=json)
    else
        SINK_PARAMS=$(gcloud logging sinks create "$SINK_NAME" "$DESTINATION" \
            --project="${PROJECT_ID}" \
            --log-filter="${FILTER}" \
            --use-partitioned-tables \
            --format=json)
    fi

    local WRITER_IDENTITY
    WRITER_IDENTITY=$(echo "$SINK_PARAMS" | python3 -c "import sys, json; print(json.load(sys.stdin).get('writerIdentity', ''))")
    grant_dataset_writer_iam "$DATASET_NAME" "$WRITER_IDENTITY"
}

echo "======================================================================"
echo "1. Deploying Gemini Enterprise Sinks (${#GE_METHODS[@]} methods)"
echo "   Project: ${PROJECT_ID} | BQ Location: ${BQ_LOCATION}"
echo "   Log:     ${GE_LOG_NAME}"
echo "======================================================================"

for METHOD in "${GE_METHODS[@]}"; do
    deploy_method_sink "$METHOD" "$GE_DATASET_PREFIX" "$GE_SINK_PREFIX" "$GE_LOG_NAME" "GE"
done

if [[ "$ENABLE_GENAI_OTEL_SINK" == "true" ]]; then
    echo "-> [GE OTel] Deploying GenAI semantic telemetry sink -> ${PROJECT_ID}:${GE_DATASET_PREFIX}genai_otel"
    OTEL_DS="${GE_DATASET_PREFIX}genai_otel"
    OTEL_SINK="${GE_SINK_PREFIX}genai_otel"
    OTEL_FILTER="logName=~\"projects/${PROJECT_ID}/logs/discoveryengine.googleapis.com%2Fgen_ai.*\""
    OTEL_DEST="bigquery.googleapis.com/projects/${PROJECT_ID}/datasets/${OTEL_DS}"
    bq mk -f -d --location="${BQ_LOCATION}" "${PROJECT_ID}:${OTEL_DS}" >/dev/null 2>&1 || true
    if gcloud logging sinks describe "$OTEL_SINK" --project="${PROJECT_ID}" >/dev/null 2>&1; then
        OTEL_PARAMS=$(gcloud logging sinks update "$OTEL_SINK" "$OTEL_DEST" \
            --project="${PROJECT_ID}" --log-filter="${OTEL_FILTER}" --use-partitioned-tables --format=json)
    else
        OTEL_PARAMS=$(gcloud logging sinks create "$OTEL_SINK" "$OTEL_DEST" \
            --project="${PROJECT_ID}" --log-filter="${OTEL_FILTER}" --use-partitioned-tables --format=json)
    fi
    OTEL_WRITER=$(echo "$OTEL_PARAMS" | python3 -c "import sys, json; print(json.load(sys.stdin).get('writerIdentity', ''))")
    grant_dataset_writer_iam "$OTEL_DS" "$OTEL_WRITER"
fi

deploy_stream_sink() {
    local SUFFIX="$1"
    local LOG_FILTER="$2"
    local LABEL="$3"
    local DS="${GE_DATASET_PREFIX}${SUFFIX}"
    local SINK="${GE_SINK_PREFIX}${SUFFIX}"
    local DEST="bigquery.googleapis.com/projects/${PROJECT_ID}/datasets/${DS}"
    echo "-> [${LABEL}] Deploying stream sink -> ${PROJECT_ID}:${DS}"
    bq mk -f -d --location="${BQ_LOCATION}" "${PROJECT_ID}:${DS}" >/dev/null 2>&1 || true
    local PARAMS
    if gcloud logging sinks describe "$SINK" --project="${PROJECT_ID}" >/dev/null 2>&1; then
        PARAMS=$(gcloud logging sinks update "$SINK" "$DEST" \
            --project="${PROJECT_ID}" --log-filter="${LOG_FILTER}" --use-partitioned-tables --format=json)
    else
        PARAMS=$(gcloud logging sinks create "$SINK" "$DEST" \
            --project="${PROJECT_ID}" --log-filter="${LOG_FILTER}" --use-partitioned-tables --format=json)
    fi
    local WRITER
    WRITER=$(echo "$PARAMS" | python3 -c "import sys, json; print(json.load(sys.stdin).get('writerIdentity', ''))")
    grant_dataset_writer_iam "$DS" "$WRITER"
}

if [[ "$ENABLE_API_ERRORS_SINK" == "true" ]]; then
    deploy_stream_sink "api_errors" "logName=\"projects/${PROJECT_ID}/logs/discoveryengine.googleapis.com%2Fapi_errors\"" "GE Errors"
fi

if [[ "$ENABLE_CONNECTOR_ACTIVITY_SINK" == "true" ]]; then
    deploy_stream_sink "connector_activity" "logName=\"projects/${PROJECT_ID}/logs/discoveryengine.googleapis.com%2Fconnector_activity\"" "GE Connectors"
fi

if [[ "$ENABLE_AI_DEV_TOKENS_SINK" == "true" ]]; then
    deploy_stream_sink "ai_dev_tokens" "logName=\"projects/${PROJECT_ID}/logs/businessaicode.googleapis.com%2Finference_response\"" "AI Dev Tokens"
fi

echo ""
echo "======================================================================"
echo "2. Deploying Gemini Notebook for business / NotebookLM Sinks (${#NLM_METHODS[@]} methods)"
echo "   Log:     ${NLM_LOG_NAME}"
echo "======================================================================"

for METHOD in "${NLM_METHODS[@]}"; do
    deploy_method_sink "$METHOD" "$NLM_DATASET_PREFIX" "$NLM_SINK_PREFIX" "$NLM_LOG_NAME" "NLM"
done

echo ""
echo "[Success] Provisioned all ${#GE_METHODS[@]} GE sinks, companion telemetry sinks, and ${#NLM_METHODS[@]} NotebookLM sinks with dataset-scoped IAM!"
