#!/bin/bash
# ==============================================================================
# Script: deploy_gcs_pipeline.sh
# Description: Provisions Cloud Logging -> GCS batch sink for both Gemini
#              Enterprise and Gemini Notebook for business audit logs, grants
#              bucket-scoped IAM, and creates BigQuery External Tables + Views.
# ==============================================================================

set -eo pipefail

PROJECT_ID="${PROJECT_ID:-}"
BQ_LOCATION="${BQ_LOCATION:-US}"
GCS_DATASET="${GCS_DATASET:-ge_gcs_batch_logs}"
GCS_BUCKET_NAME="${GCS_BUCKET_NAME:-${PROJECT_ID}-ge-raw-logs}"
GCS_URI="${GCS_URI:-gs://${GCS_BUCKET_NAME}}"

SQL_FILE="$(cd "$(dirname "$0")" && pwd)/gcs_transformed.sql"

if [[ -z "$PROJECT_ID" || "$PROJECT_ID" == "your_project_id" ]]; then
    echo "[Error] PROJECT_ID is required. Export PROJECT_ID=<your-gcp-project-id> before running." >&2
    exit 1
fi

GCS_TEMP="${GCS_URI#gs://}"
GCS_BUCKET_NAME="${GCS_TEMP%%/*}"

echo "======================================================================"
echo "Deploying GCS Batched Logs Analytical Stack"
echo "Project:           ${PROJECT_ID}"
echo "Dataset:           ${GCS_DATASET}"
echo "GCS Bucket:        gs://${GCS_BUCKET_NAME}"
echo "External Scan URI: ${GCS_URI}/*"
echo "======================================================================"

# 0. Ensure GCS Bucket Exists
if ! gcloud storage buckets describe "gs://${GCS_BUCKET_NAME}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    echo "-> Creating GCS bucket gs://${GCS_BUCKET_NAME} in ${BQ_LOCATION}..."
    gcloud storage buckets create "gs://${GCS_BUCKET_NAME}" \
        --project="${PROJECT_ID}" \
        --location="${BQ_LOCATION}" \
        --uniform-bucket-level-access >/dev/null
fi

# 1. Create BigQuery Dataset
bq mk -f -d --location="${BQ_LOCATION}" "${PROJECT_ID}:${GCS_DATASET}" >/dev/null 2>&1 || true

# 2. Create/Update Cloud Logging Sink capturing GE + NotebookLM + GenAI OTel + companion streams
echo "-> Deploying Cloud Logging Sink to GCS..."
SINK_NAME="ge_gcs_batch_sink"
FILTER="logName=\"projects/${PROJECT_ID}/logs/discoveryengine.googleapis.com%2Fgemini_enterprise_user_activity\" OR logName=\"projects/${PROJECT_ID}/logs/discoveryengine.googleapis.com%2Fnotebooklm_enterprise_user_activity\" OR logName=~\"projects/${PROJECT_ID}/logs/discoveryengine.googleapis.com%2Fgen_ai.*\" OR logName=\"projects/${PROJECT_ID}/logs/discoveryengine.googleapis.com%2Fapi_errors\" OR logName=\"projects/${PROJECT_ID}/logs/discoveryengine.googleapis.com%2Fconnector_activity\" OR logName=\"projects/${PROJECT_ID}/logs/businessaicode.googleapis.com%2Finference_response\""

if gcloud logging sinks describe "$SINK_NAME" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    echo "-> Sink exists, updating..."
    SINK_PARAMS=$(gcloud logging sinks update "$SINK_NAME" "storage.googleapis.com/${GCS_BUCKET_NAME}" \
        --log-filter="${FILTER}" --project="${PROJECT_ID}" --format=json)
else
    echo "-> Creating new GCS sink..."
    SINK_PARAMS=$(gcloud logging sinks create "$SINK_NAME" "storage.googleapis.com/${GCS_BUCKET_NAME}" \
        --log-filter="${FILTER}" --project="${PROJECT_ID}" --format=json)
fi

WRITER_IDENTITY=$(echo "$SINK_PARAMS" | python3 -c "import sys, json; print(json.load(sys.stdin)['writerIdentity'])")

echo "-> Granting bucket-scoped roles/storage.objectCreator to sink writer identity..."
gcloud storage buckets add-iam-policy-binding "gs://${GCS_BUCKET_NAME}" \
    --project="${PROJECT_ID}" \
    --member="$WRITER_IDENTITY" \
    --role="roles/storage.objectCreator" >/dev/null

# 3. Deploy SQL External Table & Unified View (seed 0-byte manifest if bucket empty so BQ EXTERNAL TABLE compiles Day-0)
if ! gcloud storage ls "${GCS_URI}/**" >/dev/null 2>&1; then
    echo "-> Seeding Day-0 placeholder JSON line so BigQuery External Table compiles cleanly..."
    printf '{}\n' | gcloud storage cp - "${GCS_URI}/_bootstrap/init.json" >/dev/null
fi

echo "-> Deploying BigQuery External Table and Unified View..."
sed \
    -e "s|\${PROJECT_ID}|${PROJECT_ID}|g" \
    -e "s|\${GCS_DATASET}|${GCS_DATASET}|g" \
    -e "s|\${GCS_URI}|${GCS_URI}|g" \
    "$SQL_FILE" | bq query --use_legacy_sql=false --project_id="${PROJECT_ID}"

echo ""
echo "[Success] GCS Batch Sink, Bucket-Scoped IAM, External Table, and View deployed!"
