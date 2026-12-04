#!/bin/bash
# ==============================================================================
# Interactive Real-Time BigQuery Analytics Pipeline Runner
# ==============================================================================

set -eo pipefail

echo "======================================================================"
echo "Gemini Enterprise & NotebookLM Real-Time BigQuery Analytics Wizard"
echo "======================================================================"

read -p "Enter Target Google Cloud PROJECT_ID: " PROMPT_PROJECT_ID
read -p "Enter Gemini APP_ID(s) (comma-separated for multiple, e.g., app_1,app_2): " PROMPT_APP_ID
read -p "Enter Location (default: global; options: global, us, eu): " PROMPT_LOCATION
read -p "Enable agent-level observability on all discovered agents? (y/N): " PROMPT_ALL_AGENTS
read -p "Enable sensitive prompt/response logging? (Y/n): " PROMPT_SENSITIVE
read -p "Enter BigQuery Storage Location (default: US): " PROMPT_BQ_LOCATION
read -p "Enter Gemini Raw Dataset Prefix (default: ge_raw_logs_): " PROMPT_GE_PREFIX
read -p "Enter NotebookLM Raw Dataset Prefix (default: nlm_raw_logs_): " PROMPT_NLM_PREFIX

export PROJECT_ID="${PROMPT_PROJECT_ID:-}"
export APP_ID="${PROMPT_APP_ID:-}"
export LOCATION="${PROMPT_LOCATION:-global}"
export BQ_LOCATION="${PROMPT_BQ_LOCATION:-US}"
export GE_DATASET_PREFIX="${PROMPT_GE_PREFIX:-ge_raw_logs_}"
export NLM_DATASET_PREFIX="${PROMPT_NLM_PREFIX:-nlm_raw_logs_}"
export GE_TRANSFORMED_DATASET="ge_transformed"
export NLM_TRANSFORMED_DATASET="nlm_transformed"

if [[ "$PROMPT_ALL_AGENTS" =~ ^[Yy]$ ]]; then
    export ENABLE_ALL_AGENTS="true"
else
    export ENABLE_ALL_AGENTS="false"
fi

if [[ "$PROMPT_SENSITIVE" =~ ^[Nn]$ ]]; then
    export SENSITIVE_LOGGING="false"
else
    export SENSITIVE_LOGGING="true"
fi

if [[ -z "$PROJECT_ID" ]]; then
    echo "[Error] PROJECT_ID cannot be empty." >&2
    exit 1
fi

echo ""
echo "======================================================================"
echo "ARCHITECTURE PREVIEW"
echo "======================================================================"
echo "Project ID:        ${PROJECT_ID} (Location: ${LOCATION}, BQ: ${BQ_LOCATION})"
echo "Sensitive Logging: ${SENSITIVE_LOGGING} | All Agents: ${ENABLE_ALL_AGENTS}"
echo ""
echo "--- GEMINI ENTERPRISE (17 Methods + OTel GenAI Sink) ---"
echo "Datasets:          ${PROJECT_ID}:${GE_DATASET_PREFIX}*"
echo "Log Stream:        discoveryengine.googleapis.com%2Fgemini_enterprise_user_activity"
echo ""
echo "--- GEMINI NOTEBOOK FOR BUSINESS / NOTEBOOKLM (9 Methods) ---"
echo "Datasets:          ${PROJECT_ID}:${NLM_DATASET_PREFIX}*"
echo "Log Stream:        discoveryengine.googleapis.com%2Fnotebooklm_enterprise_user_activity"
echo ""
echo "--- TRANSFORMED & EXECUTIVE VIEWS ---"
echo "Unified Views:     ${PROJECT_ID}:${GE_TRANSFORMED_DATASET}.ge_logs, ${PROJECT_ID}:${NLM_TRANSFORMED_DATASET}.nlm_logs"
echo "Executive Mart:    ${PROJECT_ID}:${GE_TRANSFORMED_DATASET}.v_exec_*"
echo "======================================================================"

read -p "Proceed with deployment? (y/N): " CONFIRM
if [[ ! "$CONFIRM" =~ ^[Yy]$ ]]; then
    echo "[Aborted] Execution stopped safely."
    exit 0
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
chmod +x "${SCRIPT_DIR}/setup_user_logs_raw.sh" "${SCRIPT_DIR}/setup_transformed_views.sh" "${SCRIPT_DIR}/../enable_audit_logging.sh"

echo ""
echo "[Step 0] Enabling Usage Audit Logging..."
"${SCRIPT_DIR}/../enable_audit_logging.sh"

echo ""
echo "[Step 1] Deploying Method-Isolated BigQuery Sinks & Least-Privilege IAM..."
"${SCRIPT_DIR}/setup_user_logs_raw.sh"

echo ""
echo "[Step 2] Deploying Transformed & Executive Views..."
"${SCRIPT_DIR}/setup_transformed_views.sh"

echo ""
echo "Deployment complete! Launch the Executive Analytics UI via: cd ../dashboard && ./start_dashboard.sh"
