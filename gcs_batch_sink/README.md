# Google Cloud Storage Batch Sink: Low-Cost Archival Analytics

Routes **Gemini Enterprise** (`gemini_enterprise_user_activity`), **Gemini Notebook for business** (`notebooklm_enterprise_user_activity`), and **OpenTelemetry GenAI** (`gen_ai.*`) audit logs into a GCS bucket with bucket-scoped `roles/storage.objectCreator` IAM and queries them directly via a BigQuery `JSON`-typed External Table (`raw_audit_logs`) and unified view (`gcs_ge_logs`).

## Deployment

### Interactive Wizard

```bash
./interactive_runner.sh
```

### Non-Interactive Deployment

```bash
export PROJECT_ID="YOUR_GCP_PROJECT_ID"
export APP_ID="YOUR_APP_ID"
export LOCATION="global"
export BQ_LOCATION="US"
export GCS_DATASET="ge_gcs_batch_logs"
export GCS_URI="gs://${PROJECT_ID}-ge-raw-logs/discoveryengine.googleapis.com"

../enable_audit_logging.sh
./deploy_gcs_pipeline.sh
```

## Querying Archived Logs

```sql
SELECT
  product_surface,
  methodName,
  model_used,
  COUNT(*) AS events,
  COUNT(DISTINCT userIamPrincipal) AS unique_users
FROM `YOUR_GCP_PROJECT_ID.ge_gcs_batch_logs.gcs_ge_logs`
GROUP BY product_surface, methodName, model_used
ORDER BY events DESC;
```
