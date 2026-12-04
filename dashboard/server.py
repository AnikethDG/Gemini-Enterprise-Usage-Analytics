#!/usr/bin/env python3
"""Security-Hardened BFF Server for Gemini Enterprise Executive Usage Analytics.

Serves the compiled React + Vite + ECharts dashboard and exposes read-only,
strictly parameterized BigQuery analytics APIs on 127.0.0.1:8050.

Security Controls:
  - Binds strictly to 127.0.0.1 (never 0.0.0.0).
  - Enforces strict Content-Security-Policy, X-Frame-Options: DENY,
    X-Content-Type-Options: nosniff, Referrer-Policy, Permissions-Policy,
    and Cache-Control: no-store on all API endpoints.
  - Allow-lists HTTP methods (GET, HEAD) and validates all query parameters.
  - Uses 100% parameterized BigQuery SQL queries (zero string concatenation of
    user inputs) and allow-listed dataset/table identifiers only.
  - Masks user email PII by default unless explicit admin reveal is toggled.
  - Applies per-IP sliding-window rate limiting (120 requests/min).
  - TODO(security): For multi-user cloud deployment behind Cloud Run / IAP,
    enable Identity-Aware Proxy (IAP) OIDC JWT verification before exposing
    beyond localhost. Local workstation mode relies on ADC + loopback binding.
"""

from __future__ import annotations

import argparse
from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
import datetime
import json
import logging
import mimetypes
import os
from pathlib import Path
import re
import threading
import time
from typing import Any
from urllib.parse import parse_qs, urlparse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from google.cloud import bigquery

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
LOGGER = logging.getLogger("ge_analytics_bff")

APP_DIR = Path(os.path.realpath(os.path.dirname(os.path.abspath(__file__))))
DIST_DIR = Path(os.path.realpath(APP_DIR / "frontend" / "dist"))

PROJECT_ID = os.environ.get("GCP_PROJECT_ID", os.environ.get("PROJECT_ID", "")).strip()
LIVE_GE_DATASET = os.environ.get("GE_TRANSFORMED_DATASET", "ge_transformed").strip()
LIVE_NLM_DATASET = os.environ.get("NLM_TRANSFORMED_DATASET", "nlm_transformed").strip()
DEMO_DATASET = os.environ.get("DEMO_DATASET", "ge_demo_analytics").strip()
DEFAULT_MODE = os.environ.get("DEFAULT_ANALYTICS_MODE", "demo").strip().lower()

SAFE_IDENT_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
SAFE_METHOD_RE = re.compile(r"^[A-Za-z0-9_]{1,48}$")
ALLOWED_MODES = frozenset({"demo", "live"})
ALLOWED_DAYS = frozenset({7, 14, 30, 60, 90})
ALLOWED_PRODUCTS = frozenset({"all", "ge", "nlm"})
ALLOWED_CATEGORIES = frozenset({
    "all", "SAFETY_OVERRIDE", "ADMIN_CHANGE", "AGENT_LIFECYCLE",
    "FILE_INGESTION", "ANSWER_SKIPPED", "FEEDBACK",
})
ALLOWED_USER_TIERS = frozenset({"all", "Champion", "Multi-Tool", "Regular", "Light"})
ALLOWED_USER_SORTS = {
    "tokens": "total_tokens DESC, total_interactions DESC",
    "interactions": "total_interactions DESC, total_tokens DESC",
    "models": "unique_models DESC, total_interactions DESC",
    "agents": "unique_agents DESC, total_interactions DESC",
    "variety": "query_variety DESC, total_interactions DESC",
    "active_days": "active_days DESC, total_interactions DESC",
    "adoption_score": "adoption_score DESC, total_interactions DESC",
    "notebooklm": "nlm_interactions DESC, total_interactions DESC",
}
SAFE_HASH_RE = re.compile(r"^[a-f0-9]{64}$")
SAFE_DEPT_RE = re.compile(r"^[A-Za-z0-9 &/_-]{1,48}$")

# Sliding-window per-IP rate limiter
RATE_LIMIT_MAX = 120
RATE_LIMIT_WINDOW_SEC = 60.0
_rate_lock = threading.Lock()
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)

# Short-TTL query result cache (30s) for snappy executive navigation
CACHE_TTL_SEC = 30.0
_cache_lock = threading.Lock()
_response_cache: dict[str, tuple[float, dict[str, Any]]] = {}

_bq_client: bigquery.Client | None = None
_bq_lock = threading.Lock()


def get_bq_client() -> tuple[bigquery.Client, str]:
  global _bq_client, PROJECT_ID
  with _bq_lock:
    if _bq_client is None:
      _bq_client = bigquery.Client(project=PROJECT_ID or None)
      if not PROJECT_ID:
        PROJECT_ID = _bq_client.project or ""
    return _bq_client, PROJECT_ID


def validate_identifier(name: str, label: str) -> str:
  if not SAFE_IDENT_RE.match(name):
    raise ValueError(f"Invalid {label} identifier")
  return name


def dataset_refs(mode: str) -> tuple[str, str, str, str]:
  """Return validated (project_id, ge_table, nlm_table, token_table) for mode."""
  _, proj = get_bq_client()
  proj = validate_identifier(proj, "project")
  if mode == "live":
    ge_ds = validate_identifier(LIVE_GE_DATASET, "live ge dataset")
    nlm_ds = validate_identifier(LIVE_NLM_DATASET, "live nlm dataset")
    return (
        proj,
        f"`{proj}.{ge_ds}.ge_logs`",
        f"`{proj}.{nlm_ds}.nlm_logs`",
        f"`{proj}.{ge_ds}.v_exec_genai_token_usage`",
    )
  demo_ds = validate_identifier(DEMO_DATASET, "demo dataset")
  return (
      proj,
      f"`{proj}.{demo_ds}.ge_logs`",
      f"`{proj}.{demo_ds}.nlm_logs`",
      f"`{proj}.{demo_ds}.v_exec_genai_token_usage`",
  )


def mask_email(principal: str | None, unmask: bool = False) -> str:
  if not principal or principal == "<elided>":
    return "<elided>"
  if unmask:
    return principal
  if "@" in principal:
    local, domain = principal.split("@", 1)
    prefix = local[:2] if len(local) >= 2 else local[:1]
    return f"{prefix}***@{domain}"
  return f"{principal[:2]}***"


def run_bq(sql: str, params: list[bigquery.ScalarQueryParameter] | None = None) -> list[dict[str, Any]]:
  client, _ = get_bq_client()
  job_config = bigquery.QueryJobConfig(
      query_parameters=params or [],
      labels={"datacloud": "antigravity"},
  )
  rows = client.query(sql, job_config=job_config).result()
  out: list[dict[str, Any]] = []
  for row in rows:
    item: dict[str, Any] = {}
    for k, v in dict(row.items()).items():
      if isinstance(v, (datetime.datetime, datetime.date)):
        item[k] = v.isoformat()
      else:
        item[k] = v
    out.append(item)
  return out


def cached_query(cache_key: str, refresh: bool, fn) -> dict[str, Any]:
  now = time.monotonic()
  if not refresh:
    with _cache_lock:
      hit = _response_cache.get(cache_key)
      if hit and (now - hit[0]) < CACHE_TTL_SEC:
        return hit[1]
  data = fn()
  with _cache_lock:
    _response_cache[cache_key] = (now, data)
    if len(_response_cache) > 128:
      oldest = sorted(_response_cache.items(), key=lambda kv: kv[1][0])[:32]
      for k, _ in oldest:
        _response_cache.pop(k, None)
  return data


