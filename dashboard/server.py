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
  - Optional MASK_PROJECT_ID=true redacts the GCP project ID from API responses
    for safe screenshot capture.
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
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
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
DEFAULT_MODE = "live"
# Display-only local profile. Never use this name to establish identity or access.
VIEWER_NAME = os.environ.get('DASHBOARD_VIEWER_NAME', os.environ.get('USER', '')).strip()
if not VIEWER_NAME or len(VIEWER_NAME) > 80 or '@' in VIEWER_NAME or not VIEWER_NAME.isprintable():
  VIEWER_NAME = 'Local viewer'
# A controlled pilot can include scripted activity even on a user account.
PILOT_TRAFFIC = os.environ.get("PILOT_TRAFFIC", "false").strip().lower() == "true"
MASK_PROJECT_ID = os.environ.get("MASK_PROJECT_ID", "false").strip().lower() == "true"

SAFE_IDENT_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
SAFE_METHOD_RE = re.compile(r"^[A-Za-z0-9_]{1,48}$")
ALLOWED_MODES = frozenset({"demo", "live"})
ALLOWED_DAYS = frozenset({7, 14, 30, 60, 90})
ALLOWED_PRODUCTS = frozenset({"all", "ge", "nlm"})
ALLOWED_CATEGORIES = frozenset({
    "all", "SAFETY_OVERRIDE", "MODEL_ARMOR_DISPUTE", "API_ERROR",
    "ADMIN_CHANGE", "AGENT_LIFECYCLE", "FILE_INGESTION",
    "ANSWER_SKIPPED", "FEEDBACK",
})
ALLOWED_USER_TIERS = frozenset({"all", "1", "2-5", "6-14", "15+"})
ALLOWED_USER_SORTS = {
    "tokens": "total_tokens DESC, total_interactions DESC",
    "interactions": "total_interactions DESC, total_tokens DESC",
    "models": "unique_models DESC, total_interactions DESC",
    "agents": "unique_agents DESC, total_interactions DESC",
    "variety": "query_variety DESC, total_interactions DESC",
    "active_days": "active_days DESC, total_interactions DESC",
    "notebooklm": "nlm_interactions DESC, total_interactions DESC",
}
SAFE_HASH_RE = re.compile(r"^[a-f0-9]{64}$")
SAFE_DEPT_RE = re.compile(r"^[A-Za-z0-9 &/_-]{1,48}$")

POS_FB_SQL = "('LIKE', 'FEEDBACK_TYPE_POSITIVE')"
NEG_FB_SQL = "('DISLIKE', 'FEEDBACK_TYPE_NEGATIVE')"
OK_HUMAN_SQL = "NOT COALESCE(is_error, FALSE) AND NOT COALESCE(is_service_agent, FALSE)"
VALID_USER_SQL = "NULLIF(userIamPrincipal, '') IS NOT NULL AND userIamPrincipal != '<elided>'"

# Sliding-window per-IP rate limiter
RATE_LIMIT_MAX = 120
RATE_LIMIT_WINDOW_SEC = 60.0
_rate_lock = threading.Lock()
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)

# Short-TTL query result cache (30s) for snappy executive navigation
CACHE_TTL_SEC = 30.0
_cache_lock = threading.Lock()
_response_cache: dict[str, tuple[float, dict[str, Any]]] = {}

# Metadata cache (60s) for department_directory existence & demo anchor timestamp
META_TTL_SEC = 60.0
_meta_lock = threading.Lock()
_dept_exists_cache: dict[str, tuple[float, bool]] = {}
_anchor_cache: dict[str, tuple[float, str]] = {}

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


def display_project_id(proj: str) -> str:
  return "gcp-project-redacted" if MASK_PROJECT_ID else proj


def dataset_refs(mode: str) -> tuple[str, str, str, str, str]:
  """Return validated (project_id, ge_ds, ge_table, nlm_table, token_table) for mode."""
  _, proj = get_bq_client()
  proj = validate_identifier(proj, "project")
  if mode == "live":
    ge_ds = validate_identifier(LIVE_GE_DATASET, "live ge dataset")
    nlm_ds = validate_identifier(LIVE_NLM_DATASET, "live nlm dataset")
    return (
        proj,
        ge_ds,
        f"`{proj}.{ge_ds}.ge_logs`",
        f"`{proj}.{nlm_ds}.nlm_logs`",
        f"`{proj}.{ge_ds}.v_exec_genai_token_usage`",
    )
  demo_ds = validate_identifier(DEMO_DATASET, "demo dataset")
  return (
      proj,
      demo_ds,
      f"`{proj}.{demo_ds}.ge_logs`",
      f"`{proj}.{demo_ds}.nlm_logs`",
      f"`{proj}.{demo_ds}.v_exec_genai_token_usage`",
  )


def has_department_directory(proj: str, dataset: str) -> bool:
  key = f"{proj}.{dataset}"
  now = time.monotonic()
  with _meta_lock:
    hit = _dept_exists_cache.get(key)
    if hit and (now - hit[0]) < META_TTL_SEC:
      return hit[1]
  client, _ = get_bq_client()
  exists = False
  try:
    client.get_table(f"{proj}.{dataset}.department_directory")
    exists = True
  except Exception:
    exists = False
  with _meta_lock:
    _dept_exists_cache[key] = (now, exists)
  return exists


def mask_email(principal: str | None, unmask: bool = False) -> str:
  if not principal or principal == "<elided>":
    return "<elided>"
  if unmask:
    return principal
  tag = ""
  addr = principal
  if addr.startswith("serviceAccount:"):
    tag = "sa:"
    addr = addr[len("serviceAccount:"):]
  if "@" in addr:
    local, domain = addr.split("@", 1)
    prefix = local[:2] if len(local) >= 2 else local[:1]
    return f"{tag}{prefix}***@{domain}"
  return f"{tag}{addr[:2]}***"


