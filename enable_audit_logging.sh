#!/bin/bash
# ==============================================================================
# Script: enable_audit_logging.sh
# Description: Enables Usage Audit Logging and optional sensitive prompt/response
#              logging for Gemini Enterprise apps, individual agents (Workflow
#              Builder / Deep Research), and Gemini Notebook for business
#              (NotebookLM Enterprise) via the Discovery Engine v1alpha API.
# ==============================================================================

set -eo pipefail

PROJECT_ID="${PROJECT_ID:-}"
APP_ID="${APP_ID:-}"
AGENT_IDS="${AGENT_IDS:-}"
ENABLE_ALL_AGENTS="${ENABLE_ALL_AGENTS:-false}"
LOCATION="${LOCATION:-global}"
ENDPOINT_LOCATION="${ENDPOINT_LOCATION:-$LOCATION}"
SENSITIVE_LOGGING="${SENSITIVE_LOGGING:-true}"

if [[ -z "$PROJECT_ID" || "$PROJECT_ID" == "your_project_id" ]]; then
    echo "[Error] PROJECT_ID is required. Export PROJECT_ID=<your-gcp-project-id> before running." >&2
    exit 1
fi

if [[ "$SENSITIVE_LOGGING" != "true" && "$SENSITIVE_LOGGING" != "false" ]]; then
    echo "[Error] SENSITIVE_LOGGING must be 'true' or 'false' (got: ${SENSITIVE_LOGGING})." >&2
    exit 1
fi

API_HOST="${ENDPOINT_LOCATION}-discoveryengine.googleapis.com"
ACCESS_TOKEN="$(gcloud auth print-access-token)"

patch_observability() {
    local URL="$1"
    local PAYLOAD="$2"
    local LABEL="$3"

    local TMP_BODY
    TMP_BODY="$(mktemp)"
    local HTTP_CODE
    HTTP_CODE=$(curl -sS -o "$TMP_BODY" -w "%{http_code}" -X PATCH \
        -H "Authorization: Bearer ${ACCESS_TOKEN}" \
        -H "Content-Type: application/json" \
        -H "X-Goog-User-Project: ${PROJECT_ID}" \
        "$URL" \
        -d "$PAYLOAD")

    if [[ "$HTTP_CODE" -ge 200 && "$HTTP_CODE" -lt 300 ]]; then
        echo "[Success] ${LABEL} (HTTP ${HTTP_CODE})"
    else
        echo "[Error] ${LABEL} failed with HTTP ${HTTP_CODE}:" >&2
        cat "$TMP_BODY" >&2
        echo "" >&2
        rm -f "$TMP_BODY"
        return 1
    fi
    rm -f "$TMP_BODY"
}

# ------------------------------------------------------------------------------
# 1. Enable Usage Audit Logging for Gemini Enterprise Apps (Core Assistant)
# ------------------------------------------------------------------------------
if [[ -n "$APP_ID" && "$APP_ID" != "your_app_id" ]]; then
    IFS=',' read -ra APP_ID_ARRAY <<< "$APP_ID"
    for SINGLE_APP_ID in "${APP_ID_ARRAY[@]}"; do
        SINGLE_APP_ID="$(echo "$SINGLE_APP_ID" | xargs)"
        if [[ -z "$SINGLE_APP_ID" || "$SINGLE_APP_ID" == "your_app_id" ]]; then
            continue
        fi

        echo "======================================================================"
        echo "Enabling Observability for Gemini Enterprise App: ${SINGLE_APP_ID}"
        echo "  Location: ${LOCATION} | Sensitive Logging: ${SENSITIVE_LOGGING}"
        echo "======================================================================"

        patch_observability \
            "https://${API_HOST}/v1alpha/projects/${PROJECT_ID}/locations/${LOCATION}/collections/default_collection/engines/${SINGLE_APP_ID}?updateMask=observabilityConfig" \
            "{\"observabilityConfig\":{\"observabilityEnabled\":true,\"sensitiveLoggingEnabled\":${SENSITIVE_LOGGING}}}" \
            "Gemini Enterprise App (${SINGLE_APP_ID})"

        # Optional: Enable agent-level observability for Workflow Builder & Deep Research agents
        TARGET_AGENTS="$AGENT_IDS"
        if [[ "$ENABLE_ALL_AGENTS" == "true" ]]; then
            echo "-> Discovering agents on app ${SINGLE_APP_ID}..."
            DISCOVERED=$(curl -sS \
                -H "Authorization: Bearer ${ACCESS_TOKEN}" \
                -H "X-Goog-User-Project: ${PROJECT_ID}" \
                "https://${API_HOST}/v1alpha/projects/${PROJECT_ID}/locations/${LOCATION}/collections/default_collection/engines/${SINGLE_APP_ID}/assistants/default_assistant/agents" | \
                python3 -c "import sys,json; d=json.load(sys.stdin); print(','.join(a['name'].split('/')[-1] for a in d.get('agents', []) if a.get('name')))" 2>/dev/null || true)
            if [[ -n "$DISCOVERED" ]]; then
                TARGET_AGENTS="${TARGET_AGENTS:+${TARGET_AGENTS},}${DISCOVERED}"
            fi
        fi

        if [[ -n "$TARGET_AGENTS" ]]; then
            IFS=',' read -ra AGENT_ARRAY <<< "$TARGET_AGENTS"
            for SINGLE_AGENT_ID in "${AGENT_ARRAY[@]}"; do
                SINGLE_AGENT_ID="$(echo "$SINGLE_AGENT_ID" | xargs)"
                [[ -z "$SINGLE_AGENT_ID" ]] && continue
                patch_observability \
                    "https://${API_HOST}/v1alpha/projects/${PROJECT_ID}/locations/${LOCATION}/collections/default_collection/engines/${SINGLE_APP_ID}/assistants/default_assistant/agents/${SINGLE_AGENT_ID}?updateMask=observabilityConfig" \
                    "{\"observabilityConfig\":{\"observabilityEnabled\":true,\"sensitiveLoggingEnabled\":${SENSITIVE_LOGGING}}}" \
                    "Agent (${SINGLE_APP_ID}/${SINGLE_AGENT_ID})" || echo "[Warning] Skipped agent ${SINGLE_AGENT_ID} (may not support agent-level observabilityConfig)."
            done
        fi
    done
else
    echo "[Info] No APP_ID specified; skipping Gemini Enterprise app-level configuration."
fi

# ------------------------------------------------------------------------------
# 2. Enable Usage Audit Logging for Gemini Notebook for business (NotebookLM)
# ------------------------------------------------------------------------------
echo "======================================================================"
echo "Enabling Observability for Gemini Notebook for business (Project: ${PROJECT_ID})"
echo "======================================================================"

patch_observability \
    "https://${API_HOST}/v1alpha/projects/${PROJECT_ID}?updateMask=customerProvidedConfig.notebooklmConfig.observabilityConfig" \
    "{\"customerProvidedConfig\":{\"notebooklmConfig\":{\"observabilityConfig\":{\"observabilityEnabled\":true,\"sensitiveLoggingEnabled\":${SENSITIVE_LOGGING}}}}}" \
    "Gemini Notebook for business (${PROJECT_ID})"

echo ""
echo "Audit Logging Configuration Completed Successfully!"