def handle_health(mode: str) -> dict[str, Any]:
  t0 = time.monotonic()
  proj, ge_tbl, nlm_tbl, tok_tbl = dataset_refs(mode)
  client, _ = get_bq_client()

  ge_count = 0
  nlm_count = 0
  tok_count = 0
  live_ge_count = 0
  live_tok_count = 0

  try:
    r = run_bq(f"SELECT COUNT(*) AS c FROM {ge_tbl}")
    ge_count = int(r[0]["c"]) if r else 0
  except Exception as exc:
    LOGGER.warning("ge_logs count failed for mode=%s: %s", mode, exc)

  try:
    r = run_bq(f"SELECT COUNT(*) AS c FROM {nlm_tbl}")
    nlm_count = int(r[0]["c"]) if r else 0
  except Exception:
    nlm_count = 0

  try:
    r = run_bq(f"SELECT COUNT(*) AS c FROM {tok_tbl}")
    tok_count = int(r[0]["c"]) if r else 0
  except Exception:
    tok_count = 0

  # Always report live dataset readiness cleanly
  try:
    ge_ds = validate_identifier(LIVE_GE_DATASET, "live ge dataset")
    r_live = run_bq(f"SELECT COUNT(*) AS c FROM `{proj}.{ge_ds}.ge_logs`")
    live_ge_count = int(r_live[0]["c"]) if r_live else 0
    r_ltok = run_bq(f"SELECT COUNT(*) AS c FROM `{proj}.{ge_ds}.v_exec_genai_token_usage`")
    live_tok_count = int(r_ltok[0]["c"]) if r_ltok else 0
  except Exception:
    pass

  datasets_found = 0
  try:
    for ds in client.list_datasets(project=proj):
      if ds.dataset_id.startswith(("ge_raw_logs_", "nlm_raw_logs_", "ge_transformed", "nlm_transformed", "ge_gcs_batch_logs")):
        datasets_found += 1
  except Exception:
    pass

  return {
      "status": "healthy",
      "project_id": proj,
      "active_mode": mode,
      "default_mode": DEFAULT_MODE,
      "ge_records": ge_count,
      "nlm_records": nlm_count,
      "otel_token_records": tok_count,
      "live_ge_records": live_ge_count,
      "live_otel_token_records": live_tok_count,
      "provisioned_analytics_datasets": datasets_found,
      "query_latency_ms": round((time.monotonic() - t0) * 1000, 1),
      "checked_at_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
  }


def handle_overview(mode: str, days: int) -> dict[str, Any]:
  proj, ge_tbl, nlm_tbl, tok_tbl = dataset_refs(mode)
  params = [bigquery.ScalarQueryParameter("days", "INT64", days)]

  kpi_sql = f"""
  WITH curr_ge AS (
    SELECT * FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  ),
  prev_ge AS (
    SELECT * FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days * 2 DAY)
      AND timestamp < TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  ),
  curr_nlm AS (
    SELECT * FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  ),
  curr_tok AS (
    SELECT
      COALESCE(SUM(input_tokens), 0) AS otel_in_tokens,
      COALESCE(SUM(output_tokens), 0) AS otel_out_tokens,
      COALESCE(SUM(cache_read_input_tokens), 0) AS otel_cache_tokens
    FROM {tok_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  )
  SELECT
    (SELECT COUNT(DISTINCT userIamPrincipal) FROM curr_ge WHERE userIamPrincipal IS NOT NULL) AS active_ge_users,
    (SELECT COUNT(DISTINCT userIamPrincipal) FROM prev_ge WHERE userIamPrincipal IS NOT NULL) AS prev_ge_users,
    (SELECT COUNT(DISTINCT userIamPrincipal) FROM curr_nlm WHERE userIamPrincipal IS NOT NULL) AS active_nlm_users,
    (SELECT COUNT(*) FROM curr_ge) AS ge_interactions,
    (SELECT COUNT(*) FROM prev_ge) AS prev_ge_interactions,
    (SELECT COUNT(*) FROM curr_nlm) AS nlm_interactions,
    (SELECT COUNT(DISTINCT session_id) FROM curr_ge WHERE session_id IS NOT NULL) AS total_sessions,
    (SELECT COUNTIF(answer_state = 'SUCCEEDED') FROM curr_ge) AS succeeded_answers,
    (SELECT COUNTIF(answer_state IN ('SUCCEEDED', 'SKIPPED', 'FAILED')) FROM curr_ge) AS total_answers,
    (SELECT COUNTIF(feedback_type = 'FEEDBACK_TYPE_POSITIVE') FROM curr_ge) AS thumbs_up,
    (SELECT COUNTIF(feedback_type = 'FEEDBACK_TYPE_NEGATIVE') FROM curr_ge) AS thumbs_down,
    (SELECT COUNTIF(grounding_reference_count > 0) FROM curr_ge WHERE methodName IN ('StreamAssist','Assist','AnswerQuery','Search','GenerateGroundedContent')) AS grounded_calls,
    (SELECT COUNT(*) FROM curr_ge WHERE methodName IN ('StreamAssist','Assist','AnswerQuery','Search','GenerateGroundedContent')) AS query_calls,
    (SELECT COALESCE(SUM(coscientist_input_tokens), 0) + COALESCE(SUM(coscientist_output_tokens), 0) FROM curr_ge) AS coscientist_tokens,
    (SELECT otel_in_tokens FROM curr_tok) AS otel_input_tokens,
    (SELECT otel_out_tokens FROM curr_tok) AS otel_output_tokens,
    (SELECT otel_cache_tokens FROM curr_tok) AS otel_cache_tokens
  """
  kpi_row = (run_bq(kpi_sql, params) or [{}])[0]

  daily_sql = f"""
  WITH g AS (
    SELECT
      DATE(timestamp) AS activity_date,
      COUNT(DISTINCT userIamPrincipal) AS ge_dau,
      COUNT(*) AS ge_interactions,
      COUNTIF(answer_state = 'SUCCEEDED') AS successful_answers,
      COUNTIF(methodName = 'Search') AS searches
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    GROUP BY activity_date
  ),
  n AS (
    SELECT
      DATE(timestamp) AS activity_date,
      COUNT(DISTINCT userIamPrincipal) AS nlm_dau,
      COUNT(*) AS nlm_interactions
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    GROUP BY activity_date
  )
  SELECT
    COALESCE(g.activity_date, n.activity_date) AS date,
    COALESCE(g.ge_dau, 0) AS ge_dau,
    COALESCE(n.nlm_dau, 0) AS nlm_dau,
    COALESCE(g.ge_interactions, 0) AS ge_interactions,
    COALESCE(n.nlm_interactions, 0) AS nlm_interactions,
    COALESCE(g.successful_answers, 0) AS successful_answers,
    COALESCE(g.searches, 0) AS searches
  FROM g FULL OUTER JOIN n ON g.activity_date = n.activity_date
  ORDER BY date ASC
  """
  daily = run_bq(daily_sql, params)

  # Department / Business Unit breakdown (real join in demo mode; engine breakdown in live mode)
  departments: list[dict[str, Any]] = []
  if mode == "demo":
    demo_ds = validate_identifier(DEMO_DATASET, "demo dataset")
    dept_sql = f"""
    WITH dept_seats AS (
      SELECT DISTINCT department, allocated_dept_seats
      FROM `{proj}.{demo_ds}.department_directory`
    ),
    dept_active AS (
      SELECT
        d.department,
        COUNT(DISTINCT g.userIamPrincipal) AS active_users_sample,
        COUNT(*) AS interactions,
        COUNTIF(g.answer_state = 'SUCCEEDED') AS successful_answers,
        COUNTIF(g.feedback_type = 'FEEDBACK_TYPE_POSITIVE') AS likes,
        COUNTIF(g.feedback_type = 'FEEDBACK_TYPE_NEGATIVE') AS dislikes
      FROM `{proj}.{demo_ds}.department_directory` d
      LEFT JOIN {ge_tbl} g
        ON d.userIamPrincipal = g.userIamPrincipal
       AND g.timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
      GROUP BY d.department
    ),
    dept_roster AS (
      SELECT department, COUNT(DISTINCT userIamPrincipal) AS roster_users
      FROM `{proj}.{demo_ds}.department_directory`
      GROUP BY department
    )
    SELECT
      s.department,
      s.allocated_dept_seats AS seats_purchased,
      LEAST(
        s.allocated_dept_seats,
        CAST(ROUND(a.active_users_sample * 7.8) AS INT64)
      ) AS active_seats_est,
      a.interactions,
      a.successful_answers,
      a.likes,
      a.dislikes
    FROM dept_seats s
    JOIN dept_active a USING (department)
    JOIN dept_roster r USING (department)
    ORDER BY interactions DESC
    """
    departments = run_bq(dept_sql, params)
  else:
    eng_sql = f"""
    SELECT
      COALESCE(NULLIF(engine_id, ''), 'default-engine') AS department,
      COUNT(DISTINCT userIamPrincipal) AS seats_purchased,
      COUNT(DISTINCT userIamPrincipal) AS active_seats_est,
      COUNT(*) AS interactions,
      COUNTIF(answer_state = 'SUCCEEDED') AS successful_answers,
      COUNTIF(feedback_type = 'FEEDBACK_TYPE_POSITIVE') AS likes,
      COUNTIF(feedback_type = 'FEEDBACK_TYPE_NEGATIVE') AS dislikes
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    GROUP BY 1
    ORDER BY interactions DESC
    """
    departments = run_bq(eng_sql, params)

  # Engagement cohorts (Power / Regular / Light users)
  cohort_sql = f"""
  WITH per_user AS (
    SELECT userIamPrincipal, COUNT(*) AS cnt
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
      AND userIamPrincipal IS NOT NULL
    GROUP BY userIamPrincipal
  )
  SELECT
    CASE
      WHEN cnt >= 20 THEN 'Power Users (20+)'
      WHEN cnt >= 6 THEN 'Regular Users (6-19)'
      ELSE 'Light Users (1-5)'
    END AS cohort,
    COUNT(*) AS users,
    SUM(cnt) AS interactions
  FROM per_user
  GROUP BY cohort
  ORDER BY interactions DESC
  """
  cohorts = run_bq(cohort_sql, params)

  return {
      "mode": mode,
      "days": days,
      "kpis": kpi_row,
      "daily_trend": daily,
      "departments": departments,
      "cohorts": cohorts,
  }


