#!/bin/bash
# ==============================================================================
# Setup Transformed & Executive Views for Gemini Enterprise & NotebookLM Logs
# ==============================================================================

set -eo pipefail

PROJECT_ID="${PROJECT_ID:-}"
BQ_LOCATION="${BQ_LOCATION:-US}"

GE_TRANSFORMED_DATASET="${GE_TRANSFORMED_DATASET:-ge_transformed}"
NLM_TRANSFORMED_DATASET="${NLM_TRANSFORMED_DATASET:-nlm_transformed}"

GE_DATASET_PREFIX="${GE_DATASET_PREFIX:-ge_raw_logs_}"
NLM_DATASET_PREFIX="${NLM_DATASET_PREFIX:-nlm_raw_logs_}"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SQL_GE="${SQL_GE:-${SCRIPT_DIR}/ge_transformed.sql}"
SQL_NLM="${SQL_NLM:-${SCRIPT_DIR}/nlm_transformed.sql}"
SQL_EXEC="${SQL_EXEC:-${SCRIPT_DIR}/executive_analytics_views.sql}"

if [[ -z "$PROJECT_ID" || "$PROJECT_ID" == "your-ge-project" || "$PROJECT_ID" == "your_project_id" ]]; then
  echo "[Error] PROJECT_ID is required. Export PROJECT_ID=<your-gcp-project-id> before running." >&2
  exit 1
fi

echo "======================================================================"
echo "Deploying Transformed & Executive Views in project: ${PROJECT_ID}"
echo "GE Transformed Dataset:  ${GE_TRANSFORMED_DATASET}"
echo "NLM Transformed Dataset: ${NLM_TRANSFORMED_DATASET}"
echo "======================================================================"

echo "-> Verifying Destination Datasets..."
bq mk -f -d --location="${BQ_LOCATION}" "${PROJECT_ID}:${GE_TRANSFORMED_DATASET}" >/dev/null 2>&1 || true
bq mk -f -d --location="${BQ_LOCATION}" "${PROJECT_ID}:${NLM_TRANSFORMED_DATASET}" >/dev/null 2>&1 || true
for EXTRA_SUFFIX in genai_otel api_errors connector_activity ai_dev_tokens; do
  bq mk -f -d --location="${BQ_LOCATION}" "${PROJECT_ID}:${GE_DATASET_PREFIX}${EXTRA_SUFFIX}" >/dev/null 2>&1 || true
done

run_templated_sql() {
  local SQL_FILE="$1"
  local LABEL="$2"
  if [[ ! -f "$SQL_FILE" ]]; then
    echo "[Error] SQL file not found: $SQL_FILE" >&2
    exit 1
  fi
  echo "-> Deploying ${LABEL}..."
  sed \
    -e "s|\${PROJECT_ID}|${PROJECT_ID}|g" \
    -e "s|\${GE_TRANSFORMED_DATASET}|${GE_TRANSFORMED_DATASET}|g" \
    -e "s|\${NLM_TRANSFORMED_DATASET}|${NLM_TRANSFORMED_DATASET}|g" \
    -e "s|\${GE_DATASET_PREFIX}|${GE_DATASET_PREFIX}|g" \
    -e "s|\${NLM_DATASET_PREFIX}|${NLM_DATASET_PREFIX}|g" \
    "$SQL_FILE" | bq query --use_legacy_sql=false --project_id="${PROJECT_ID}"
  echo "[Success] ${LABEL} deployed."
}

run_templated_sql "$SQL_GE" "Gemini Enterprise Unified View (${GE_TRANSFORMED_DATASET}.ge_logs)"
run_templated_sql "$SQL_NLM" "Gemini Notebook for business View (${NLM_TRANSFORMED_DATASET}.nlm_logs)"
run_templated_sql "$SQL_EXEC" "Executive Decision Mart Views (${GE_TRANSFORMED_DATASET}.v_exec_*)"

echo "======================================================================"
echo "Deployment Complete!"
echo "======================================================================"