def run_bq(sql: str, params: list[bigquery.ScalarQueryParameter] | None = None) -> list[dict[str, Any]]:
  client, _ = get_bq_client()
  job_config = bigquery.QueryJobConfig(
      query_parameters=params or [],
      labels={"datacloud": "ai-agent"},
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


def window_anchor(mode: str, ge_tbl: str, nlm_tbl: str) -> tuple[str, list[bigquery.ScalarQueryParameter], str]:
  """Return (sql_anchor_expr, extra_params, data_as_of_utc).

  Demo mode anchors to MAX(timestamp) so static sample data does not decay over time.
  Live mode anchors to CURRENT_TIMESTAMP().
  """
  now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
  if mode != "demo":
    return "CURRENT_TIMESTAMP()", [], now_iso

  key = f"{ge_tbl}|{nlm_tbl}"
  now_m = time.monotonic()
  with _meta_lock:
    hit = _anchor_cache.get(key)
    if hit and (now_m - hit[0]) < META_TTL_SEC:
      iso = hit[1]
      return "TIMESTAMP(@anchor_ts)", [bigquery.ScalarQueryParameter("anchor_ts", "STRING", iso)], iso

  iso = now_iso
  try:
    r = run_bq(f"""
    SELECT GREATEST(
      COALESCE((SELECT MAX(timestamp) FROM {ge_tbl}), TIMESTAMP('1970-01-01')),
      COALESCE((SELECT MAX(timestamp) FROM {nlm_tbl}), TIMESTAMP('1970-01-01'))
    ) AS max_ts
    """)
    val = r[0].get("max_ts") if r else None
    if val and not str(val).startswith("1970-01-01"):
      iso = str(val)
  except Exception:
    iso = now_iso
  with _meta_lock:
    _anchor_cache[key] = (now_m, iso)
  return "TIMESTAMP(@anchor_ts)", [bigquery.ScalarQueryParameter("anchor_ts", "STRING", iso)], iso


def cached_query(cache_key: str, refresh: bool, fn) -> dict[str, Any]:
  now = time.monotonic()
  if refresh:
    with _meta_lock:
      _dept_exists_cache.clear()
      _anchor_cache.clear()
  else:
    with _cache_lock:
      hit = _response_cache.get(cache_key)
      if hit and (now - hit[0]) < CACHE_TTL_SEC:
        return hit[1]
  data = fn()
  with _cache_lock:
    # Start the TTL at completion, so a slow query cannot expire its own result.
    _response_cache[cache_key] = (time.monotonic(), data)
    if len(_response_cache) > 128:
      oldest = sorted(_response_cache.items(), key=lambda kv: kv[1][0])[:32]
      for k, _ in oldest:
        _response_cache.pop(k, None)
  return data


def handle_health(mode: str) -> dict[str, Any]:
  t0 = time.monotonic()
  proj, _, ge_tbl, nlm_tbl, tok_tbl = dataset_refs(mode)
  client, _ = get_bq_client()

  def safe_count(sql: str) -> int:
    try:
      r = run_bq(sql)
      return int(r[0]["c"]) if r and r[0].get("c") is not None else 0
    except Exception as exc:
      LOGGER.warning("count failed (%s): %s", sql[:80], exc)
      return 0

  ge_ds = validate_identifier(LIVE_GE_DATASET, "live ge dataset")
  nlm_ds = validate_identifier(LIVE_NLM_DATASET, "live nlm dataset")

  with ThreadPoolExecutor(max_workers=6) as pool:
    f_ge = pool.submit(safe_count, f"SELECT COUNT(*) AS c FROM {ge_tbl}")
    f_nlm = pool.submit(safe_count, f"SELECT COUNT(*) AS c FROM {nlm_tbl}")
    f_tok = pool.submit(safe_count, f"SELECT COUNT(*) AS c FROM {tok_tbl}")
    f_live_ge = pool.submit(
        lambda: run_bq(
            f"SELECT COUNT(*) AS total, COUNTIF(COALESCE(is_error, FALSE)) AS errs FROM `{proj}.{ge_ds}.ge_logs`"
        )
    )
    f_live_nlm = pool.submit(
        lambda: run_bq(
            f"SELECT COUNT(*) AS total, COUNTIF(COALESCE(is_error, FALSE)) AS errs FROM `{proj}.{nlm_ds}.nlm_logs`"
        )
    )
    f_live_tok = pool.submit(safe_count, f"SELECT COUNT(*) AS c FROM `{proj}.{ge_ds}.v_exec_genai_token_usage`")
    ge_count = f_ge.result()
    nlm_count = f_nlm.result()
    tok_count = f_tok.result()
    live_tok_count = f_live_tok.result()
    live_ge_count = 0
    live_nlm_count = 0
    live_err_count = 0
    try:
      rg = f_live_ge.result()
      if rg:
        live_ge_count = int(rg[0].get("total") or 0)
        live_err_count += int(rg[0].get("errs") or 0)
    except Exception:
      pass
    try:
      rn = f_live_nlm.result()
      if rn:
        live_nlm_count = int(rn[0].get("total") or 0)
        live_err_count += int(rn[0].get("errs") or 0)
    except Exception:
      pass

  datasets_found = 0
  try:
    for ds in client.list_datasets(project=proj):
      if ds.dataset_id.startswith(("ge_raw_logs_", "nlm_raw_logs_", "ge_transformed", "nlm_transformed", "ge_gcs_batch_logs")):
        datasets_found += 1
  except Exception:
    pass

  _, _, as_of = window_anchor(mode, ge_tbl, nlm_tbl)
  return {
      "status": "healthy",
      "project_id": display_project_id(proj),
      "active_mode": mode,
      "default_mode": DEFAULT_MODE,
      "ge_records": ge_count,
      "nlm_records": nlm_count,
      "otel_token_records": tok_count,
      "live_ge_records": live_ge_count,
      "live_nlm_records": live_nlm_count,
      "live_error_records": live_err_count,
      "live_otel_token_records": live_tok_count,
      "provisioned_analytics_datasets": datasets_found,
      "data_as_of_utc": as_of,
      "query_latency_ms": round((time.monotonic() - t0) * 1000, 1),
      "checked_at_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
  }


def handle_overview(mode: str, days: int) -> dict[str, Any]:
  proj, ge_ds, ge_tbl, nlm_tbl, tok_tbl = dataset_refs(mode)
  anchor_sql, anchor_params, as_of = window_anchor(mode, ge_tbl, nlm_tbl)
  # All parallel queries in this report need the same cutoff, even during ingestion.
  if mode == 'live':
    anchor_sql = 'TIMESTAMP(@anchor_ts)'
    anchor_params = [bigquery.ScalarQueryParameter('anchor_ts', 'STRING', as_of)]
  params = [bigquery.ScalarQueryParameter("days", "INT64", days), *anchor_params]

  # Refer to each logical view once. Reusing the same CTE in dozens of scalar
  # subqueries can expand its full set of unions and window functions each time.
  kpi_sql = f"""
  WITH activity AS (
    SELECT TRUE AS ge, timestamp, methodName, userIamPrincipal, is_error, is_service_agent,
           session_id, answer_state, grounding_reference_count, feedback_type,
           COALESCE(coscientist_input_tokens, 0) + COALESCE(coscientist_output_tokens, 0) AS tokens
    FROM {ge_tbl}
    WHERE timestamp BETWEEN TIMESTAMP_SUB({anchor_sql}, INTERVAL @days * 2 DAY) AND {anchor_sql}
    UNION ALL
    SELECT FALSE, timestamp, methodName, userIamPrincipal, is_error, is_service_agent,
           NULL, NULL, NULL, NULL, 0
    FROM {nlm_tbl}
    WHERE timestamp BETWEEN TIMESTAMP_SUB({anchor_sql}, INTERVAL @days * 2 DAY) AND {anchor_sql}
  ),
  classified AS (
    SELECT *, timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY) AS in_period,
           ({OK_HUMAN_SQL}) AS counted,
           IF({VALID_USER_SQL}, userIamPrincipal, NULL) AS account_id,
           (ENDS_WITH(LOWER(userIamPrincipal), 'gserviceaccount.com')
             OR STARTS_WITH(LOWER(userIamPrincipal), 'serviceaccount:')) AS service_account,
           ge AND methodName IN ('StreamAssist','Assist','AnswerQuery','GenerateGroundedContent') AS answer_call,
           grounding_reference_count > 0 AS has_sources
    FROM activity
  ),
  scoped AS (
    SELECT *, in_period AND counted AS cur, NOT in_period AND counted AS prev,
           in_period AND counted AND answer_state = 'SUCCEEDED' AS completed,
           in_period AND counted AND ge AND (answer_call OR methodName = 'Search') AS query_call
    FROM classified
  ),
  usage_totals AS (
    SELECT
      COUNT(DISTINCT IF(cur AND ge, account_id, NULL)) AS active_ge_users,
      COUNT(DISTINCT IF(prev AND ge, account_id, NULL)) AS prev_ge_users,
      COUNT(DISTINCT IF(cur AND NOT ge, account_id, NULL)) AS active_nlm_users,
      COUNT(DISTINCT IF(cur, account_id, NULL)) AS active_total_users,
      COUNT(DISTINCT IF(cur AND service_account, account_id, NULL)) AS service_accounts,
      COUNTIF(cur AND NOT ge AND methodName IN ('InteractSources', 'GenerateFreeFormStreamed')) AS notebook_questions,
      COUNTIF(prev AND answer_state = 'SUCCEEDED') AS prev_answers,
      COUNT(DISTINCT IF(prev AND ge, DATE(timestamp), NULL)) AS prev_ge_dates,
      COUNTIF(completed AND has_sources) AS answers_with_sources,
      COUNTIF(completed AND methodName = 'AnswerQuery') AS search_answers,
      COUNTIF(completed AND methodName = 'AnswerQuery' AND has_sources) AS search_with_sources,
      COUNTIF(completed AND methodName IN ('Assist','StreamAssist')) AS chat_answers,
      COUNTIF(completed AND methodName IN ('Assist','StreamAssist') AND has_sources) AS chat_with_sources,
      COUNTIF(completed AND service_account) AS service_answers,
      COUNTIF(cur AND answer_state = 'SKIPPED') AS skipped_answers,
      COUNTIF(in_period AND answer_call AND is_error AND NOT COALESCE(is_service_agent, FALSE)) AS answer_errors,
      COUNT(DISTINCT IF(prev, account_id, NULL)) AS prev_total_users,
      COUNTIF(cur AND ge) AS ge_interactions,
      COUNTIF(prev AND ge) AS prev_ge_interactions,
      COUNTIF(cur AND NOT ge) AS nlm_interactions,
      COUNTIF(prev AND NOT ge) AS prev_nlm_interactions,
      COUNTIF(prev) AS prev_total_interactions,
      COUNTIF(in_period AND is_error) AS failed_calls,
      COUNTIF(in_period AND is_service_agent) AS service_agent_events,
      COUNTIF(cur AND account_id IS NULL) AS elided_interactions,
      COUNT(DISTINCT IF(cur, session_id, NULL)) AS total_sessions,
      COUNTIF(completed) AS succeeded_answers,
      COUNTIF(cur AND answer_state IN ('SUCCEEDED','SKIPPED','FAILED')) AS total_answers,
      COUNTIF(cur AND feedback_type IN {POS_FB_SQL}) AS thumbs_up,
      COUNTIF(cur AND feedback_type IN {NEG_FB_SQL}) AS thumbs_down,
      COUNTIF(query_call AND has_sources) AS grounded_calls,
      COUNTIF(query_call) AS query_calls,
      COALESCE(SUM(IF(cur, tokens, 0)), 0) AS coscientist_tokens
    FROM scoped
  ),
  token_totals AS (
    SELECT
      COALESCE(SUM(input_tokens), 0) AS otel_input_tokens,
      COALESCE(SUM(output_tokens), 0) AS otel_output_tokens,
      COALESCE(SUM(reasoning_output_tokens), 0) AS otel_reasoning_tokens,
      COALESCE(SUM(cache_read_input_tokens), 0) AS otel_cache_tokens
    FROM {tok_tbl}
    WHERE timestamp BETWEEN TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY) AND {anchor_sql}
  )
  SELECT usage_totals.*, token_totals.* FROM usage_totals CROSS JOIN token_totals
  """

  daily_sql = f"""
  WITH g AS (
    SELECT
      DATE(timestamp) AS activity_date,
      COUNT(DISTINCT IF({VALID_USER_SQL}, userIamPrincipal, NULL)) AS ge_dau,
      COUNT(*) AS ge_interactions,
      COUNTIF(answer_state = 'SUCCEEDED') AS successful_answers,
      COUNTIF(methodName = 'Search') AS searches
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND {OK_HUMAN_SQL}
    GROUP BY activity_date
  ),
  n AS (
    SELECT
      DATE(timestamp) AS activity_date,
      COUNT(DISTINCT IF({VALID_USER_SQL}, userIamPrincipal, NULL)) AS nlm_dau,
      COUNT(*) AS nlm_interactions
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND {OK_HUMAN_SQL}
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

  # Aggregate at the observed cadence: short pilots need hours, longer periods days.
  # Only completed answers have a meaningful source-coverage denominator.
  answer_sql = f"""
  WITH completed AS (
    SELECT timestamp, grounding_reference_count,
           TIMESTAMP_DIFF(MAX(timestamp) OVER (), MIN(timestamp) OVER (), SECOND) AS span_seconds
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql} AND {OK_HUMAN_SQL} AND answer_state = 'SUCCEEDED'
  )
  SELECT IF(span_seconds < 172800, 'hour', 'day') AS grain,
         IF(span_seconds < 172800, TIMESTAMP_TRUNC(timestamp, HOUR), TIMESTAMP_TRUNC(timestamp, DAY)) AS period_start,
         COUNT(*) AS completed_answers,
         COUNTIF(grounding_reference_count > 0) AS with_sources
  FROM completed GROUP BY 1, 2 ORDER BY 2
  """

  use_dept_dir = has_department_directory(proj, ge_ds)
  if use_dept_dir:
    dept_tbl = f"`{proj}.{ge_ds}.department_directory`"
    dept_sql = f"""
    WITH dept_seats AS (
      SELECT department, MAX(allocated_dept_seats) AS allocated_dept_seats
      FROM {dept_tbl}
      GROUP BY department
    ),
    activity AS (
      SELECT userIamPrincipal, timestamp, answer_state, feedback_type
      FROM {ge_tbl}
      WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
        AND timestamp <= {anchor_sql}
        AND {OK_HUMAN_SQL}
        AND {VALID_USER_SQL}
      UNION ALL
      SELECT userIamPrincipal, timestamp, CAST(NULL AS STRING) AS answer_state, CAST(NULL AS STRING) AS feedback_type
      FROM {nlm_tbl}
      WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
        AND timestamp <= {anchor_sql}
        AND {OK_HUMAN_SQL}
        AND {VALID_USER_SQL}
    ),
    dept_active AS (
      SELECT
        d.department,
        COUNT(DISTINCT a.userIamPrincipal) AS active_users,
        COUNT(a.timestamp) AS interactions,
        COUNTIF(a.answer_state = 'SUCCEEDED') AS successful_answers,
        COUNTIF(a.feedback_type IN {POS_FB_SQL}) AS likes,
        COUNTIF(a.feedback_type IN {NEG_FB_SQL}) AS dislikes
      FROM {dept_tbl} d
      LEFT JOIN activity a
        ON d.userIamPrincipal = a.userIamPrincipal
      GROUP BY d.department
    ),
    unassigned AS (
      SELECT
        'Unassigned' AS department,
        0 AS seats_purchased,
        COUNT(DISTINCT a.userIamPrincipal) AS active_seats_est,
        COUNT(a.timestamp) AS interactions,
        COUNTIF(a.answer_state = 'SUCCEEDED') AS successful_answers,
        COUNTIF(a.feedback_type IN {POS_FB_SQL}) AS likes,
        COUNTIF(a.feedback_type IN {NEG_FB_SQL}) AS dislikes
      FROM activity a
      LEFT JOIN (SELECT DISTINCT userIamPrincipal FROM {dept_tbl}) d
        ON a.userIamPrincipal = d.userIamPrincipal
      WHERE d.userIamPrincipal IS NULL
    )
    SELECT
      s.department,
      s.allocated_dept_seats AS seats_purchased,
      a.active_users AS active_seats_est,
      a.interactions,
      a.successful_answers,
      a.likes,
      a.dislikes
    FROM dept_seats s
    JOIN dept_active a USING (department)
    UNION ALL
    SELECT * FROM unassigned WHERE active_seats_est > 0
    ORDER BY interactions DESC, seats_purchased DESC
    """
  else:
    dept_sql = f"""
    SELECT
      COALESCE(NULLIF(engine_id, ''), 'default-engine') AS department,
      COUNT(DISTINCT IF({VALID_USER_SQL}, userIamPrincipal, NULL)) AS seats_purchased,
      COUNT(DISTINCT IF({VALID_USER_SQL}, userIamPrincipal, NULL)) AS active_seats_est,
      COUNT(*) AS interactions,
      COUNTIF(answer_state = 'SUCCEEDED') AS successful_answers,
      COUNTIF(feedback_type IN {POS_FB_SQL}) AS likes,
      COUNTIF(feedback_type IN {NEG_FB_SQL}) AS dislikes
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND {OK_HUMAN_SQL}
    GROUP BY 1
    ORDER BY interactions DESC
    """

  cohort_sql = f"""
  WITH per_user AS (
    SELECT userIamPrincipal, COUNT(*) AS cnt
    FROM (
      SELECT userIamPrincipal
      FROM {ge_tbl}
      WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
        AND timestamp <= {anchor_sql}
        AND {OK_HUMAN_SQL}
        AND {VALID_USER_SQL}
      UNION ALL
      SELECT userIamPrincipal
      FROM {nlm_tbl}
      WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
        AND timestamp <= {anchor_sql}
        AND {OK_HUMAN_SQL}
        AND {VALID_USER_SQL}
    )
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

  with ThreadPoolExecutor(max_workers=5) as pool:
    f_answers = pool.submit(run_bq, answer_sql, params)
    f_kpi = pool.submit(run_bq, kpi_sql, params)
    f_daily = pool.submit(run_bq, daily_sql, params)
    f_dept = pool.submit(run_bq, dept_sql, params)
    f_coh = pool.submit(run_bq, cohort_sql, params)
    kpi_row = (f_kpi.result() or [{}])[0]
    daily = f_daily.result()
    departments = f_dept.result()
    cohorts = f_coh.result()

  total_licensed_seats = (
      sum(int(d.get("seats_purchased") or 0) for d in departments)
      if use_dept_dir
      else 0
  )

  return {
      "mode": mode,
      "days": days,
      "data_as_of_utc": as_of,
      "answer_trend": f_answers.result(),
      "has_department_directory": use_dept_dir,
      "total_licensed_seats": total_licensed_seats,
      "kpis": kpi_row,
      "daily_trend": daily,
      "departments": departments,
      "cohorts": cohorts,
  }


def handle_adoption(mode: str, days: int) -> dict[str, Any]:
  """Adoption report, following the metric definitions of the product's own Analytics page."""
  proj, ge_ds, ge_tbl, nlm_tbl, _ = dataset_refs(mode)
  _, _, as_of = window_anchor(mode, ge_tbl, nlm_tbl)
  # Both queries need one cutoff, even while events are still arriving.
  anchor_sql = 'TIMESTAMP(@anchor_ts)'
  params = [
      bigquery.ScalarQueryParameter('days', 'INT64', days),
      bigquery.ScalarQueryParameter('anchor_ts', 'STRING', as_of),
  ]
  use_dept_dir = has_department_directory(proj, ge_ds)
  dept_tbl = f'`{proj}.{ge_ds}.department_directory`'

  # Each query refers to each source once: a repeated reference re-runs the logical view.
  trend_sql = f"""
  WITH activity AS (
    SELECT timestamp, userIamPrincipal, is_error, is_service_agent
    FROM {ge_tbl}
    WHERE timestamp BETWEEN TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY) AND {anchor_sql}
    UNION ALL
    SELECT timestamp, userIamPrincipal, is_error, is_service_agent
    FROM {nlm_tbl}
    WHERE timestamp BETWEEN TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY) AND {anchor_sql}
  ),
  account_days AS (
    SELECT DISTINCT userIamPrincipal, DATE(timestamp) AS day
    FROM activity
    WHERE {OK_HUMAN_SQL} AND {VALID_USER_SQL}
  ),
  dated AS (
    SELECT userIamPrincipal, day,
           DATE_TRUNC(day, WEEK(MONDAY)) AS week,
           DATE_TRUNC(day, MONTH) AS month,
           MIN(day) OVER (PARTITION BY userIamPrincipal) AS first_day
    FROM account_days
  )
  SELECT
    CASE WHEN GROUPING(day) = 0 THEN 'day' WHEN GROUPING(week) = 0 THEN 'week' ELSE 'month' END AS grain,
    COALESCE(day, week, month) AS period_start,
    COUNT(DISTINCT userIamPrincipal) AS active_users,
    COUNT(DISTINCT IF(day = first_day, userIamPrincipal, NULL)) AS new_day,
    COUNT(DISTINCT IF(week = DATE_TRUNC(first_day, WEEK(MONDAY)), userIamPrincipal, NULL)) AS new_week,
    COUNT(DISTINCT IF(month = DATE_TRUNC(first_day, MONTH), userIamPrincipal, NULL)) AS new_month
  FROM dated
  GROUP BY GROUPING SETS (day, week, month)
  ORDER BY grain, period_start
  """

  # Retention compares two 28-day periods, so this query reads at least 56 days.
  if use_dept_dir:
    dept_join = f"""
    LEFT JOIN (
      SELECT userIamPrincipal, ANY_VALUE(department) AS department
      FROM {dept_tbl}
      GROUP BY userIamPrincipal
    ) d ON d.userIamPrincipal = a.userIamPrincipal"""
    dept_col = 'd.department'
    assigned_col = 'd.userIamPrincipal IS NOT NULL'
  else:
    dept_join = ''
    dept_col = 'CAST(NULL AS STRING)'
    assigned_col = 'FALSE'
  accounts_sql = f"""
  WITH activity AS (
    SELECT TRUE AS ge, timestamp, methodName, userIamPrincipal, is_error, is_service_agent
    FROM {ge_tbl}
    WHERE timestamp BETWEEN TIMESTAMP_SUB({anchor_sql}, INTERVAL GREATEST(@days, 56) DAY) AND {anchor_sql}
    UNION ALL
    SELECT FALSE, timestamp, methodName, userIamPrincipal, is_error, is_service_agent
    FROM {nlm_tbl}
    WHERE timestamp BETWEEN TIMESTAMP_SUB({anchor_sql}, INTERVAL GREATEST(@days, 56) DAY) AND {anchor_sql}
  ),
  scoped AS (
    SELECT *, timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY) AS in_period
    FROM activity
    WHERE {OK_HUMAN_SQL} AND {VALID_USER_SQL}
  ),
  accounts AS (
    SELECT
      userIamPrincipal,
      (ENDS_WITH(LOWER(userIamPrincipal), 'gserviceaccount.com')
        OR STARTS_WITH(LOWER(userIamPrincipal), 'serviceaccount:')) AS service_account,
      LOGICAL_OR(in_period) AS active,
      LOGICAL_OR(in_period AND ge AND methodName IN ('Assist', 'StreamAssist')) AS assistant,
      LOGICAL_OR(in_period AND ge AND methodName = 'AnswerQuery') AS answer,
      LOGICAL_OR(in_period AND ge AND methodName = 'Search') AS search,
      LOGICAL_OR(in_period AND NOT ge) AS notebooklm,
      LOGICAL_OR(in_period AND ge
        AND COALESCE(methodName, '') NOT IN ('Assist', 'StreamAssist', 'AnswerQuery', 'Search')) AS other,
      COUNT(DISTINCT IF(in_period, DATE(timestamp), NULL)) AS active_days,
      COUNTIF(in_period) AS events,
      LOGICAL_OR(timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL 7 DAY)) AS cur7,
      LOGICAL_OR(timestamp < TIMESTAMP_SUB({anchor_sql}, INTERVAL 7 DAY)
        AND timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL 14 DAY)) AS prev7,
      LOGICAL_OR(timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL 28 DAY)) AS cur28,
      LOGICAL_OR(timestamp < TIMESTAMP_SUB({anchor_sql}, INTERVAL 28 DAY)
        AND timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL 56 DAY)) AS prev28
    FROM scoped
    GROUP BY userIamPrincipal
  )
  SELECT
    GROUPING(department) = 1 AS is_total,
    department,
    COUNTIF(active) AS total_users,
    COUNTIF(active AND assigned) AS assigned_active_users,
    COUNTIF(active AND service_account) AS service_accounts,
    COUNTIF(assistant) AS assistant_users,
    COUNTIF(answer) AS answer_users,
    COUNTIF(search) AS search_users,
    COUNTIF(notebooklm) AS notebooklm_users,
    COUNTIF(other) AS other_users,
    COUNTIF(active_days >= 2) AS returning_users,
    COUNTIF(active_days = 1) AS days_1_users,
    COUNTIF(active_days BETWEEN 2 AND 5) AS days_2_5_users,
    COUNTIF(active_days BETWEEN 6 AND 14) AS days_6_14_users,
    COUNTIF(active_days >= 15) AS days_15_users,
    ROUND(AVG(IF(active, active_days, NULL)), 2) AS avg_active_days,
    COUNTIF(active AND capabilities >= 3) AS broad_users,
    SUM(IF(active, events, 0)) AS total_events,
    COUNTIF(active AND position <= top_size) AS top_users,
    SUM(IF(active AND position <= top_size, events, 0)) AS top_events,
    COUNTIF(active AND position > top_size AND position <= half_size) AS middle_users,
    SUM(IF(active AND position > top_size AND position <= half_size, events, 0)) AS middle_events,
    COUNTIF(cur7) AS cur7_users,
    COUNTIF(prev7) AS prev7_users,
    COUNTIF(cur7 AND prev7) AS returned7_users,
    COUNTIF(cur28) AS cur28_users,
    COUNTIF(prev28) AS prev28_users,
    COUNTIF(cur28 AND prev28) AS returned28_users
  FROM (
    -- Rank active accounts by requests: the most active fifth, then the rest of the top half.
    SELECT *,
           GREATEST(1, CAST(ROUND(0.2 * cohort_size) AS INT64)) AS top_size,
           GREATEST(1, CAST(ROUND(0.2 * cohort_size) AS INT64), CAST(ROUND(0.5 * cohort_size) AS INT64)) AS half_size
    FROM (
      SELECT a.*, {dept_col} AS department, {assigned_col} AS assigned,
             CAST(assistant AS INT64) + CAST(answer AS INT64) + CAST(search AS INT64)
               + CAST(notebooklm AS INT64) AS capabilities,
             ROW_NUMBER() OVER (PARTITION BY active ORDER BY events DESC, a.userIamPrincipal) AS position,
             COUNT(*) OVER (PARTITION BY active) AS cohort_size
      FROM accounts a{dept_join}
    )
  )
  GROUP BY GROUPING SETS ((), (department))
  """

  seats_sql = f"""
  SELECT department,
         MAX(allocated_dept_seats) AS seats,
         COUNT(DISTINCT userIamPrincipal) AS assigned
  FROM {dept_tbl}
  GROUP BY department
  """

  with ThreadPoolExecutor(max_workers=3) as pool:
    f_trend = pool.submit(run_bq, trend_sql, params)
    f_accounts = pool.submit(run_bq, accounts_sql, params)
    f_seats = pool.submit(run_bq, seats_sql, []) if use_dept_dir else None
    trend_rows = f_trend.result()
    account_rows = f_accounts.result()
    seat_rows = f_seats.result() if f_seats else []

  def num(row: dict[str, Any], key: str) -> int:
    return int(row.get(key) or 0)

  total = next((r for r in account_rows if r.get('is_total')), {})
  by_dept = {r.get('department'): r for r in account_rows if not r.get('is_total')}

  # A week or month that the reporting window only partly covers is not a full count.
  cutoff = datetime.datetime.fromisoformat(as_of.replace('Z', '+00:00'))
  if cutoff.tzinfo is None:
    cutoff = cutoff.replace(tzinfo=datetime.timezone.utc)
  cutoff = cutoff.astimezone(datetime.timezone.utc)
  first_day = (cutoff - datetime.timedelta(days=days)).date()
  last_day = cutoff.date()
  trend: dict[str, list[dict[str, Any]]] = {'day': [], 'week': [], 'month': []}
  for row in trend_rows:
    grain = row.get('grain')
    if grain not in trend or not row.get('period_start'):
      continue
    start = datetime.date.fromisoformat(str(row['period_start'])[:10])
    if grain == 'week':
      end = start + datetime.timedelta(days=6)
    elif grain == 'month':
      end = (start.replace(day=28) + datetime.timedelta(days=4)).replace(day=1) - datetime.timedelta(days=1)
    else:
      end = start
    trend[grain].append({
        'period_start': start.isoformat(),
        'period_end': end.isoformat(),
        'active_users': num(row, 'active_users'),
        # New means first active in the reporting window, not first ever.
        'new_users': num(row, f'new_{grain}'),
        'partial': grain != 'day' and (start < first_day or end > last_day),
    })

  retention = []
  for window in (7, 28):
    current = num(total, f'cur{window}_users')
    previous = num(total, f'prev{window}_users')
    returned = num(total, f'returned{window}_users')
    retention.append({
        'window_days': window,
        'current_users': current,
        'previous_users': previous,
        'returned_users': returned,
        'churned_users': previous - returned,
    })

  departments = [
      {
          'department': r.get('department') or 'Unassigned',
          'seats': num(r, 'seats'),
          'assigned': num(r, 'assigned'),
          'active': num(by_dept.get(r.get('department'), {}), 'total_users'),
          'returning': num(by_dept.get(r.get('department'), {}), 'returning_users'),
      }
      for r in seat_rows
  ]
  departments.sort(key=lambda d: (-d['seats'], d['department']))
  unassigned = by_dept.get(None, {}) if use_dept_dir else {}

  return {
      'mode': mode,
      'days': days,
      'data_as_of_utc': as_of,
      'has_department_directory': use_dept_dir,
      'seats': {
          'purchased': sum(d['seats'] for d in departments),
          'assigned': sum(d['assigned'] for d in departments),
          'assigned_active': num(total, 'assigned_active_users'),
          'unassigned_active': num(unassigned, 'total_users'),
      },
      'totals': {
          key: num(total, key)
          for key in (
              'total_users', 'service_accounts', 'assistant_users', 'answer_users', 'search_users',
              'notebooklm_users', 'other_users', 'returning_users',
          )
      },
      'frequency': [
          {'tier': tier, 'users': num(total, key)}
          for tier, key in (
              ('1', 'days_1_users'), ('2-5', 'days_2_5_users'),
              ('6-14', 'days_6_14_users'), ('15+', 'days_15_users'),
          )
      ],
      'avg_active_days': float(total.get('avg_active_days') or 0),
      'broad_users': num(total, 'broad_users'),
      'concentration': {
          'total_events': num(total, 'total_events'),
          'groups': [
              {'group': 'top', 'users': num(total, 'top_users'), 'events': num(total, 'top_events')},
              {'group': 'middle', 'users': num(total, 'middle_users'), 'events': num(total, 'middle_events')},
              {
                  'group': 'rest',
                  'users': max(0, num(total, 'total_users') - num(total, 'top_users') - num(total, 'middle_users')),
                  'events': max(0, num(total, 'total_events') - num(total, 'top_events') - num(total, 'middle_events')),
              },
          ],
      },
      'trend': trend,
      'retention': retention,
      'departments': departments,
  }


def handle_agents_models(mode: str, days: int) -> dict[str, Any]:
  _, _, ge_tbl, nlm_tbl, tok_tbl = dataset_refs(mode)
  anchor_sql, anchor_params, as_of = window_anchor(mode, ge_tbl, nlm_tbl)
  params = [bigquery.ScalarQueryParameter("days", "INT64", days), *anchor_params]

  models_sql = f"""
  SELECT
    COALESCE(NULLIF(model_used, ''), 'auto-routed') AS model_used,
    COALESCE(NULLIF(model_selection_mode, ''), 'MODEL_SELECTION_MODE_AUTO') AS selection_mode,
    COUNT(*) AS calls,
    COUNT(DISTINCT IF({VALID_USER_SQL}, userIamPrincipal, NULL)) AS unique_users
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
    AND {OK_HUMAN_SQL}
    AND methodName IN ('StreamAssist', 'Assist', 'AnswerQuery', 'GenerateGroundedContent', 'CoscientistRunCompletion')
  GROUP BY 1, 2
  ORDER BY calls DESC
  """

  agents_sql = f"""
  SELECT
    COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), 'Core Assistant') AS agent_name,
    COALESCE(NULLIF(agent_id, ''), 'core_assistant') AS agent_id,
    COALESCE(NULLIF(agent_kind, ''), IF(is_core_assistant, 'CORE_ASSISTANT', 'WORKFLOW_AGENT')) AS agent_kind,
    COUNT(*) AS invocations,
    COUNT(DISTINCT IF({VALID_USER_SQL}, userIamPrincipal, NULL)) AS unique_users,
    COUNT(DISTINCT session_id) AS sessions,
    COUNTIF(answer_state IN ('SUCCEEDED', 'SKIPPED', 'FAILED')) AS total_answers,
    IF(
      COUNTIF(answer_state IN ('SUCCEEDED', 'SKIPPED', 'FAILED')) > 0,
      ROUND(100.0 * SAFE_DIVIDE(
        COUNTIF(answer_state = 'SUCCEEDED'),
        COUNTIF(answer_state IN ('SUCCEEDED', 'SKIPPED', 'FAILED'))
      ), 1),
      NULL
    ) AS success_rate_pct,
    ROUND(AVG(COALESCE(grounding_reference_count, 0)), 2) AS avg_citations,
    COUNTIF(feedback_type IN {POS_FB_SQL}) AS likes,
    COUNTIF(feedback_type IN {NEG_FB_SQL}) AS dislikes
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
    AND {OK_HUMAN_SQL}
    AND (
      methodName IN ('StreamAssist', 'Assist', 'CoscientistRunCompletion')
      OR (agent_id IS NOT NULL AND methodName = 'WriteUserEvent')
    )
  GROUP BY 1, 2, 3
  ORDER BY invocations DESC
  LIMIT 25
  """

  tokens_daily_sql = f"""
  SELECT
    activity_date AS date,
    SUM(input_tokens) AS input_tokens,
    SUM(output_tokens) AS output_tokens,
    SUM(COALESCE(reasoning_output_tokens, 0)) AS reasoning_tokens,
    SUM(cache_read_input_tokens) AS cache_read_tokens,
    COUNT(*) AS inference_events
  FROM {tok_tbl}
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
  GROUP BY activity_date
  ORDER BY activity_date ASC
  """

  with ThreadPoolExecutor(max_workers=3) as pool:
    fmo = pool.submit(run_bq, models_sql, params)
    fa = pool.submit(run_bq, agents_sql, params)
    ft = pool.submit(run_bq, tokens_daily_sql, params)
    models = fmo.result()
    agents = fa.result()
    try:
      tokens_daily = ft.result()
    except Exception:
      tokens_daily = []

  return {
      "mode": mode,
      "days": days,
      "data_as_of_utc": as_of,
      "models": models,
      "agents": agents,
      "tokens_daily": tokens_daily,
  }


def usage_by_method_sql(ge_tbl: str, nlm_tbl: str, anchor_sql: str) -> str:
  """Calls, failed calls and accounts for each recorded action in both products."""
  return f"""
  WITH combined AS (
    SELECT 'Gemini Enterprise' AS product, COALESCE(methodName, 'Unknown') AS method,
           userIamPrincipal, COALESCE(is_error, FALSE) AS is_error
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND NOT COALESCE(is_service_agent, FALSE)
    UNION ALL
    SELECT 'NotebookLM' AS product, COALESCE(methodName, 'Unknown') AS method,
           userIamPrincipal, COALESCE(is_error, FALSE) AS is_error
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND NOT COALESCE(is_service_agent, FALSE)
  )
  SELECT
    product,
    method,
    COUNTIF(NOT is_error) AS calls,
    COUNTIF(is_error) AS error_calls,
    COUNT(DISTINCT IF(NOT is_error AND {VALID_USER_SQL}, userIamPrincipal, NULL)) AS unique_users
  FROM combined
  GROUP BY product, method
  HAVING calls > 0 OR error_calls > 0
  ORDER BY calls DESC, error_calls DESC
  """


def handle_quality(mode: str, days: int) -> dict[str, Any]:
  _, _, ge_tbl, nlm_tbl, _ = dataset_refs(mode)
  anchor_sql, anchor_params, as_of = window_anchor(mode, ge_tbl, nlm_tbl)
  params = [bigquery.ScalarQueryParameter("days", "INT64", days), *anchor_params]

  # Failed calls are excluded from usage, but failed answer requests are still reported.
  sentiment_daily_sql = f"""
  SELECT
    DATE(timestamp) AS date,
    COUNTIF(counted AND feedback_type IN {POS_FB_SQL}) AS likes,
    COUNTIF(counted AND feedback_type IN {NEG_FB_SQL}) AS dislikes,
    COUNTIF(counted AND answer_state = 'SUCCEEDED') AS succeeded,
    COUNTIF(counted AND answer_state = 'SKIPPED') AS skipped,
    COUNTIF(counted AND answer_state = 'FAILED') AS failed,
    COUNTIF(counted AND answer_state = 'SUCCEEDED' AND grounding_reference_count > 0) AS with_sources,
    COUNTIF(counted AND methodName = 'Search') AS searches,
    COUNTIF(COALESCE(is_error, FALSE) AND NOT COALESCE(is_service_agent, FALSE)
      AND methodName IN ('StreamAssist', 'Assist', 'AnswerQuery', 'GenerateGroundedContent')) AS answer_errors
  FROM (
    SELECT *, ({OK_HUMAN_SQL}) AS counted
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
  )
  GROUP BY date
  ORDER BY date ASC
  """

  dislike_reasons_sql = f"""
  SELECT
    reason,
    COUNT(*) AS count
  FROM {ge_tbl},
  UNNEST(
    IF(
      ARRAY_LENGTH(COALESCE(JSON_VALUE_ARRAY(feedback_reasons), CAST([] AS ARRAY<STRING>))) > 0,
      JSON_VALUE_ARRAY(feedback_reasons),
      [COALESCE(REGEXP_EXTRACT(feedback_comment, r'^\\[([A-Z_]+)\\]'), 'UNSPECIFIED')]
    )
  ) AS reason
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
    AND {OK_HUMAN_SQL}
    AND feedback_type IN {NEG_FB_SQL}
  GROUP BY reason
  ORDER BY count DESC
  """

  skipped_sql = f"""
  SELECT
    reason,
    COUNT(*) AS count
  FROM {ge_tbl},
  UNNEST(
    IF(
      ARRAY_LENGTH(COALESCE(JSON_VALUE_ARRAY(skipped_reasons), CAST([] AS ARRAY<STRING>))) > 0,
      JSON_VALUE_ARRAY(skipped_reasons),
      [COALESCE(REGEXP_EXTRACT(TO_JSON_STRING(skipped_reasons), r'([A-Z][A-Z0-9_]{{3,}})'), 'OTHER')]
    )
  ) AS reason
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
    AND {OK_HUMAN_SQL}
    AND (answer_state = 'SKIPPED' OR ARRAY_LENGTH(COALESCE(JSON_VALUE_ARRAY(skipped_reasons), CAST([] AS ARRAY<STRING>))) > 0)
  GROUP BY reason
  ORDER BY count DESC
  """

  gaps_sql = f"""
  SELECT
    COALESCE(NULLIF(TRIM(userQuery), ''), NULLIF(TRIM(feedback_comment), '')) AS query,
    COUNT(*) AS occurrences,
    COUNT(DISTINCT IF({VALID_USER_SQL}, userIamPrincipal, NULL)) AS unique_users,
    COUNTIF(answer_state = 'SKIPPED') AS skipped_count,
    COUNTIF(feedback_type IN {NEG_FB_SQL}) AS negative_feedback,
    MAX(timestamp) AS last_seen
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
    AND {OK_HUMAN_SQL}
    AND COALESCE(NULLIF(TRIM(userQuery), ''), NULLIF(TRIM(feedback_comment), '')) IS NOT NULL
    AND (answer_state = 'SKIPPED' OR feedback_type IN {NEG_FB_SQL})
  GROUP BY query
  ORDER BY occurrences DESC, last_seen DESC
  LIMIT 15
  """

  with ThreadPoolExecutor(max_workers=5) as pool:
    fs = pool.submit(run_bq, sentiment_daily_sql, params)
    fd = pool.submit(run_bq, dislike_reasons_sql, params)
    fsk = pool.submit(run_bq, skipped_sql, params)
    fg = pool.submit(run_bq, gaps_sql, params)
    fm = pool.submit(run_bq, usage_by_method_sql(ge_tbl, nlm_tbl, anchor_sql), params)
    methods = fm.result()
    sentiment_daily = fs.result()
    dislike_reasons = fd.result()
    skipped_breakdown = fsk.result()
    knowledge_gaps = fg.result()

  return {
      "mode": mode,
      "days": days,
      "data_as_of_utc": as_of,
      "sentiment_daily": sentiment_daily,
      "methods": methods,
      "dislike_reasons": dislike_reasons,
      "skipped_breakdown": skipped_breakdown,
      "knowledge_gaps": knowledge_gaps,
  }


def handle_notebooklm(mode: str, days: int) -> dict[str, Any]:
  _, _, ge_tbl, nlm_tbl, _ = dataset_refs(mode)
  anchor_sql, anchor_params, as_of = window_anchor(mode, ge_tbl, nlm_tbl)
  params = [bigquery.ScalarQueryParameter("days", "INT64", days), *anchor_params]

  summary_sql = f"""
  SELECT
    COUNTIF({OK_HUMAN_SQL}) AS total_events,
    COUNTIF(COALESCE(is_error, FALSE)) AS failed_calls,
    COUNT(DISTINCT IF({OK_HUMAN_SQL} AND {VALID_USER_SQL}, userIamPrincipal, NULL)) AS active_users,
    COUNTIF({OK_HUMAN_SQL} AND methodName = 'CreateNotebook') AS notebooks_created,
    COUNTIF({OK_HUMAN_SQL} AND methodName = 'ShareNotebook') AS notebooks_shared,
    COUNTIF({OK_HUMAN_SQL} AND methodName IN ('UploadSourceFile', 'BatchCreateSources')) AS sources_uploaded,
    COUNTIF({OK_HUMAN_SQL} AND methodName IN ('GenerateFreeFormStreamed', 'InteractSources')) AS synthesis_queries,
    ROUND(AVG(IF({OK_HUMAN_SQL} AND citation_count > 0, citation_count, NULL)), 2) AS avg_citations,
    COUNTIF({OK_HUMAN_SQL} AND empty_answer_reason IS NOT NULL) AS empty_answers
  FROM {nlm_tbl}
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
  """

  daily_sql = f"""
  SELECT
    DATE(timestamp) AS date,
    COUNT(DISTINCT IF({VALID_USER_SQL}, userIamPrincipal, NULL)) AS dau,
    COUNT(*) AS total_events,
    COUNTIF(methodName IN ('GenerateFreeFormStreamed', 'InteractSources')) AS queries,
    COUNTIF(methodName IN ('CreateNotebook', 'ShareNotebook')) AS collab_actions,
    COUNTIF(methodName IN ('UploadSourceFile', 'BatchCreateSources')) AS source_uploads
  FROM {nlm_tbl}
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
    AND {OK_HUMAN_SQL}
  GROUP BY date
  ORDER BY date ASC
  """

  notebooks_sql = f"""
  SELECT
    COALESCE(
      ANY_VALUE(IF(methodName IN ('GetNotebook', 'CreateNotebook'), NULLIF(artifact_title, ''), NULL)),
      MAX(NULLIF(artifact_title, '')),
      ANY_VALUE(NULLIF(notebook_id, '')),
      'Untitled Notebook'
    ) AS notebook_title,
    COALESCE(NULLIF(notebook_id, ''), 'unknown') AS notebook_id,
    COUNT(*) AS total_events,
    COUNT(DISTINCT IF({VALID_USER_SQL}, userIamPrincipal, NULL)) AS unique_users,
    COUNTIF(methodName = 'ShareNotebook') AS share_events,
    ROUND(AVG(IF(citation_count > 0, citation_count, NULL)), 1) AS avg_citations
  FROM {nlm_tbl}
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
    AND {OK_HUMAN_SQL}
  GROUP BY 2
  ORDER BY total_events DESC
  LIMIT 15
  """

  methods_sql = f"""
  SELECT COALESCE(methodName, 'Unknown') AS method, COUNT(*) AS count
  FROM {nlm_tbl}
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
    AND {OK_HUMAN_SQL}
  GROUP BY method
  ORDER BY count DESC
  """

  with ThreadPoolExecutor(max_workers=4) as pool:
    fs = pool.submit(run_bq, summary_sql, params)
    fd = pool.submit(run_bq, daily_sql, params)
    fn = pool.submit(run_bq, notebooks_sql, params)
    fm = pool.submit(run_bq, methods_sql, params)
    summary = (fs.result() or [{}])[0]
    daily = fd.result()
    notebooks = fn.result()
    methods = fm.result()

  return {
      "mode": mode,
      "days": days,
      "data_as_of_utc": as_of,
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
  _, _, ge_tbl, nlm_tbl, _ = dataset_refs(mode)
  anchor_sql, anchor_params, as_of = window_anchor(mode, ge_tbl, nlm_tbl)
  offset = (page - 1) * page_size
  params = [
      bigquery.ScalarQueryParameter("days", "INT64", days),
      bigquery.ScalarQueryParameter("product", "STRING", product),
      bigquery.ScalarQueryParameter("method", "STRING", method),
      bigquery.ScalarQueryParameter("category", "STRING", category),
      bigquery.ScalarQueryParameter("search_q", "STRING", search_q.lower()),
      bigquery.ScalarQueryParameter("limit_n", "INT64", page_size),
      bigquery.ScalarQueryParameter("offset_n", "INT64", offset),
      *anchor_params,
  ]

  base_cte = f"""
  WITH unified AS (
    SELECT
      'ge' AS product,
      timestamp,
      COALESCE(methodName, 'Unknown') AS methodName,
      userIamPrincipal,
      engine_id,
      COALESCE(agent_display_name, agent_id, IF(is_core_assistant, 'Core Assistant', NULL)) AS agent_name,
      agent_spiffe_id,
      model_used,
      userQuery,
      serviceTextReply,
      answer_state,
      TO_JSON_STRING(skipped_reasons) AS skipped_reasons,
      feedback_type,
      feedback_comment,
      TO_JSON_STRING(feedback_reasons) AS feedback_reasons,
      feedback_source,
      model_armor_dispute_label,
      grounding_reference_count,
      serviceAttributionToken,
      session_id,
      status_code,
      status_message,
      severity,
      COALESCE(is_error, FALSE) AS is_error,
      COALESCE(is_service_agent, FALSE) AS is_service_agent,
      COALESCE(ignore_jailbreaking_flag, FALSE) AS ignore_jailbreaking_flag,
      COALESCE(ignore_adversarial_flag, FALSE) AS ignore_adversarial_flag,
      COALESCE(coscientist_input_tokens, 0) + COALESCE(coscientist_output_tokens, 0) AS coscientist_tokens,
      CASE
        WHEN ignore_jailbreaking_flag = TRUE OR ignore_adversarial_flag = TRUE THEN 'SAFETY_OVERRIDE'
        WHEN model_armor_dispute_label IS NOT NULL AND model_armor_dispute_label != '' THEN 'MODEL_ARMOR_DISPUTE'
        WHEN COALESCE(is_error, FALSE) = TRUE THEN 'API_ERROR'
        WHEN methodName IN ('SetIamPolicy', 'CreateEngine', 'UpdateEngine', 'UpdateProject', 'UpdateDataConnector') THEN 'ADMIN_CHANGE'
        WHEN methodName IN ('CreateAgent', 'UpdateAgent', 'DeleteAgent', 'CreateAgentRequest') THEN 'AGENT_LIFECYCLE'
        WHEN methodName IN ('AddContextFile', 'UploadSessionFile') THEN 'FILE_INGESTION'
        WHEN answer_state = 'SKIPPED' OR ARRAY_LENGTH(COALESCE(JSON_VALUE_ARRAY(skipped_reasons), CAST([] AS ARRAY<STRING>))) > 0 THEN 'ANSWER_SKIPPED'
        WHEN methodName = 'WriteUserEvent' THEN 'FEEDBACK'
        ELSE 'INTERACTION'
      END AS governance_category
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
    UNION ALL
    SELECT
      'nlm' AS product,
      timestamp,
      COALESCE(methodName, 'Unknown') AS methodName,
      userIamPrincipal,
      COALESCE(notebook_id, 'notebooklm') AS engine_id,
      'Gemini Notebook for business' AS agent_name,
      CAST(NULL AS STRING) AS agent_spiffe_id,
      'notebooklm' AS model_used,
      userQuery,
      serviceTextReply,
      IF(COALESCE(is_error, FALSE), 'ERROR', IF(empty_answer_reason IS NULL, 'SUCCEEDED', 'EMPTY')) AS answer_state,
      empty_answer_reason AS skipped_reasons,
      CAST(NULL AS STRING) AS feedback_type,
      CAST(NULL AS STRING) AS feedback_comment,
      CAST(NULL AS STRING) AS feedback_reasons,
      CAST(NULL AS STRING) AS feedback_source,
      CAST(NULL AS STRING) AS model_armor_dispute_label,
      COALESCE(citation_count, 0) AS grounding_reference_count,
      serviceAttributionToken,
      notebook_id AS session_id,
      status_code,
      status_message,
      severity,
      COALESCE(is_error, FALSE) AS is_error,
      COALESCE(is_service_agent, FALSE) AS is_service_agent,
      FALSE AS ignore_jailbreaking_flag,
      FALSE AS ignore_adversarial_flag,
      0 AS coscientist_tokens,
      CASE
        WHEN COALESCE(is_error, FALSE) = TRUE THEN 'API_ERROR'
        WHEN methodName IN ('UploadSourceFile', 'BatchCreateSources') THEN 'FILE_INGESTION'
        WHEN methodName IN ('ShareNotebook', 'DeleteNotebook', 'BatchDeleteNotebooks') THEN 'ADMIN_CHANGE'
        ELSE 'INTERACTION'
      END AS governance_category
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
  ),
  filtered AS (
    SELECT * FROM unified
    WHERE (@product = 'all' OR product = @product)
      AND (@method = '' OR methodName = @method)
      AND (@category = 'all' OR governance_category = @category)
      AND (@search_q = ''
           OR CONTAINS_SUBSTR(LOWER(COALESCE(userQuery, '')), @search_q)
           OR CONTAINS_SUBSTR(LOWER(COALESCE(methodName, '')), @search_q)
           OR CONTAINS_SUBSTR(LOWER(COALESCE(agent_name, '')), @search_q)
           OR CONTAINS_SUBSTR(LOWER(COALESCE(status_message, '')), @search_q)
           OR CONTAINS_SUBSTR(LOWER(COALESCE(feedback_comment, '')), @search_q))
  )
  """

  summary_sql = base_cte + """
  SELECT
    COUNT(*) AS total_matching,
    COUNTIF(governance_category = 'SAFETY_OVERRIDE') AS safety_events,
    COUNTIF(governance_category = 'API_ERROR') AS api_errors,
    COUNTIF(governance_category = 'ADMIN_CHANGE') AS admin_changes,
    COUNTIF(governance_category = 'AGENT_LIFECYCLE') AS agent_lifecycle_events,
    COUNTIF(governance_category = 'FILE_INGESTION') AS file_uploads,
    COUNTIF(governance_category = 'ANSWER_SKIPPED') AS skipped_answers
  FROM filtered
  """

  rows_sql = base_cte + """
  SELECT * FROM filtered
  ORDER BY timestamp DESC
  LIMIT @limit_n OFFSET @offset_n
  """

  with ThreadPoolExecutor(max_workers=2) as pool:
    fs = pool.submit(run_bq, summary_sql, params)
    fr = pool.submit(run_bq, rows_sql, params)
    summary = (fs.result() or [{}])[0]
    raw_rows = fr.result()

  for r in raw_rows:
    r["userIamPrincipal"] = mask_email(r.get("userIamPrincipal"), unmask=unmask)
    if r.get("skipped_reasons") in ("null", "[]"):
      r["skipped_reasons"] = None
    if r.get("feedback_reasons") in ("null", "[]"):
      r["feedback_reasons"] = None

  return {
      "mode": mode,
      "days": days,
      "data_as_of_utc": as_of,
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
  proj, ge_ds, ge_tbl, nlm_tbl, tok_tbl = dataset_refs(mode)
  anchor_sql, anchor_params, as_of = window_anchor(mode, ge_tbl, nlm_tbl)
  order_clause = ALLOWED_USER_SORTS.get(sort_by, ALLOWED_USER_SORTS["tokens"])
  offset = (page - 1) * page_size
  params = [
      bigquery.ScalarQueryParameter("days", "INT64", days),
      bigquery.ScalarQueryParameter("dept", "STRING", dept),
      bigquery.ScalarQueryParameter("tier", "STRING", tier),
      bigquery.ScalarQueryParameter("search_q", "STRING", search_q.lower()),
      bigquery.ScalarQueryParameter("limit_n", "INT64", page_size),
      bigquery.ScalarQueryParameter("offset_n", "INT64", offset),
      *anchor_params,
  ]

  use_dept_dir = has_department_directory(proj, ge_ds)
  if use_dept_dir:
    dept_cte = f"""
    dept_map AS (
      SELECT userIamPrincipal AS user_principal, ANY_VALUE(department) AS department
      FROM `{proj}.{ge_ds}.department_directory`
      GROUP BY user_principal
    ),
    """
    dept_expr = "COALESCE(dm.department, 'Unassigned')"
    dept_join = "LEFT JOIN dept_map dm ON COALESCE(g.user_principal, n.user_principal) = dm.user_principal"
  else:
    dept_cte = ""
    dept_expr = "'Unassigned'"
    dept_join = ""

  base_cte = f"""
  WITH {dept_cte}
  ge_u AS (
    SELECT
      userIamPrincipal AS user_principal,
      COUNT(*) AS ge_interactions,
      COUNT(DISTINCT session_id) AS unique_sessions,
      COUNT(DISTINCT NULLIF(model_used, '')) AS unique_models,
      ARRAY_AGG(DISTINCT model_used IGNORE NULLS ORDER BY model_used LIMIT 8) AS models_list,
      COUNT(DISTINCT COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), IF(is_core_assistant, 'Core Assistant', NULL))) AS unique_agents,
      ARRAY_AGG(DISTINCT COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), IF(is_core_assistant, 'Core Assistant', NULL)) IGNORE NULLS LIMIT 8) AS agents_list,
      COUNT(DISTINCT NULLIF(methodName, '')) AS unique_methods,
      COUNT(DISTINCT IF(userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2, LOWER(TRIM(userQuery)), NULL)) AS query_variety,
      COUNTIF(answer_state = 'SUCCEEDED') AS succeeded_answers,
      COUNTIF(answer_state IN ('SUCCEEDED', 'SKIPPED', 'FAILED')) AS total_answers,
      COUNTIF(feedback_type IN {POS_FB_SQL}) AS likes,
      COUNTIF(feedback_type IN {NEG_FB_SQL}) AS dislikes,
      ROUND(AVG(IF(grounding_reference_count > 0, grounding_reference_count, NULL)), 1) AS avg_citations,
      SUM(COALESCE(coscientist_input_tokens, 0) + COALESCE(coscientist_output_tokens, 0)) AS coscientist_tokens,
      MAX(timestamp) AS ge_last_ts
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND {OK_HUMAN_SQL}
      AND {VALID_USER_SQL}
    GROUP BY user_principal
  ),
  nlm_u AS (
    SELECT
      userIamPrincipal AS user_principal,
      COUNT(*) AS nlm_interactions,
      COUNT(DISTINCT NULLIF(notebook_id, '')) AS unique_notebooks,
      COUNT(DISTINCT IF(userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2, LOWER(TRIM(userQuery)), NULL)) AS nlm_query_variety,
      MAX(timestamp) AS nlm_last_ts
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND {OK_HUMAN_SQL}
      AND {VALID_USER_SQL}
    GROUP BY user_principal
  ),
  combined_dates AS (
    SELECT user_principal, COUNT(DISTINCT activity_date) AS active_days
    FROM (
      SELECT userIamPrincipal AS user_principal, DATE(timestamp) AS activity_date
      FROM {ge_tbl}
      WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
        AND timestamp <= {anchor_sql}
        AND {OK_HUMAN_SQL}
        AND {VALID_USER_SQL}
      UNION DISTINCT
      SELECT userIamPrincipal AS user_principal, DATE(timestamp) AS activity_date
      FROM {nlm_tbl}
      WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
        AND timestamp <= {anchor_sql}
        AND {OK_HUMAN_SQL}
        AND {VALID_USER_SQL}
    )
    GROUP BY user_principal
  ),
  tok_u AS (
    SELECT
      COALESCE(NULLIF(user_id, ''), '<elided>') AS user_principal,
      SUM(input_tokens) AS otel_input_tokens,
      SUM(output_tokens) AS otel_output_tokens,
      SUM(COALESCE(reasoning_output_tokens, 0)) AS otel_reasoning_tokens,
      SUM(cache_read_input_tokens) AS otel_cache_tokens
    FROM {tok_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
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
      COALESCE(cd.active_days, 0) AS active_days,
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
      COALESCE(t.otel_reasoning_tokens, 0) AS otel_reasoning_tokens,
      COALESCE(t.otel_cache_tokens, 0) AS otel_cache_tokens,
      COALESCE(g.coscientist_tokens, 0) AS coscientist_tokens,
      COALESCE(t.otel_input_tokens, 0) + COALESCE(t.otel_output_tokens, 0) + COALESCE(t.otel_reasoning_tokens, 0) + COALESCE(g.coscientist_tokens, 0) AS total_tokens,
      IF(
        COALESCE(g.total_answers, 0) > 0,
        ROUND(100.0 * SAFE_DIVIDE(COALESCE(g.succeeded_answers, 0), g.total_answers), 1),
        NULL
      ) AS success_rate_pct,
      COALESCE(g.avg_citations, 0.0) AS avg_citations,
      COALESCE(g.likes, 0) AS likes,
      COALESCE(g.dislikes, 0) AS dislikes,
      GREATEST(COALESCE(g.ge_last_ts, TIMESTAMP('1970-01-01')), COALESCE(n.nlm_last_ts, TIMESTAMP('1970-01-01'))) AS last_active_ts
    FROM ge_u g
    FULL OUTER JOIN nlm_u n ON g.user_principal = n.user_principal
    LEFT JOIN combined_dates cd ON COALESCE(g.user_principal, n.user_principal) = cd.user_principal
    LEFT JOIN tok_u t ON COALESCE(g.user_principal, n.user_principal) = t.user_principal
    {dept_join}
  ),
  tiered AS (
    SELECT
      *,
      CASE
        WHEN active_days >= 15 THEN '15+'
        WHEN active_days >= 6 THEN '6-14'
        WHEN active_days >= 2 THEN '2-5'
        ELSE '1'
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
    COUNTIF(active_days > 1) AS repeat_active_users,
    COUNTIF(unique_agents >= 2 OR unique_models >= 2) AS multi_capability_users,
    COUNTIF(ge_interactions > 0 AND nlm_interactions > 0) AS cross_product_users,
    ROUND(AVG(unique_agents), 2) AS avg_unique_agents,
    ROUND(AVG(unique_models), 2) AS avg_unique_models,
    ROUND(AVG(query_variety), 1) AS avg_query_variety,
    COALESCE(SUM(total_tokens), 0) AS sum_all_tokens,
    IF(
      COALESCE(SUM(total_tokens), 0) > 0,
      ROUND(100.0 * SAFE_DIVIDE(SUM(IF(tok_rank <= GREATEST(1, CAST(CEIL(total_u * 0.10) AS INT64)), total_tokens, 0)), SUM(total_tokens)), 1),
      NULL
    ) AS top10_token_share_pct
  FROM ranked
  """

  top15_sql = base_cte + f"""
  SELECT
    user_principal, user_hash, department, adoption_tier,
    total_interactions, ge_interactions, nlm_interactions,
    total_tokens, unique_models, unique_agents, query_variety, active_days
  FROM filtered
  ORDER BY {order_clause}
  LIMIT 15
  """

  scatter_sql = base_cte + """
  SELECT
    user_principal, user_hash, department, adoption_tier,
    active_days, unique_agents, unique_models, query_variety, ge_interactions, nlm_interactions, total_interactions, total_tokens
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
      "data_as_of_utc": as_of,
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
  _, _, ge_tbl, nlm_tbl, tok_tbl = dataset_refs(mode)
  anchor_sql, anchor_params, as_of = window_anchor(mode, ge_tbl, nlm_tbl)
  params = [
      bigquery.ScalarQueryParameter("days", "INT64", days),
      bigquery.ScalarQueryParameter("user_hash", "STRING", user_hash),
      *anchor_params,
  ]

  profile_sql = f"""
  WITH g AS (
    SELECT
      userIamPrincipal AS user_principal,
      COUNT(*) AS ge_interactions,
      COUNT(DISTINCT session_id) AS unique_sessions,
      COUNT(DISTINCT NULLIF(model_used, '')) AS unique_models,
      COUNT(DISTINCT COALESCE(NULLIF(agent_display_name, ''), NULLIF(agent_id, ''), IF(is_core_assistant, 'Core Assistant', NULL))) AS unique_agents,
      COUNT(DISTINCT IF(userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2, LOWER(TRIM(userQuery)), NULL)) AS query_variety,
      COUNTIF(answer_state = 'SUCCEEDED') AS succeeded_answers,
      COUNTIF(answer_state = 'SKIPPED') AS skipped_answers,
      COUNTIF(feedback_type IN {POS_FB_SQL}) AS likes,
      COUNTIF(feedback_type IN {NEG_FB_SQL}) AS dislikes,
      SUM(COALESCE(coscientist_input_tokens, 0) + COALESCE(coscientist_output_tokens, 0)) AS coscientist_tokens,
      MAX(timestamp) AS last_active_ts
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND {OK_HUMAN_SQL}
      AND {VALID_USER_SQL}
      AND TO_HEX(SHA256(userIamPrincipal)) = @user_hash
    GROUP BY user_principal
  ),
  n AS (
    SELECT
      userIamPrincipal AS user_principal,
      COUNT(*) AS nlm_interactions,
      COUNT(DISTINCT NULLIF(notebook_id, '')) AS unique_notebooks,
      COUNT(DISTINCT IF(userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2, LOWER(TRIM(userQuery)), NULL)) AS nlm_query_variety,
      MAX(timestamp) AS nlm_last_ts
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND {OK_HUMAN_SQL}
      AND {VALID_USER_SQL}
      AND TO_HEX(SHA256(userIamPrincipal)) = @user_hash
    GROUP BY user_principal
  ),
  cd AS (
    SELECT COUNT(DISTINCT activity_date) AS active_days
    FROM (
      SELECT DATE(timestamp) AS activity_date
      FROM {ge_tbl}
      WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
        AND timestamp <= {anchor_sql}
        AND {OK_HUMAN_SQL}
        AND {VALID_USER_SQL}
        AND TO_HEX(SHA256(userIamPrincipal)) = @user_hash
      UNION DISTINCT
      SELECT DATE(timestamp) AS activity_date
      FROM {nlm_tbl}
      WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
        AND timestamp <= {anchor_sql}
        AND {OK_HUMAN_SQL}
        AND {VALID_USER_SQL}
        AND TO_HEX(SHA256(userIamPrincipal)) = @user_hash
    )
  ),
  t AS (
    SELECT
      SUM(input_tokens) AS otel_input_tokens,
      SUM(output_tokens) AS otel_output_tokens,
      SUM(COALESCE(reasoning_output_tokens, 0)) AS otel_reasoning_tokens,
      SUM(cache_read_input_tokens) AS otel_cache_tokens
    FROM {tok_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND TO_HEX(SHA256(COALESCE(NULLIF(user_id, ''), '<elided>'))) = @user_hash
  )
  SELECT
    COALESCE(g.user_principal, n.user_principal) AS user_principal,
    COALESCE(g.ge_interactions, 0) AS ge_interactions,
    COALESCE(n.nlm_interactions, 0) AS nlm_interactions,
    COALESCE(n.unique_notebooks, 0) AS unique_notebooks,
    COALESCE((SELECT active_days FROM cd), 0) AS active_days,
    COALESCE(g.unique_sessions, 0) AS unique_sessions,
    COALESCE(g.unique_models, 0) AS unique_models,
    COALESCE(g.unique_agents, 0) AS unique_agents,
    COALESCE(g.query_variety, 0) + COALESCE(n.nlm_query_variety, 0) AS query_variety,
    COALESCE(g.succeeded_answers, 0) AS succeeded_answers,
    COALESCE(g.skipped_answers, 0) AS skipped_answers,
    COALESCE(g.likes, 0) AS likes,
    COALESCE(g.dislikes, 0) AS dislikes,
    COALESCE(g.coscientist_tokens, 0) AS coscientist_tokens,
    COALESCE((SELECT otel_input_tokens FROM t), 0) AS otel_input_tokens,
    COALESCE((SELECT otel_output_tokens FROM t), 0) AS otel_output_tokens,
    COALESCE((SELECT otel_reasoning_tokens FROM t), 0) AS otel_reasoning_tokens,
    COALESCE((SELECT otel_cache_tokens FROM t), 0) AS otel_cache_tokens,
    GREATEST(COALESCE(g.last_active_ts, TIMESTAMP('1970-01-01')), COALESCE(n.nlm_last_ts, TIMESTAMP('1970-01-01'))) AS last_active_ts
  FROM g FULL OUTER JOIN n ON g.user_principal = n.user_principal
  """

  models_sql = f"""
  SELECT
    COALESCE(NULLIF(model_used, ''), 'auto-routed') AS model_used,
    COUNT(*) AS calls,
    COUNTIF(model_selection_mode = 'MODEL_SELECTION_MODE_EXPLICIT') AS explicit_calls,
    COUNTIF(model_selection_mode != 'MODEL_SELECTION_MODE_EXPLICIT' OR model_selection_mode IS NULL) AS auto_calls
  FROM {ge_tbl}
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
    AND {OK_HUMAN_SQL}
    AND {VALID_USER_SQL}
    AND TO_HEX(SHA256(userIamPrincipal)) = @user_hash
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
  WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
    AND timestamp <= {anchor_sql}
    AND {OK_HUMAN_SQL}
    AND {VALID_USER_SQL}
    AND TO_HEX(SHA256(userIamPrincipal)) = @user_hash
    AND (agent_id IS NOT NULL OR agent_display_name IS NOT NULL OR is_core_assistant = TRUE)
  GROUP BY 1, 2
  ORDER BY calls DESC
  """

  queries_sql = f"""
  WITH q AS (
    SELECT 'Gemini Enterprise' AS product, methodName, TRIM(userQuery) AS query, MAX(timestamp) AS last_ts, COUNT(*) AS times_asked
    FROM {ge_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND {OK_HUMAN_SQL}
      AND {VALID_USER_SQL}
      AND TO_HEX(SHA256(userIamPrincipal)) = @user_hash
      AND userQuery IS NOT NULL AND LENGTH(TRIM(userQuery)) > 2
    GROUP BY 1, 2, 3
    UNION ALL
    SELECT 'NotebookLM' AS product, methodName, TRIM(userQuery) AS query, MAX(timestamp) AS last_ts, COUNT(*) AS times_asked
    FROM {nlm_tbl}
    WHERE timestamp >= TIMESTAMP_SUB({anchor_sql}, INTERVAL @days DAY)
      AND timestamp <= {anchor_sql}
      AND {OK_HUMAN_SQL}
      AND {VALID_USER_SQL}
      AND TO_HEX(SHA256(userIamPrincipal)) = @user_hash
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
      "data_as_of_utc": as_of,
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
              "capability": "Update frequency",
              "native_console": "~6-hour refresh delay",
              "realtime_bq_sink": "Streaming, with a delay while new tables initialize",
              "gcs_batch_sink": "Hourly batch archival (~60 min)",
          },
          {
              "capability": "History and exports",
              "native_console": "30-day API export cap (max 5 calls/day)",
              "realtime_bq_sink": "History depends on table expiration settings",
              "gcs_batch_sink": "History depends on bucket retention and lifecycle policies",
          },
          {
              "capability": "Customer-managed encryption keys (CMEK)",
              "native_console": "App metrics unavailable with CMEK",
              "realtime_bq_sink": "Configurable for BigQuery datasets",
              "gcs_batch_sink": "Configurable for storage buckets",
          },
          {
              "capability": "Department reporting",
              "native_console": "User Level tab requires allowlist; no HR joins",
              "realtime_bq_sink": "Match accounts to a department directory",
              "gcs_batch_sink": "Join archived events with directory data in BigQuery",
          },
          {
              "capability": "Answer review",
              "native_console": "Aggregated counts only (no prompts/citations)",
              "realtime_bq_sink": "Prompts and replies depend on logging settings; citations and safety flags where available",
              "gcs_batch_sink": "Archived events, subject to logging settings",
          },
          {
              "capability": "Token usage",
              "native_console": "Pooled quota bars only; no per-agent tokens",
              "realtime_bq_sink": "Input, output, reasoning and cache reads when reported",
              "gcs_batch_sink": "Archive of available token events",
          },
          {
              "capability": "NotebookLM",
              "native_console": "Project-level create/share/audio counts only",
              "realtime_bq_sink": "Separate reporting for each recorded action",
              "gcs_batch_sink": "Combined with Gemini Enterprise events",
          },
          {
              "capability": "Duplicates and errors",
              "native_console": "Managed internally",
              "realtime_bq_sink": "Remove duplicate event IDs per day and flag failed requests",
              "gcs_batch_sink": "Remove duplicate event IDs per day and separate by product",
          },
      ],
  }


class AnalyticsHandler(BaseHTTPRequestHandler):
  server_version = "GEAnalyticsBFF/2.1"

  def log_message(self, fmt: str, *args: Any) -> None:
    # Filter text can include an address or prompt. Don't log query parameters.
    LOGGER.info("%s %s", self.command, urlparse(self.path).path if hasattr(self, 'path') else '-')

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
    if not (str(candidate) == str(DIST_DIR) or str(candidate).startswith(str(DIST_DIR) + os.sep)):
      self._send_json(HTTPStatus.FORBIDDEN, {"error": "Access denied"})
      return

    if not candidate.is_file():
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

    # Display-only local profile. Keep the viewer's address out of analytics,
    # client storage, logs and the distributable frontend bundle.
    if path == '/api/profile':
      address = os.environ.get('DASHBOARD_VIEWER_EMAIL', '').strip()
      if len(address) > 254 or not re.fullmatch(r'[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,63}', address):
        address = ''
      self._send_json(HTTPStatus.OK, {'name': VIEWER_NAME, 'email': address})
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
      elif path == "/api/adoption":
        res = cached_query(f"adoption:{mode}:{days}", refresh, lambda: handle_adoption(mode, days))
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
        sort_by = q_str("sort", "active_days").lower()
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

      self._send_json(HTTPStatus.OK, {
          **res,
          'viewer_name': VIEWER_NAME,
          'pilot_traffic': PILOT_TRAFFIC and mode == 'live',
      })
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
      "Gemini Enterprise Executive Usage Analytics UI listening on http://%s:%d (project=%s, default_mode=%s, mask_project=%s)",
      args.host,
      args.port,
      display_project_id(PROJECT_ID or "<ADC default>"),
      DEFAULT_MODE,
      MASK_PROJECT_ID,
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