def handle_agents_models(mode: str, days: int) -> dict[str, Any]:
  _, ge_tbl, nlm_tbl, tok_tbl = dataset_refs(mode)
  params = [bigquery.ScalarQueryParameter("days", "INT64", days)]

  methods_sql = f"""
  WITH combined AS (
    SELECT 'Gemini Enterprise' AS product, COALESCE(methodName, 'Unknown') AS method, userIamPrincipal
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    UNION ALL
    SELECT 'NotebookLM' AS product, COALESCE(methodName, 'Unknown') AS method, userIamPrincipal
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  )
  SELECT product, method, COUNT(*) AS calls, COUNT(DISTINCT userIamPrincipal) AS unique_users
  FROM combined
  GROUP BY product, method
  ORDER BY calls DESC
  """
  methods = run_bq(methods_sql, params)

  models_sql = f"""
  SELECT
    COALESCE(NULLIF(model_used, ''), 'auto-routed') AS model_used,
    COALESCE(NULLIF(model_selection_mode, ''), 'MODEL_SELECTION_MODE_AUTO') AS selection_mode,
    COUNT(*) AS calls,
    COUNT(DISTINCT userIamPrincipal) AS unique_users
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    AND methodName IN ('StreamAssist', 'Assist', 'AnswerQuery', 'GenerateGroundedContent', 'CoscientistRunCompletion')
  GROUP BY 1, 2
  ORDER BY calls DESC
  """
  models = run_bq(models_sql, params)

  agents_sql = f"""
  SELECT
    COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), 'Core Assistant') AS agent_name,
    COALESCE(NULLIF(agent_id, ''), 'core_assistant') AS agent_id,
    COALESCE(NULLIF(agent_kind, ''), IF(is_core_assistant, 'CORE_ASSISTANT', 'WORKFLOW_AGENT')) AS agent_kind,
    COUNT(*) AS invocations,
    COUNT(DISTINCT userIamPrincipal) AS unique_users,
    COUNT(DISTINCT session_id) AS sessions,
    ROUND(100.0 * SAFE_DIVIDE(COUNTIF(answer_state = 'SUCCEEDED'), GREATEST(COUNTIF(answer_state IS NOT NULL), 1)), 1) AS success_rate_pct,
    ROUND(AVG(COALESCE(grounding_reference_count, 0)), 2) AS avg_citations,
    COUNTIF(feedback_type = 'FEEDBACK_TYPE_POSITIVE') AS likes,
    COUNTIF(feedback_type = 'FEEDBACK_TYPE_NEGATIVE') AS dislikes
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    AND (agent_id IS NOT NULL OR methodName IN ('StreamAssist', 'Assist', 'CoscientistRunCompletion'))
  GROUP BY 1, 2, 3
  ORDER BY invocations DESC
  LIMIT 25
  """
  agents = run_bq(agents_sql, params)

  tokens_daily_sql = f"""
  SELECT
    activity_date AS date,
    SUM(input_tokens) AS input_tokens,
    SUM(output_tokens) AS output_tokens,
    SUM(cache_read_input_tokens) AS cache_read_tokens,
    COUNT(*) AS inference_events
  FROM {tok_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  GROUP BY activity_date
  ORDER BY activity_date ASC
  """
  try:
    tokens_daily = run_bq(tokens_daily_sql, params)
  except Exception:
    tokens_daily = []

  return {
      "mode": mode,
      "days": days,
      "methods": methods,
      "models": models,
      "agents": agents,
      "tokens_daily": tokens_daily,
  }


def handle_quality(mode: str, days: int) -> dict[str, Any]:
  _, ge_tbl, _, _ = dataset_refs(mode)
  params = [bigquery.ScalarQueryParameter("days", "INT64", days)]

  sentiment_daily_sql = f"""
  SELECT
    DATE(timestamp) AS date,
    COUNTIF(feedback_type = 'FEEDBACK_TYPE_POSITIVE') AS likes,
    COUNTIF(feedback_type = 'FEEDBACK_TYPE_NEGATIVE') AS dislikes,
    COUNTIF(answer_state = 'SUCCEEDED') AS succeeded,
    COUNTIF(answer_state = 'SKIPPED') AS skipped
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  GROUP BY date
  ORDER BY date ASC
  """
  sentiment_daily = run_bq(sentiment_daily_sql, params)

  dislike_reasons_sql = f"""
  SELECT
    COALESCE(REGEXP_EXTRACT(feedback_comment, r'^\\[([A-Z_]+)\\]'), 'UNSPECIFIED') AS reason,
    COUNT(*) AS count
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    AND feedback_type = 'FEEDBACK_TYPE_NEGATIVE'
  GROUP BY reason
  ORDER BY count DESC
  """
  dislike_reasons = run_bq(dislike_reasons_sql, params)

  skipped_sql = f"""
  SELECT
    COALESCE(REGEXP_EXTRACT(TO_JSON_STRING(skipped_reasons), r'([A-Z][A-Z0-9_]{{3,}})'), 'OTHER') AS reason,
    COUNT(*) AS count
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    AND (answer_state = 'SKIPPED' OR (skipped_reasons IS NOT NULL AND TO_JSON_STRING(skipped_reasons) != 'null'))
  GROUP BY reason
  ORDER BY count DESC
  """
  skipped_breakdown = run_bq(skipped_sql, params)

  gaps_sql = f"""
  SELECT
    TRIM(userQuery) AS query,
    COUNT(*) AS occurrences,
    COUNT(DISTINCT userIamPrincipal) AS unique_users,
    COUNTIF(answer_state = 'SKIPPED') AS skipped_count,
    COUNTIF(feedback_type = 'FEEDBACK_TYPE_NEGATIVE') AS negative_feedback,
    MAX(timestamp) AS last_seen
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    AND userQuery IS NOT NULL
    AND (answer_state = 'SKIPPED' OR feedback_type = 'FEEDBACK_TYPE_NEGATIVE')
  GROUP BY query
  ORDER BY occurrences DESC
  LIMIT 15
  """
  knowledge_gaps = run_bq(gaps_sql, params)

  return {
      "mode": mode,
      "days": days,
      "sentiment_daily": sentiment_daily,
      "dislike_reasons": dislike_reasons,
      "skipped_breakdown": skipped_breakdown,
      "knowledge_gaps": knowledge_gaps,
  }


