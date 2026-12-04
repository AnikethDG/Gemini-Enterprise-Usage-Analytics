#!/bin/bash
# ==============================================================================
# Interactive GCS Batch Analytics Runner
# ==============================================================================
set -eo pipefail

echo "======================================================================"
echo "Gemini Enterprise & NotebookLM GCS Batch Analytics Wizard"
echo "======================================================================"

read -p "Enter Target Google Cloud PROJECT_ID: " PROMPT_PROJECT_ID
export PROJECT_ID="${PROMPT_PROJECT_ID:-}"

if [[ -z "$PROJECT_ID" ]]; then
    echo "[Error] PROJECT_ID cannot be empty." >&2
    exit 1
fi

read -p "Enter Gemini APP_ID(s) (optional, comma-separated for audit log setup): " PROMPT_APP_ID
export APP_ID="${PROMPT_APP_ID:-}"

read -p "Enter Location (default: global; options: global, us, eu): " PROMPT_LOCATION
export LOCATION="${PROMPT_LOCATION:-global}"

read -p "Enter BigQuery Dataset Name (default: ge_gcs_batch_logs): " PROMPT_GCS_DATASET
read -p "Enter BigQuery Storage Location (default: US): " PROMPT_BQ_LOCATION
read -p "Enter Source GCS Logs URI (default: gs://${PROJECT_ID}-ge-raw-logs/discoveryengine.googleapis.com): " PROMPT_GCS_URI

export GCS_DATASET="${PROMPT_GCS_DATASET:-ge_gcs_batch_logs}"
export BQ_LOCATION="${PROMPT_BQ_LOCATION:-US}"
export GCS_URI="${PROMPT_GCS_URI:-gs://${PROJECT_ID}-ge-raw-logs/discoveryengine.googleapis.com}"

echo ""
echo "======================================================================"
echo "GCS ARCHITECTURE PREVIEW"
echo "======================================================================"
echo "External Table: ${PROJECT_ID}:${GCS_DATASET}.raw_audit_logs"
echo "Unified View:   ${PROJECT_ID}:${GCS_DATASET}.gcs_ge_logs"
echo "Reading from:   ${GCS_URI}/*"
echo "======================================================================"

read -p "Proceed with installation? (y/N): " CONFIRM
if [[ ! "$CONFIRM" =~ ^[Yy]$ ]]; then
    echo "[Aborted] Safe exit."
    exit 0
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
chmod +x "${SCRIPT_DIR}/deploy_gcs_pipeline.sh" "${SCRIPT_DIR}/../enable_audit_logging.sh"

echo "[Step 1] Enabling Global Usage Audit Logging..."
"${SCRIPT_DIR}/../enable_audit_logging.sh"

echo ""
echo "[Step 2] Installing GCS Sink, Bucket-Scoped IAM & External Table Views..."
"${SCRIPT_DIR}/deploy_gcs_pipeline.sh"

echo "Deployment Complete!"