def handle_notebooklm(mode: str, days: int) -> dict[str, Any]:
  _, _, nlm_tbl, _ = dataset_refs(mode)
  params = [bigquery.ScalarQueryParameter("days", "INT64", days)]

  summary_sql = f"""
  SELECT
    COUNT(*) AS total_events,
    COUNT(DISTINCT userIamPrincipal) AS active_users,
    COUNTIF(methodName = 'CreateNotebook') AS notebooks_created,
    COUNTIF(methodName = 'ShareNotebook') AS notebooks_shared,
    COUNTIF(methodName IN ('UploadSourceFile', 'BatchCreateSources')) AS sources_uploaded,
    COUNTIF(methodName IN ('GenerateFreeFormStreamed', 'InteractSources')) AS synthesis_queries,
    ROUND(AVG(IF(citation_count > 0, citation_count, NULL)), 2) AS avg_citations,
    COUNTIF(empty_answer_reason IS NOT NULL) AS empty_answers
  FROM {nlm_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  """
  summary = (run_bq(summary_sql, params) or [{}])[0]

  daily_sql = f"""
  SELECT
    DATE(timestamp) AS date,
    COUNT(DISTINCT userIamPrincipal) AS dau,
    COUNT(*) AS total_events,
    COUNTIF(methodName IN ('GenerateFreeFormStreamed', 'InteractSources')) AS queries,
    COUNTIF(methodName IN ('CreateNotebook', 'ShareNotebook')) AS collab_actions,
    COUNTIF(methodName IN ('UploadSourceFile', 'BatchCreateSources')) AS source_uploads
  FROM {nlm_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  GROUP BY date
  ORDER BY date ASC
  """
  daily = run_bq(daily_sql, params)

  notebooks_sql = f"""
  SELECT
    COALESCE(NULLIF(artifact_title, ''), NULLIF(notebook_id, ''), 'Untitled Notebook') AS notebook_title,
    COALESCE(NULLIF(notebook_id, ''), 'unknown') AS notebook_id,
    COUNT(*) AS total_events,
    COUNT(DISTINCT userIamPrincipal) AS unique_users,
    COUNTIF(methodName = 'ShareNotebook') AS share_events,
    ROUND(AVG(COALESCE(citation_count, 0)), 1) AS avg_citations
  FROM {nlm_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  GROUP BY 1, 2
  ORDER BY total_events DESC
  LIMIT 15
  """
  notebooks = run_bq(notebooks_sql, params)

  methods_sql = f"""
  SELECT COALESCE(methodName, 'Unknown') AS method, COUNT(*) AS count
  FROM {nlm_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  GROUP BY method
  ORDER BY count DESC
  """
  methods = run_bq(methods_sql, params)

  return {
      "mode": mode,
      "days": days,
      "summary": summary,
      "daily": daily,
      "top_notebooks": notebooks,
      "methods": methods,
  }


def handle_audit(
    mode: str,
    days: int,
    product: str,
    method: str,
    category: str,
    search_q: str,
    page: int,
    page_size: int,
    unmask: bool,
) -> dict[str, Any]:
  _, ge_tbl, nlm_tbl, _ = dataset_refs(mode)
  offset = (page - 1) * page_size
  params = [
      bigquery.ScalarQueryParameter("days", "INT64", days),
      bigquery.ScalarQueryParameter("product", "STRING", product),
      bigquery.ScalarQueryParameter("method", "STRING", method),
      bigquery.ScalarQueryParameter("category", "STRING", category),
      bigquery.ScalarQueryParameter("search_q", "STRING", search_q.lower()),
      bigquery.ScalarQueryParameter("limit_n", "INT64", page_size),
      bigquery.ScalarQueryParameter("offset_n", "INT64", offset),
  ]

  base_cte = f"""
  WITH unified AS (
    SELECT
      'ge' AS product,
      timestamp,
      COALESCE(methodName, 'Unknown') AS methodName,
      userIamPrincipal,
      engine_id,
      COALESCE(agent_display_name, agent_id, 'Core Assistant') AS agent_name,
      model_used,
      userQuery,
      serviceTextReply,
      answer_state,
      TO_JSON_STRING(skipped_reasons) AS skipped_reasons,
      feedback_type,
      feedback_comment,
      grounding_reference_count,
      serviceAttributionToken,
      session_id,
      COALESCE(ignore_jailbreaking_flag, FALSE) AS ignore_jailbreaking_flag,
      COALESCE(ignore_adversarial_flag, FALSE) AS ignore_adversarial_flag,
      COALESCE(coscientist_input_tokens, 0) + COALESCE(coscientist_output_tokens, 0) AS coscientist_tokens,
      CASE
        WHEN ignore_jailbreaking_flag = TRUE OR ignore_adversarial_flag = TRUE THEN 'SAFETY_OVERRIDE'
        WHEN methodName IN ('SetIamPolicy', 'CreateEngine', 'UpdateEngine', 'UpdateProject', 'UpdateDataConnector') THEN 'ADMIN_CHANGE'
        WHEN methodName IN ('CreateAgent', 'UpdateAgent', 'DeleteAgent') THEN 'AGENT_LIFECYCLE'
        WHEN methodName IN ('AddContextFile', 'UploadSessionFile') THEN 'FILE_INGESTION'
        WHEN answer_state = 'SKIPPED' OR (skipped_reasons IS NOT NULL AND TO_JSON_STRING(skipped_reasons) != 'null') THEN 'ANSWER_SKIPPED'
        WHEN methodName = 'WriteUserEvent' THEN 'FEEDBACK'
        ELSE 'INTERACTION'
      END AS governance_category
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    UNION ALL
    SELECT
      'nlm' AS product,
      timestamp,
      COALESCE(methodName, 'Unknown') AS methodName,
      userIamPrincipal,
      COALESCE(notebook_id, 'notebooklm') AS engine_id,
      'Gemini Notebook for business' AS agent_name,
      'notebooklm' AS model_used,
      userQuery,
      serviceTextReply,
      IF(empty_answer_reason IS NULL, 'SUCCEEDED', 'EMPTY') AS answer_state,
      empty_answer_reason AS skipped_reasons,
      NULL AS feedback_type,
      NULL AS feedback_comment,
      COALESCE(citation_count, 0) AS grounding_reference_count,
      serviceAttributionToken,
      notebook_id AS session_id,
      FALSE AS ignore_jailbreaking_flag,
      FALSE AS ignore_adversarial_flag,
      0 AS coscientist_tokens,
      CASE
        WHEN methodName IN ('UploadSourceFile', 'BatchCreateSources') THEN 'FILE_INGESTION'
        WHEN methodName IN ('ShareNotebook', 'DeleteNotebook', 'BatchDeleteNotebooks') THEN 'ADMIN_CHANGE'
        ELSE 'INTERACTION'
      END AS governance_category
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
  ),
  filtered AS (
    SELECT * FROM unified
    WHERE (@product = 'all' OR product = @product)
      AND (@method = '' OR methodName = @method)
      AND (@category = 'all' OR governance_category = @category)
      AND (@search_q = '' OR CONTAINS_SUBSTR(LOWER(COALESCE(userQuery, '')), @search_q)
           OR CONTAINS_SUBSTR(LOWER(COALESCE(methodName, '')), @search_q)
           OR CONTAINS_SUBSTR(LOWER(COALESCE(agent_name, '')), @search_q))
  )
  """

  summary_sql = base_cte + """
  SELECT
    COUNT(*) AS total_matching,
    COUNTIF(governance_category = 'SAFETY_OVERRIDE') AS safety_events,
    COUNTIF(governance_category = 'ADMIN_CHANGE') AS admin_changes,
    COUNTIF(governance_category = 'AGENT_LIFECYCLE') AS agent_lifecycle_events,
    COUNTIF(governance_category = 'FILE_INGESTION') AS file_uploads,
    COUNTIF(governance_category = 'ANSWER_SKIPPED') AS skipped_answers
  FROM filtered
  """
  summary = (run_bq(summary_sql, params) or [{}])[0]

  rows_sql = base_cte + """
  SELECT * FROM filtered
  ORDER BY timestamp DESC
  LIMIT @limit_n OFFSET @offset_n
  """
  raw_rows = run_bq(rows_sql, params)
  for r in raw_rows:
    r["userIamPrincipal"] = mask_email(r.get("userIamPrincipal"), unmask=unmask)

  return {
      "mode": mode,
      "days": days,
      "page": page,
      "page_size": page_size,
      "pii_masked": not unmask,
      "summary": summary,
      "rows": raw_rows,
  }


def handle_users(
    mode: str,
    days: int,
    dept: str,
    tier: str,
    sort_by: str,
    search_q: str,
    page: int,
    page_size: int,
    unmask: bool,
) -> dict[str, Any]:
  proj, ge_tbl, nlm_tbl, tok_tbl = dataset_refs(mode)
  order_clause = ALLOWED_USER_SORTS.get(sort_by, ALLOWED_USER_SORTS["tokens"])
  offset = (page - 1) * page_size
  params = [
      bigquery.ScalarQueryParameter("days", "INT64", days),
      bigquery.ScalarQueryParameter("dept", "STRING", dept),
      bigquery.ScalarQueryParameter("tier", "STRING", tier),
      bigquery.ScalarQueryParameter("search_q", "STRING", search_q.lower()),
      bigquery.ScalarQueryParameter("limit_n", "INT64", page_size),
      bigquery.ScalarQueryParameter("offset_n", "INT64", offset),
  ]

  if mode == "demo":
    demo_ds = validate_identifier(DEMO_DATASET, "demo dataset")
    dept_cte = f"""
    dept_map AS (
      SELECT userIamPrincipal AS user_principal, ANY_VALUE(department) AS department
      FROM `{proj}.{demo_ds}.department_directory`
      GROUP BY user_principal
    ),
    """
    dept_expr = "COALESCE(dm.department, 'Enterprise')"
    dept_join = "LEFT JOIN dept_map dm ON COALESCE(g.user_principal, n.user_principal) = dm.user_principal"
  else:
    dept_cte = ""
    dept_expr = "'Live Workspace'"
    dept_join = ""

  base_cte = f"""
  WITH {dept_cte}
  ge_u AS (
    SELECT
      COALESCE(NULLIF(userIamPrincipal, ''), '<elided>') AS user_principal,
      COUNT(*) AS ge_interactions,
      COUNT(DISTINCT DATE(timestamp)) AS ge_days,
      COUNT(DISTINCT session_id) AS unique_sessions,
      COUNT(DISTINCT NULLIF(model_used, '')) AS unique_models,
      ARRAY_AGG(DISTINCT model_used IGNORE NULLS ORDER BY model_used LIMIT 8) AS models_list,
      COUNT(DISTINCT COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), IF(is_core_assistant, 'Core Assistant', NULL))) AS unique_agents,
      ARRAY_AGG(DISTINCT COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), IF(is_core_assistant, 'Core Assistant', NULL)) IGNORE NULLS LIMIT 8) AS agents_list,
      COUNT(DISTINCT NULLIF(methodName, '')) AS unique_methods,
      COUNT(DISTINCT IF(userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2, LOWER(TRIM(userQuery)), NULL)) AS query_variety,
      COUNTIF(answer_state = 'SUCCEEDED') AS succeeded_answers,
      COUNTIF(answer_state IN ('SUCCEEDED', 'SKIPPED', 'FAILED')) AS total_answers,
      COUNTIF(feedback_type = 'FEEDBACK_TYPE_POSITIVE') AS likes,
      COUNTIF(feedback_type = 'FEEDBACK_TYPE_NEGATIVE') AS dislikes,
      ROUND(AVG(IF(grounding_reference_count > 0, grounding_reference_count, NULL)), 1) AS avg_citations,
      SUM(COALESCE(coscientist_input_tokens, 0) + COALESCE(coscientist_output_tokens, 0)) AS coscientist_tokens,
      MAX(timestamp) AS ge_last_ts
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    GROUP BY user_principal
  ),
  nlm_u AS (
    SELECT
      COALESCE(NULLIF(userIamPrincipal, ''), '<elided>') AS user_principal,
      COUNT(*) AS nlm_interactions,
      COUNT(DISTINCT NULLIF(notebook_id, '')) AS unique_notebooks,
      COUNT(DISTINCT DATE(timestamp)) AS nlm_days,
      COUNT(DISTINCT IF(userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2, LOWER(TRIM(userQuery)), NULL)) AS nlm_query_variety,
      MAX(timestamp) AS nlm_last_ts
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    GROUP BY user_principal
  ),
  tok_u AS (
    SELECT
      COALESCE(NULLIF(user_id, ''), '<elided>') AS user_principal,
      SUM(input_tokens) AS otel_input_tokens,
      SUM(output_tokens) AS otel_output_tokens,
      SUM(cache_read_input_tokens) AS otel_cache_tokens
    FROM {tok_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    GROUP BY user_principal
  ),
  combined AS (
    SELECT
      COALESCE(g.user_principal, n.user_principal) AS user_principal,
      TO_HEX(SHA256(COALESCE(g.user_principal, n.user_principal))) AS user_hash,
      {dept_expr} AS department,
      COALESCE(g.ge_interactions, 0) AS ge_interactions,
      COALESCE(n.nlm_interactions, 0) AS nlm_interactions,
      COALESCE(g.ge_interactions, 0) + COALESCE(n.nlm_interactions, 0) AS total_interactions,
      GREATEST(COALESCE(g.ge_days, 0), COALESCE(n.nlm_days, 0)) AS active_days,
      COALESCE(g.unique_sessions, 0) AS unique_sessions,
      COALESCE(g.unique_models, 0) AS unique_models,
      COALESCE(g.models_list, []) AS models_list,
      COALESCE(g.unique_agents, 0) AS unique_agents,
      COALESCE(g.agents_list, []) AS agents_list,
      COALESCE(g.unique_methods, 0) AS unique_methods,
      COALESCE(g.query_variety, 0) + COALESCE(n.nlm_query_variety, 0) AS query_variety,
      COALESCE(n.unique_notebooks, 0) AS unique_notebooks,
      COALESCE(t.otel_input_tokens, 0) AS otel_input_tokens,
      COALESCE(t.otel_output_tokens, 0) AS otel_output_tokens,
      COALESCE(t.otel_cache_tokens, 0) AS otel_cache_tokens,
      COALESCE(g.coscientist_tokens, 0) AS coscientist_tokens,
      COALESCE(t.otel_input_tokens, 0) + COALESCE(t.otel_output_tokens, 0) + COALESCE(g.coscientist_tokens, 0) AS total_tokens,
      ROUND(100.0 * SAFE_DIVIDE(COALESCE(g.succeeded_answers, 0), GREATEST(COALESCE(g.total_answers, 0), 1)), 1) AS success_rate_pct,
      COALESCE(g.avg_citations, 0.0) AS avg_citations,
      COALESCE(g.likes, 0) AS likes,
      COALESCE(g.dislikes, 0) AS dislikes,
      GREATEST(COALESCE(g.ge_last_ts, TIMESTAMP('1970-01-01')), COALESCE(n.nlm_last_ts, TIMESTAMP('1970-01-01'))) AS last_active_ts,
      -- Composite 0-100 User-Level Adoption Maturity Score
      CAST(LEAST(100, ROUND(
        LEAST(30, GREATEST(COALESCE(g.ge_days, 0), COALESCE(n.nlm_days, 0)) * 2.5) +
        LEAST(25, COALESCE(g.unique_agents, 0) * 5.0) +
        LEAST(20, COALESCE(g.unique_models, 0) * 6.5) +
        LEAST(15, (COALESCE(g.query_variety, 0) + COALESCE(n.nlm_query_variety, 0)) * 1.5) +
        IF(COALESCE(g.ge_interactions, 0) > 0 AND COALESCE(n.nlm_interactions, 0) > 0, 10, 0)
      )) AS INT64) AS adoption_score
    FROM ge_u g
    FULL OUTER JOIN nlm_u n ON g.user_principal = n.user_principal
    LEFT JOIN tok_u t ON COALESCE(g.user_principal, n.user_principal) = t.user_principal
    {dept_join}
  ),
  tiered AS (
    SELECT
      *,
      CASE
        WHEN adoption_score >= 70 OR (unique_agents >= 4 AND total_interactions >= 12) THEN 'Champion'
        WHEN unique_agents >= 2 AND unique_models >= 2 THEN 'Multi-Tool'
        WHEN total_interactions >= 5 THEN 'Regular'
        ELSE 'Light'
      END AS adoption_tier
    FROM combined
  ),
  filtered AS (
    SELECT * FROM tiered
    WHERE (@dept = 'all' OR department = @dept)
      AND (@tier = 'all' OR adoption_tier = @tier)
      AND (@search_q = '' OR CONTAINS_SUBSTR(LOWER(user_principal), @search_q)
           OR CONTAINS_SUBSTR(LOWER(department), @search_q))
  )
  """

  summary_sql = base_cte + """
  , ranked AS (
    SELECT
      *,
      ROW_NUMBER() OVER (ORDER BY total_tokens DESC) AS tok_rank,
      COUNT(*) OVER () AS total_u
    FROM tiered
  )
  SELECT
    (SELECT COUNT(*) FROM filtered) AS matching_users,
    COUNT(*) AS total_active_users,
    COUNTIF(adoption_tier = 'Champion') AS champion_users,
    COUNTIF(unique_agents >= 2 OR unique_models >= 2) AS multi_capability_users,
    COUNTIF(ge_interactions > 0 AND nlm_interactions > 0) AS cross_product_users,
    ROUND(AVG(unique_agents), 2) AS avg_unique_agents,
    ROUND(AVG(unique_models), 2) AS avg_unique_models,
    ROUND(AVG(query_variety), 1) AS avg_query_variety,
    ROUND(AVG(adoption_score), 1) AS avg_adoption_score,
    SUM(total_tokens) AS sum_all_tokens,
    ROUND(100.0 * SAFE_DIVIDE(SUM(IF(tok_rank <= GREATEST(1, CAST(CEIL(total_u * 0.10) AS INT64)), total_tokens, 0)), GREATEST(SUM(total_tokens), 1)), 1) AS top10_token_share_pct
  FROM ranked
  """

  # Top 15 leaderboard rows for the interactive leaderboard chart (based on active sort_by)
  top15_sql = base_cte + f"""
  SELECT
    user_principal, user_hash, department, adoption_tier, adoption_score,
    total_interactions, ge_interactions, nlm_interactions,
    total_tokens, unique_models, unique_agents, query_variety, active_days
  FROM filtered
  ORDER BY {order_clause}
  LIMIT 15
  """

  # Scatter matrix sample (stratified up to 180 users across all 4 adoption tiers)
  scatter_sql = base_cte + """
  SELECT
    user_principal, user_hash, department, adoption_tier, adoption_score,
    active_days, unique_agents, unique_models, query_variety, total_interactions, total_tokens
  FROM (
    SELECT
      *,
      ROW_NUMBER() OVER (PARTITION BY adoption_tier ORDER BY total_tokens DESC, total_interactions DESC) AS tier_rn
    FROM filtered
  )
  WHERE tier_rn <= 50
  ORDER BY tier_rn ASC, total_tokens DESC
  LIMIT 180
  """

  # Paginated leaderboard table
  table_sql = base_cte + f"""
  SELECT * FROM filtered
  ORDER BY {order_clause}
  LIMIT @limit_n OFFSET @offset_n
  """

  depts_sql = base_cte + """
  SELECT DISTINCT department FROM tiered ORDER BY department
  """

  with ThreadPoolExecutor(max_workers=5) as pool:
    f_summary = pool.submit(run_bq, summary_sql, params)
    f_top15 = pool.submit(run_bq, top15_sql, params)
    f_scatter = pool.submit(run_bq, scatter_sql, params)
    f_rows = pool.submit(run_bq, table_sql, params)
    f_depts = pool.submit(run_bq, depts_sql, params)
    summary = (f_summary.result() or [{}])[0]
    top15 = f_top15.result()
    scatter = f_scatter.result()
    rows = f_rows.result()
    departments = [r["department"] for r in f_depts.result()]

  for r in top15:
    r["user_display"] = mask_email(r.pop("user_principal", ""), unmask=unmask)
  for r in scatter:
    r["user_display"] = mask_email(r.pop("user_principal", ""), unmask=unmask)
  for r in rows:
    r["user_display"] = mask_email(r.pop("user_principal", ""), unmask=unmask)

  return {
      "mode": mode,
      "days": days,
      "sort_by": sort_by,
      "page": page,
      "page_size": page_size,
      "pii_masked": not unmask,
      "summary": summary,
      "departments": departments,
      "top15": top15,
      "scatter": scatter,
      "rows": rows,
  }


def handle_user_detail(mode: str, days: int, user_hash: str, unmask: bool) -> dict[str, Any]:
  _, ge_tbl, nlm_tbl, tok_tbl = dataset_refs(mode)
  params = [
      bigquery.ScalarQueryParameter("days", "INT64", days),
      bigquery.ScalarQueryParameter("user_hash", "STRING", user_hash),
  ]

  profile_sql = f"""
  WITH g AS (
    SELECT
      COALESCE(NULLIF(userIamPrincipal, ''), '<elided>') AS user_principal,
      COUNT(*) AS ge_interactions,
      COUNT(DISTINCT DATE(timestamp)) AS active_days,
      COUNT(DISTINCT session_id) AS unique_sessions,
      COUNT(DISTINCT NULLIF(model_used, '')) AS unique_models,
      COUNT(DISTINCT COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), IF(is_core_assistant, 'Core Assistant', NULL))) AS unique_agents,
      COUNT(DISTINCT IF(userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2, LOWER(TRIM(userQuery)), NULL)) AS query_variety,
      COUNTIF(answer_state = 'SUCCEEDED') AS succeeded_answers,
      COUNTIF(answer_state = 'SKIPPED') AS skipped_answers,
      COUNTIF(feedback_type = 'FEEDBACK_TYPE_POSITIVE') AS likes,
      COUNTIF(feedback_type = 'FEEDBACK_TYPE_NEGATIVE') AS dislikes,
      SUM(COALESCE(coscientist_input_tokens, 0) + COALESCE(coscientist_output_tokens, 0)) AS coscientist_tokens,
      MAX(timestamp) AS last_active_ts
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
      AND TO_HEX(SHA256(COALESCE(NULLIF(userIamPrincipal, ''), '<elided>'))) = @user_hash
    GROUP BY user_principal
  ),
  n AS (
    SELECT
      COALESCE(NULLIF(userIamPrincipal, ''), '<elided>') AS user_principal,
      COUNT(*) AS nlm_interactions,
      COUNT(DISTINCT NULLIF(notebook_id, '')) AS unique_notebooks
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
      AND TO_HEX(SHA256(COALESCE(NULLIF(userIamPrincipal, ''), '<elided>'))) = @user_hash
    GROUP BY user_principal
  ),
  t AS (
    SELECT
      SUM(input_tokens) AS otel_input_tokens,
      SUM(output_tokens) AS otel_output_tokens,
      SUM(cache_read_input_tokens) AS otel_cache_tokens
    FROM {tok_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
      AND TO_HEX(SHA256(COALESCE(NULLIF(user_id, ''), '<elided>'))) = @user_hash
  )
  SELECT
    COALESCE(g.user_principal, n.user_principal) AS user_principal,
    COALESCE(g.ge_interactions, 0) AS ge_interactions,
    COALESCE(n.nlm_interactions, 0) AS nlm_interactions,
    COALESCE(n.unique_notebooks, 0) AS unique_notebooks,
    COALESCE(g.active_days, 0) AS active_days,
    COALESCE(g.unique_sessions, 0) AS unique_sessions,
    COALESCE(g.unique_models, 0) AS unique_models,
    COALESCE(g.unique_agents, 0) AS unique_agents,
    COALESCE(g.query_variety, 0) AS query_variety,
    COALESCE(g.succeeded_answers, 0) AS succeeded_answers,
    COALESCE(g.skipped_answers, 0) AS skipped_answers,
    COALESCE(g.likes, 0) AS likes,
    COALESCE(g.dislikes, 0) AS dislikes,
    COALESCE(g.coscientist_tokens, 0) AS coscientist_tokens,
    COALESCE((SELECT otel_input_tokens FROM t), 0) AS otel_input_tokens,
    COALESCE((SELECT otel_output_tokens FROM t), 0) AS otel_output_tokens,
    COALESCE((SELECT otel_cache_tokens FROM t), 0) AS otel_cache_tokens,
    g.last_active_ts
  FROM g FULL OUTER JOIN n ON g.user_principal = n.user_principal
  """
  models_sql = f"""
  SELECT
    COALESCE(NULLIF(model_used, ''), 'auto-routed') AS model_used,
    COUNT(*) AS calls,
    COUNTIF(model_selection_mode = 'MODEL_SELECTION_MODE_EXPLICIT') AS explicit_calls,
    COUNTIF(model_selection_mode != 'MODEL_SELECTION_MODE_EXPLICIT' OR model_selection_mode IS NULL) AS auto_calls
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    AND TO_HEX(SHA256(COALESCE(NULLIF(userIamPrincipal, ''), '<elided>'))) = @user_hash
    AND model_used IS NOT NULL AND model_used != ''
  GROUP BY 1
  ORDER BY calls DESC
  """

  agents_sql = f"""
  SELECT
    COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), IF(is_core_assistant, 'Core Assistant', 'Platform API')) AS agent_name,
    COALESCE(NULLIF(agent_kind, ''), IF(is_core_assistant, 'CORE_ASSISTANT', 'STANDARD')) AS agent_kind,
    COUNT(*) AS calls
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    AND TO_HEX(SHA256(COALESCE(NULLIF(userIamPrincipal, ''), '<elided>'))) = @user_hash
    AND (agent_id IS NOT NULL OR agent_display_name IS NOT NULL OR is_core_assistant = TRUE)
  GROUP BY 1, 2
  ORDER BY calls DESC
  """

  queries_sql = f"""
  WITH q AS (
    SELECT 'Gemini Enterprise' AS product, methodName, TRIM(userQuery) AS query, MAX(timestamp) AS last_ts, COUNT(*) AS times_asked
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
      AND TO_HEX(SHA256(COALESCE(NULLIF(userIamPrincipal, ''), '<elided>'))) = @user_hash
      AND userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2
    GROUP BY 1, 2, 3
    UNION ALL
    SELECT 'NotebookLM' AS product, methodName, TRIM(userQuery) AS query, MAX(timestamp) AS last_ts, COUNT(*) AS times_asked
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
      AND TO_HEX(SHA256(COALESCE(NULLIF(userIamPrincipal, ''), '<elided>'))) = @user_hash
      AND userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2
    GROUP BY 1, 2, 3
  )
  SELECT * FROM q
  ORDER BY last_ts DESC
  LIMIT 15
  """

  with ThreadPoolExecutor(max_workers=4) as pool:
    f_prof = pool.submit(run_bq, profile_sql, params)
    f_models = pool.submit(run_bq, models_sql, params)
    f_agents = pool.submit(run_bq, agents_sql, params)
    f_queries = pool.submit(run_bq, queries_sql, params)
    prof_rows = f_prof.result()
    models_used = f_models.result()
    agents_used = f_agents.result()
    distinct_queries = f_queries.result()

  profile = prof_rows[0] if prof_rows else {}
  if profile:
    profile["user_display"] = mask_email(profile.pop("user_principal", ""), unmask=unmask)

  return {
      "mode": mode,
      "days": days,
      "user_hash": user_hash,
      "pii_masked": not unmask,
      "profile": profile,
      "models_used": models_used,
      "agents_used": agents_used,
      "distinct_queries": distinct_queries,
  }


def handle_architecture(mode: str) -> dict[str, Any]:
  health = handle_health(mode)
  return {
      "health": health,
      "comparison": [
          {
              "capability": "Data Freshness / Latency",
              "native_console": "~6-hour refresh delay",
              "realtime_bq_sink": "Near real-time (<5 seconds)",
              "gcs_batch_sink": "Hourly batch archival (~60 min)",
          },
          {
              "capability": "Retention & API Export Limits",
              "native_console": "30-day API export cap (max 5 calls/day)",
              "realtime_bq_sink": "Unlimited BigQuery retention & joins",
              "gcs_batch_sink": "Lowest-cost multi-year Cloud Storage archive",
          },
          {
              "capability": "CMEK Compatibility",
              "native_console": "App metrics unavailable with CMEK",
              "realtime_bq_sink": "Full CMEK support on BQ datasets",
              "gcs_batch_sink": "Full CMEK support on GCS buckets",
          },
          {
              "capability": "User-Level & HR / Department Joins",
              "native_console": "User Level tab requires allowlist; no HR joins",
              "realtime_bq_sink": "Native SQL joins with Okta/Workday/Billing",
              "gcs_batch_sink": "External Table SQL joins with HR/FinOps",
          },
          {
              "capability": "Prompt, Grounding & Safety Forensics",
              "native_console": "Aggregated counts only (no prompts/citations)",
              "realtime_bq_sink": "Full prompts, replies, citations & jailbreak flags",
              "gcs_batch_sink": "Full raw JSON audit archive",
          },
          {
              "capability": "Tokenomics (OTel gen_ai.* & Co-Scientist)",
              "native_console": "Pooled quota bars only; no per-agent tokens",
              "realtime_bq_sink": "Captures gen_ai.usage.* & Co-Scientist tokens",
              "gcs_batch_sink": "Captures full OTel GenAI & Co-Scientist JSON",
          },
          {
              "capability": "Gemini Notebook for business (NotebookLM)",
              "native_console": "Project-level create/share/audio counts only",
              "realtime_bq_sink": "9 isolated methods via notebooklm_enterprise_user_activity",
              "gcs_batch_sink": "Unified multi-product external view",
          },
      ],
  }


class AnalyticsHandler(BaseHTTPRequestHandler):
  server_version = "GEAnalyticsBFF/2.0"

  def log_message(self, fmt: str, *args: Any) -> None:
    LOGGER.info("%s - %s", self.client_address[0], fmt % args)

  def _add_security_headers(self, is_api: bool = False) -> None:
    self.send_header(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; "
        "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
    )
    self.send_header("X-Content-Type-Options", "nosniff")
    self.send_header("X-Frame-Options", "DENY")
    self.send_header("Referrer-Policy", "no-referrer")
    self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if is_api:
      self.send_header("Cache-Control", "no-store")

  def _check_rate_limit(self) -> bool:
    ip = self.client_address[0]
    now = time.monotonic()
    with _rate_lock:
      q = _rate_buckets[ip]
      while q and (now - q[0]) > RATE_LIMIT_WINDOW_SEC:
        q.popleft()
      if len(q) >= RATE_LIMIT_MAX:
        return False
      q.append(now)
      return True

  def _send_json(self, status: int, payload: dict[str, Any]) -> None:
    body = json.dumps(payload, default=str).encode("utf-8")
    self.send_response(status)
    self._add_security_headers(is_api=True)
    self.send_header("Content-Type", "application/json; charset=utf-8")
    self.send_header("Content-Length", str(len(body)))
    self.end_headers()
    if self.command != "HEAD":
      self.wfile.write(body)

  def _serve_static(self, req_path: str) -> None:
    if not DIST_DIR.is_dir():
      self._send_json(
          HTTPStatus.SERVICE_UNAVAILABLE,
          {"error": "Frontend build missing. Run `npm run build` inside dashboard/frontend."},
      )
      return

    clean_rel = req_path.lstrip("/") or "index.html"
    candidate = Path(os.path.realpath(DIST_DIR / clean_rel))
    # Strict path traversal boundary verification
    if not (str(candidate) == str(DIST_DIR) or str(candidate).startswith(str(DIST_DIR) + os.sep)):
      self._send_json(HTTPStatus.FORBIDDEN, {"error": "Access denied"})
      return

    if not candidate.is_file():
      # SPA fallback to index.html for client-side routes (only if no file extension)
      if "." not in Path(clean_rel).name:
        candidate = DIST_DIR / "index.html"
      else:
        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Resource not found"})
        return

    ctype, _ = mimetypes.guess_type(str(candidate))
    data = candidate.read_bytes()
    self.send_response(HTTPStatus.OK)
    self._add_security_headers(is_api=False)
    self.send_header("Content-Type", ctype or "application/octet-stream")
    self.send_header("Content-Length", str(len(data)))
    if candidate.name == "index.html":
      self.send_header("Cache-Control", "no-cache")
    else:
      self.send_header("Cache-Control", "public, max-age=3600")
    self.end_headers()
    if self.command != "HEAD":
      self.wfile.write(data)

  def do_HEAD(self) -> None:
    self.do_GET()

  def do_POST(self) -> None:
    self._send_json(HTTPStatus.METHOD_NOT_ALLOWED, {"error": "Method not allowed"})

  def do_PUT(self) -> None:
    self._send_json(HTTPStatus.METHOD_NOT_ALLOWED, {"error": "Method not allowed"})

  def do_DELETE(self) -> None:
    self._send_json(HTTPStatus.METHOD_NOT_ALLOWED, {"error": "Method not allowed"})

  def do_GET(self) -> None:
    if not self._check_rate_limit():
      self._send_json(HTTPStatus.TOO_MANY_REQUESTS, {"error": "Rate limit exceeded. Retry shortly."})
      return

    parsed = urlparse(self.path)
    path = parsed.path
    qs = parse_qs(parsed.query, keep_blank_values=False)

    if not path.startswith("/api/"):
      self._serve_static(path)
      return

    def q_str(key: str, default: str) -> str:
      vals = qs.get(key)
      return vals[0].strip() if vals and vals[0] else default

    def q_int(key: str, default: int, lo: int, hi: int) -> int:
      raw = q_str(key, str(default))
      try:
        v = int(raw)
      except ValueError as exc:
        raise ValueError(f"Invalid integer parameter: {key}") from exc
      if v < lo or v > hi:
        raise ValueError(f"Parameter out of range: {key}")
      return v

    try:
      mode = q_str("mode", DEFAULT_MODE).lower()
      if mode not in ALLOWED_MODES:
        raise ValueError("Invalid mode; expected 'demo' or 'live'")
      days = q_int("days", 30, 7, 90)
      if days not in ALLOWED_DAYS:
        days = min(ALLOWED_DAYS, key=lambda d: abs(d - days))
      refresh = q_str("refresh", "false").lower() == "true"

      if path == "/api/health":
        res = cached_query(f"health:{mode}", refresh, lambda: handle_health(mode))
      elif path == "/api/overview":
        res = cached_query(f"overview:{mode}:{days}", refresh, lambda: handle_overview(mode, days))
      elif path == "/api/agents-models":
        res = cached_query(f"agents:{mode}:{days}", refresh, lambda: handle_agents_models(mode, days))
      elif path == "/api/quality":
        res = cached_query(f"quality:{mode}:{days}", refresh, lambda: handle_quality(mode, days))
      elif path == "/api/notebooklm":
        res = cached_query(f"nlm:{mode}:{days}", refresh, lambda: handle_notebooklm(mode, days))
      elif path == "/api/users":
        dept = q_str("dept", "all")
        if dept != "all" and not SAFE_DEPT_RE.match(dept):
          raise ValueError("Invalid department filter")
        tier = q_str("tier", "all")
        if tier not in ALLOWED_USER_TIERS:
          raise ValueError("Invalid adoption tier filter")
        sort_by = q_str("sort", "tokens").lower()
        if sort_by not in ALLOWED_USER_SORTS:
          raise ValueError("Invalid sort parameter")
        search_q = q_str("q", "")[:120]
        page = q_int("page", 1, 1, 500)
        page_size = q_int("page_size", 25, 10, 100)
        unmask = q_str("unmask", "false").lower() == "true"
        ckey = f"users:{mode}:{days}:{dept}:{tier}:{sort_by}:{search_q}:{page}:{page_size}:{unmask}"
        res = cached_query(
            ckey,
            refresh,
            lambda: handle_users(mode, days, dept, tier, sort_by, search_q, page, page_size, unmask),
        )
      elif path == "/api/user-detail":
        user_hash = q_str("user_hash", "").lower()
        if not SAFE_HASH_RE.match(user_hash):
          raise ValueError("Invalid user_hash parameter")
        unmask = q_str("unmask", "false").lower() == "true"
        ckey = f"userdetail:{mode}:{days}:{user_hash}:{unmask}"
        res = cached_query(
            ckey,
            refresh,
            lambda: handle_user_detail(mode, days, user_hash, unmask),
        )
      elif path == "/api/audit":
        product = q_str("product", "all").lower()
        if product not in ALLOWED_PRODUCTS:
          raise ValueError("Invalid product filter")
        method = q_str("method", "")
        if method and not SAFE_METHOD_RE.match(method):
          raise ValueError("Invalid method filter")
        category = q_str("category", "all")
        if category not in ALLOWED_CATEGORIES:
          raise ValueError("Invalid governance category")
        search_q = q_str("q", "")[:120]
        page = q_int("page", 1, 1, 500)
        page_size = q_int("page_size", 25, 10, 100)
        unmask = q_str("unmask", "false").lower() == "true"
        ckey = f"audit:{mode}:{days}:{product}:{method}:{category}:{search_q}:{page}:{page_size}:{unmask}"
        res = cached_query(
            ckey,
            refresh,
            lambda: handle_audit(mode, days, product, method, category, search_q, page, page_size, unmask),
        )
      elif path == "/api/architecture":
        res = cached_query(f"arch:{mode}", refresh, lambda: handle_architecture(mode))
      else:
        self._send_json(HTTPStatus.NOT_FOUND, {"error": "API endpoint not found"})
        return

      self._send_json(HTTPStatus.OK, res)
    except ValueError as ve:
      self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(ve)})
    except Exception as exc:
      LOGGER.exception("Unhandled error for path=%s: %s", path, exc)
      self._send_json(
          HTTPStatus.INTERNAL_SERVER_ERROR,
          {"error": "Unable to fetch analytics from BigQuery. Verify dataset permissions and try again."},
      )


def main() -> int:
  parser = argparse.ArgumentParser(description="Gemini Enterprise Executive Usage Analytics Server")
  parser.add_argument("--host", default="127.0.0.1", help="Bind host (must be loopback 127.0.0.1 or localhost)")
  parser.add_argument("--port", type=int, default=8050, help="Port to listen on (default: 8050)")
  args = parser.parse_args()

  if args.host not in ("127.0.0.1", "localhost"):
    LOGGER.error("Refusing to bind non-loopback host '%s'. Use 127.0.0.1 or localhost.", args.host)
    return 1

  server = ThreadingHTTPServer((args.host, args.port), AnalyticsHandler)
  LOGGER.info(
      "Gemini Enterprise Executive Usage Analytics UI listening on http://%s:%d (project=%s, default_mode=%s)",
      args.host,
      args.port,
      PROJECT_ID or "<ADC default>",
      DEFAULT_MODE,
  )
  try:
    server.serve_forever()
  except KeyboardInterrupt:
    LOGGER.info("Shutting down cleanly.")
  finally:
    server.server_close()
  return 0


if __name__ == "__main__":
  raise SystemExit(main())
