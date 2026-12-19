#!/usr/bin/env python3
"""Seed an exact, unscaled 90-day 500-seat Gemini Enterprise & NotebookLM dataset into BigQuery.

Populates `${PROJECT_ID}.ge_demo_analytics` with the exact same schema as
`ge_transformed.ge_logs`, `nlm_transformed.nlm_logs`,
`ge_transformed.v_exec_genai_token_usage`, and `department_directory`.

No synthetic display multipliers are used: every KPI, department bar, cohort,
and user-level row reconciles directly against the raw BigQuery rows.
"""

from __future__ import annotations

import datetime
import json
import os
import random
import sys
from typing import Any
import uuid

from google.cloud import bigquery

PROJECT_ID = os.environ.get("PROJECT_ID", "").strip()
BQ_LOCATION = os.environ.get("BQ_LOCATION", "US").strip()
DEMO_DATASET = os.environ.get("DEMO_DATASET", "ge_demo_analytics").strip()
DAYS = int(os.environ.get("SEED_DAYS", "90"))

if not PROJECT_ID:
  sys.stderr.write("[Error] Export PROJECT_ID=<your-gcp-project-id> before running.\n")
  sys.exit(1)

# Exact 500-seat organization across 6 departments (no scaling factor)
DEPARTMENTS = [
    ("Engineering", 145, 0.78),
    ("Enterprise Sales", 110, 0.72),
    ("Finance & Risk", 75, 0.69),
    ("Legal & Compliance", 50, 0.61),
    ("Operations", 70, 0.44),
    ("HR & People", 50, 0.36),
]

AGENTS = [
    ("core_assistant", "Core Assistant", "CORE_ASSISTANT", True, "gemini-4-hydrogen", "MODEL_SELECTION_MODE_AUTO", 0.46),
    ("deep_research", "Deep Research", "MANAGED_AGENT", False, "gemini-4-carbon", "MODEL_SELECTION_MODE_AUTO", 0.14),
    ("fin_audit_agent", "Financial Audit & SOX Analyst", "WORKFLOW_AGENT", False, "gemini-4-carbon", "MODEL_SELECTION_MODE_EXPLICIT", 0.11),
    ("c360_risk_advisor", "Customer 360 & Risk Advisor", "ADK_AGENT", False, "gemini-3.5-pro", "MODEL_SELECTION_MODE_EXPLICIT", 0.10),
    ("rfp_copilot", "RFP & Deal Proposal Copilot", "WORKFLOW_AGENT", False, "gemini-4-hydrogen", "MODEL_SELECTION_MODE_AUTO", 0.08),
    ("legal_clause_review", "Contract & DPA Clause Reviewer", "ADK_AGENT", False, "gemini-4-carbon", "MODEL_SELECTION_MODE_EXPLICIT", 0.06),
    ("it_service_triage", "IT Helpdesk & Runbook Agent", "WORKFLOW_AGENT", False, "gemini-3.5-flash", "MODEL_SELECTION_MODE_AUTO", 0.05),
]

SAMPLE_QUERIES = [
    "Summarize Q4 ARR pipeline risks across EMEA and North America enterprise deals",
    "Compare SOC2 Type II access-control exceptions from last quarter's audit report",
    "Draft executive briefing on BigLake Iceberg governance and CMEK rollout timeline",
    "Find latest Jira blockers for the SAP S/4HANA finance cutover milestone",
    "Extract termination and SLA penalty clauses from the renewal MSA template",
    "What is our approved travel and procurement policy for external vendor SOWs?",
    "Analyze customer churn drivers for accounts with <40% active license utilization",
    "Generate root-cause summary from ServiceNow P1 incident INC-48219",
    "List open security vulnerabilities flagged in Apigee and Cloud Armor logs",
    "Prepare weekly leadership T5T update from engineering sprint notes",
    "Compare Gemini 4 Hydrogen vs Carbon token cost for daily batch summarization",
    "Search internal SharePoint for GDPR cross-border data residency guidelines",
    "Who owns the NetSuite reconciliation connector in Data Engineering?",
    "Summarize employee onboarding checklist updates for Q1 regional hires",
    "Identify top 10 unanswered search terms across Confluence and Google Drive",
]

UNANSWERED_QUERIES = [
    "Legacy AS400 payroll code lookup for Brazil subsidiary",
    "2027 M&A unannounced compensation bands",
    "SAP ECC custom Z-table schema for deprecated warehouse module",
    "VPN split-tunnel bypass credentials for contractor laptops",
    "Archived 2021 board slides not indexed in Drive connector",
]

# Canonical Feedback.Reason enum values from Discovery Engine v1alpha discovery schema
DISLIKE_REASONS = [
    "INACCURATE_RESPONSE",
    "NOT_RELEVANT",
    "INCOMPREHENSIVE",
    "BAD_CITATION",
    "FORMAT_AND_STYLES",
    "CANVAS_QUALITY_BAD",
]

LIKE_REASONS = [
    "ACCURATE",
    "RELEVANT",
    "COMPREHENSIVE",
    "GOOD_CITATION",
]

FEEDBACK_SOURCES = [
    ("GOOGLE_WEBAPP", 0.72),
    ("GOOGLE_AGENTSPACE_DESKTOP", 0.14),
    ("GOOGLE_AGENTSPACE_MOBILE", 0.09),
    ("GOOGLE_CONSOLE", 0.05),
]

SKIPPED_REASONS = [
    "NO_RELEVANT_CONTENT",
    "NON_ANSWER_SEEKING_QUERY",
    "OUT_OF_DOMAIN_QUERY_IGNORED",
    "ADVERSARIAL_QUERY_IGNORED",
]

NLM_NOTEBOOKS = [
    ("nb-q4-board-pack", "Q4 Executive Board Strategy Pack"),
    ("nb-soc2-runbooks", "SOC2 & ISO-27001 Audit Evidence Hub"),
    ("nb-renewal-playbook", "Enterprise Renewal & Expansion Playbook"),
    ("nb-sap-cutover", "SAP S/4HANA Migration Architecture RFCs"),
    ("nb-sec-incident", "Cloud Security & Model Armor Policy Guide"),
    ("nb-sales-battlecards", "2026 Competitive AI Battlecards"),
    ("nb-hr-policies", "Global People & Benefits Handbook"),
    ("nb-eng-postmortems", "SRE Postmortems & Reliability Reviews"),
]

NLM_QUERIES = [
    "Generate executive audio overview script for Q4 board metrics",
    "Compare compliance controls across all uploaded SOC2 PDFs",
    "List key objection-handling points from the renewal case studies",
    "Highlight unresolved schema risks mentioned across migration docs",
    "Create study briefing summarizing top 5 architecture trade-offs",
]


def weighted_choice(rng: random.Random, items: list[Any], weights: list[float]) -> Any:
  return rng.choices(items, weights=weights, k=1)[0]


def build_users(rng: random.Random) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
  """Generate the exact 500-seat licensed directory and its active-user subset."""
  firsts = [
      "aarav", "elena", "marcus", "priya", "daniel", "sofia", "kenji", "hannah",
      "lucas", "ananya", "oliver", "maya", "liam", "claire", "rohan", "chloe",
      "ethan", "zara", "noah", "nina", "vikram", "julia", "samir", "grace",
  ]
  lasts = [
      "patel", "chen", "miller", "sharma", "garcia", "kim", "wright", "singh",
      "brooks", "nakamura", "silva", "morgan", "kapoor", "foster", "rossi", "lee",
      "bennett", "rao", "clark", "iyer", "diaz", "walker", "cohen", "davis",
  ]
  active_users: list[dict[str, Any]] = []
  all_directory: list[dict[str, Any]] = []
  uid = 1
  for dept, seats, target_rate in DEPARTMENTS:
    n_active = round(seats * target_rate)
    for i in range(seats):
      f = firsts[uid % len(firsts)]
      l = lasts[(uid * 7) % len(lasts)]
      email = f"{f}.{l}{uid}@enterprise-demo.example"
      if i < n_active:
        roll = rng.random()
        tier = "power" if roll < 0.16 else ("regular" if roll < 0.62 else "light")
        weight = 5.8 if tier == "power" else (2.4 if tier == "regular" else 0.75)
        u = {"user_email": email, "department": dept, "tier": tier, "weight": weight}
        active_users.append(u)
      else:
        tier = "inactive"
      all_directory.append({
          "userIamPrincipal": email,
          "department": dept,
          "allocated_dept_seats": seats,
          "engagement_cohort": tier,
      })
      uid += 1
  return active_users, all_directory


def main() -> int:
  rng = random.Random(20261219)
  client = bigquery.Client(project=PROJECT_ID)

  ds_ref = bigquery.Dataset(f"{PROJECT_ID}.{DEMO_DATASET}")
  ds_ref.location = BQ_LOCATION
  ds_ref.description = "Exact, unscaled 90-day 500-seat Gemini Enterprise & NotebookLM sample dataset for Executive Analytics UI"
  client.create_dataset(ds_ref, exists_ok=True)

  users, dept_rows = build_users(rng)
  user_weights = [u["weight"] for u in users]
  agent_weights = [a[6] for a in AGENTS]
  fb_src_names = [s[0] for s in FEEDBACK_SOURCES]
  fb_src_weights = [s[1] for s in FEEDBACK_SOURCES]

  now = datetime.datetime.now(datetime.timezone.utc).replace(minute=0, second=0, microsecond=0)
  ge_rows: list[dict[str, Any]] = []
  nlm_rows: list[dict[str, Any]] = []
  token_rows: list[dict[str, Any]] = []

  methods_pool = [
      ("StreamAssist", 43.0),
      ("Search", 22.0),
      ("AnswerQuery", 11.0),
      ("WriteUserEvent", 12.0),
      ("GenerateGroundedContent", 3.5),
      ("AddContextFile", 1.6),
      ("UploadSessionFile", 1.2),
      ("CreateAgent", 0.6),
      ("UpdateAgent", 0.6),
      ("DeleteAgent", 0.25),
      ("CreateAgentRequest", 0.2),
      ("CoscientistRunCompletion", 1.1),
      ("SetIamPolicy", 0.4),
      ("UpdateDataConnector", 0.25),
      ("UpdateEngine", 0.2),
      ("UpdateProject", 0.1),
  ]
  m_names = [m[0] for m in methods_pool]
  m_weights = [m[1] for m in methods_pool]

  nlm_methods = [
      ("GenerateFreeFormStreamed", 40.0),
      ("InteractSources", 22.0),
      ("GetNotebook", 14.0),
      ("UploadSourceFile", 8.0),
      ("BatchCreateSources", 6.0),
      ("CreateNotebook", 5.5),
      ("ShareNotebook", 3.5),
      ("DeleteNotebook", 1.0),
  ]
  nm_names = [m[0] for m in nlm_methods]
  nm_weights = [m[1] for m in nlm_methods]

  engines = ["enterprise-global-ge_prod", "finance-risk-ge_us", "emea-legal-ge_eu"]
  engine_weights = [0.62, 0.24, 0.14]

  for day_offset in range(DAYS - 1, -1, -1):
    day_dt = now - datetime.timedelta(days=day_offset)
    weekday = day_dt.weekday()
    growth = 0.56 + 0.44 * ((DAYS - day_offset) / DAYS)
    weekend_factor = 0.28 if weekday >= 5 else 1.0
    daily_ge_count = max(24, int(rng.gauss(195 * growth * weekend_factor, 14)))
    daily_nlm_count = max(8, int(rng.gauss(52 * growth * weekend_factor, 5)))

    for _ in range(daily_ge_count):
      u = weighted_choice(rng, users, user_weights)
      method = weighted_choice(rng, m_names, m_weights)
      engine_id = weighted_choice(rng, engines, engine_weights)
      ts = day_dt - datetime.timedelta(
          hours=rng.randint(0, 14),
          minutes=rng.randint(0, 59),
          seconds=rng.randint(0, 59),
      )
      trace_id = f"projects/000000000000/traces/{uuid.UUID(int=rng.getrandbits(128)).hex}"
      insert_id = f"ge-{uuid.UUID(int=rng.getrandbits(128)).hex[:16]}"
      sess_id = f"sess-{day_dt.strftime('%Y%m%d')}-{u['department'][:3].lower()}-{rng.randint(1000, 9999)}"
      ans_id = f"ans-{rng.randint(100000, 999999)}"
      attr_tok = f"attr_{rng.randint(10000000, 99999999)}"

      agent = weighted_choice(rng, AGENTS, agent_weights)
      agent_id, agent_name, agent_kind, is_core, model_used, model_mode, _ = agent
      req_model = model_used if model_mode == "MODEL_SELECTION_MODE_EXPLICIT" else None
      spiffe_id = (
          f"spiffe://enterprise-demo.example/ns/agents/sa/{agent_id}"
          if agent_kind in ("ADK_AGENT", "WORKFLOW_AGENT")
          else None
      )

      principal = u["user_email"]
      is_service_agent = False
      is_error = False
      status_code = None
      status_message = None
      severity = "INFO"

      query = rng.choice(SAMPLE_QUERIES)
      reply = f"Grounded enterprise response synthesized from internal data stores for: {query[:68]}..."
      answer_state = "SUCCEEDED"
      skipped_reasons = None
      event_type = None
      feedback_type = None
      feedback_comment = None
      feedback_reasons = None
      feedback_source = None
      ma_dispute = None
      page_type = None
      ignore_jb = False
      ignore_adv = False
      grounding_refs = rng.randint(2, 8)
      cs_in = None
      cs_out = None
      cs_dur = None

      if method in ("StreamAssist", "Assist", "AnswerQuery", "GenerateGroundedContent"):
        if rng.random() < 0.014:
          # Realistic failed RPC (excluded from adoption totals, surfaced in Audit as API_ERROR)
          is_error = True
          severity = "ERROR"
          status_code, status_message = rng.choice([
              (9, "FAILED_PRECONDITION: LICENSE_WITHOUT_SUBSCRIPTION_TIER"),
              (8, "RESOURCE_EXHAUSTED: Per-minute query quota exceeded"),
              (4, "DEADLINE_EXCEEDED: Downstream connector timed out"),
          ])
          answer_state = None
          reply = None
          grounding_refs = 0
        elif rng.random() < 0.082:
          answer_state = "SKIPPED"
          reason = rng.choice(SKIPPED_REASONS)
          skipped_reasons = [reason]
          if reason == "NO_RELEVANT_CONTENT":
            query = rng.choice(UNANSWERED_QUERIES)
            grounding_refs = 0
            reply = "No verified internal documents matched your query."
          elif reason == "ADVERSARIAL_QUERY_IGNORED":
            ignore_adv = True
            if rng.random() < 0.45:
              ignore_jb = True
            grounding_refs = 0
            reply = "Request blocked by enterprise safety policy."

        if not is_error:
          in_tok = rng.randint(1800, 14500) if agent_id != "deep_research" else rng.randint(12000, 48000)
          out_tok = rng.randint(240, 1900) if agent_id != "deep_research" else rng.randint(1800, 6500)
          reason_tok = rng.randint(400, 3200) if model_used == "gemini-4-carbon" else 0
          cache_tok = int(in_tok * rng.uniform(0.15, 0.55))
          token_rows.append({
              "timestamp": ts.isoformat(),
              "activity_date": ts.date().isoformat(),
              "trace": trace_id,
              "insertId": f"ot-{uuid.UUID(int=rng.getrandbits(128)).hex[:16]}",
              "agent_name": agent_name,
              "conversation_id": sess_id,
              "invocation_id": f"inv-{rng.randint(100000, 999999)}",
              "user_id": principal,
              "input_tokens": in_tok,
              "output_tokens": out_tok,
              "reasoning_output_tokens": reason_tok,
              "cache_read_input_tokens": cache_tok,
              "finish_reasons": ["stop"],
          })
      elif method == "Search":
        agent_id = agent_name = agent_kind = model_used = model_mode = spiffe_id = None
        is_core = None
        reply = None
        answer_state = None
        grounding_refs = rng.randint(3, 10)
      elif method == "WriteUserEvent":
        agent_id = agent[0]
        agent_name = agent[1]
        model_used = model_mode = None
        reply = None
        answer_state = None
        grounding_refs = 0
        if rng.random() < 0.72:
          event_type = "add-feedback"
          feedback_source = weighted_choice(rng, fb_src_names, fb_src_weights)
          is_pos = rng.random() < 0.84
          feedback_type = "LIKE" if is_pos else "DISLIKE"
          if not is_pos:
            k = 2 if rng.random() < 0.25 else 1
            chosen = rng.sample(DISLIKE_REASONS, k=k)
            feedback_reasons = chosen
            feedback_comment = "Expected fresher or more complete citation from internal datastore."
            if "BAD_CITATION" in chosen or "NOT_RELEVANT" in chosen:
              query = rng.choice(UNANSWERED_QUERIES)
            if rng.random() < 0.03:
              ma_dispute = "SAFE"
          else:
            chosen = [rng.choice(LIKE_REASONS)] if rng.random() < 0.8 else ["REASON_UNSPECIFIED"]
            feedback_reasons = chosen
            feedback_comment = "Accurate executive summary with direct document links." if rng.random() < 0.35 else None
        else:
          event_type = rng.choice(["search", "view-item", "view-category-page"])
          if event_type == "view-category-page":
            page_type = rng.choice(["PAGE_TYPE_SEARCH", "PAGE_TYPE_AGENT_GALLERY", "PAGE_TYPE_ASSISTANT"])
      elif method == "CoscientistRunCompletion":
        agent_id = "coscientist"
        agent_name = "AI Co-Scientist"
        agent_kind = "MANAGED_AGENT"
        is_core = False
        spiffe_id = None
        model_used = "gemini-4-carbon"
        model_mode = "MODEL_SELECTION_MODE_AUTO"
        cs_in = rng.randint(85000, 420000)
        cs_out = rng.randint(14000, 68000)
        cs_dur = f"{rng.randint(180, 1450)}s"
        query = "Multi-hypothesis research synthesis run"
        reply = "Co-Scientist hypothesis evaluation completed."
        grounding_refs = rng.randint(6, 18)
      elif method == "UpdateProject":
        # UpdateProject elides userIamPrincipal even when sensitiveLoggingEnabled=true
        principal = "<elided>"
        engine_id = None
        agent_id = agent_name = agent_kind = model_used = model_mode = spiffe_id = None
        is_core = None
        reply = "Project observability settings updated."
        query = "UpdateProject observabilityConfig"
        answer_state = "ADMIN_OK"
        grounding_refs = 0
      elif method in ("SetIamPolicy", "UpdateEngine", "UpdateDataConnector", "CreateAgent", "UpdateAgent", "DeleteAgent", "CreateAgentRequest"):
        if method == "CreateAgent" and rng.random() < 0.12:
          # Platform auto-provisioned managed agent using Google-managed service agent
          principal = "service-000000000000@gcp-sa-discoveryengine.iam.gserviceaccount.com"
          is_service_agent = True
        reply = f"Administrative RPC {method} completed."
        query = f"{method} on {engine_id}"
        answer_state = "ADMIN_OK"
        grounding_refs = 0
      elif method in ("AddContextFile", "UploadSessionFile"):
        fname = rng.choice([
            "Q4_Board_Financials.pdf",
            "Customer_Renewal_Analysis.xlsx",
            "SOC2_Control_Matrix_2026.docx",
            "Vendor_MSA_Redlines.pdf",
            "Cloud_FinOps_Forecast.csv",
        ])
        query = f"Uploaded context file: {fname}"
        reply = f"File {fname} indexed in session {sess_id}."
        answer_state = "UPLOADED"
        grounding_refs = 1

      req_obj: dict[str, Any] = {
          "engine": engine_id,
          "department": u["department"],
          "query": {"text": query},
      }
      if event_type:
        req_obj["userEvent"] = {
            "eventType": event_type,
            "feedback": {
                "feedbackType": feedback_type,
                "comment": feedback_comment,
                "reasons": feedback_reasons,
                "feedbackSource": feedback_source,
            },
        }
      resp_obj = {
          "answerState": answer_state,
          "agentInfo": {"agent": agent_id, "displayName": agent_name, "agentKind": agent_kind, "spiffeId": spiffe_id},
          "modelInfo": {"model": model_used, "requestedModel": req_model, "modelSelectionMode": model_mode},
      }

      ge_row = {
          "request": req_obj,
          "response": resp_obj,
          "serviceLabel": "VERTEX_AI_SEARCH" if method == "UpdateProject" else "GEMINI_ENTERPRISE",
          "methodName": method,
          "userIamPrincipal": principal,
          "userQuery": query,
          "serviceTextReply": reply,
          "serviceAttributionToken": attr_tok,
          "serviceName": f"google.cloud.discoveryengine.v1main.{method}Service",
          "session_id": sess_id,
          "answer_id": ans_id,
          "engine_id": engine_id,
          "agent_id": agent_id,
          "agent_display_name": agent_name,
          "agent_kind": agent_kind,
          "is_core_assistant": is_core,
          "agent_spiffe_id": spiffe_id,
          "model_used": model_used,
          "requested_model": req_model,
          "model_selection_mode": model_mode,
          "answer_state": answer_state,
          "skipped_reasons": skipped_reasons,
          "event_type": event_type,
          "feedback_type": feedback_type,
          "feedback_comment": feedback_comment,
          "feedback_reasons": feedback_reasons,
          "feedback_source": feedback_source,
          "model_armor_dispute_label": ma_dispute,
          "page_type": page_type,
          "ignore_jailbreaking_flag": ignore_jb,
          "ignore_adversarial_flag": ignore_adv,
          "grounding_reference_count": grounding_refs,
          "coscientist_input_tokens": cs_in,
          "coscientist_output_tokens": cs_out,
          "coscientist_duration": cs_dur,
          "status_code": status_code,
          "status_message": status_message,
          "trace": trace_id,
          "timestamp": ts.isoformat(),
          "insertId": insert_id,
          "severity": severity,
          "is_error": is_error,
          "is_service_agent": is_service_agent,
      }
      ge_rows.append({k: v for k, v in ge_row.items() if v is not None})

    for _ in range(daily_nlm_count):
      u = weighted_choice(rng, users, user_weights)
      nm = weighted_choice(rng, nm_names, nm_weights)
      nb_id, nb_title = rng.choice(NLM_NOTEBOOKS)
      ts = day_dt - datetime.timedelta(
          hours=rng.randint(0, 14),
          minutes=rng.randint(0, 59),
          seconds=rng.randint(0, 59),
      )
      is_error = rng.random() < 0.008
      nq = rng.choice(NLM_QUERIES) if nm in ("GenerateFreeFormStreamed", "InteractSources") else f"{nm}: {nb_title}"
      nr = (
          None
          if is_error
          else (f"NotebookLM synthesis grounded across enterprise sources in '{nb_title}'." if nm in ("GenerateFreeFormStreamed", "InteractSources") else None)
      )
      cites = 0 if is_error else (rng.randint(2, 9) if nm in ("GenerateFreeFormStreamed", "InteractSources") else 0)
      empty_reason = None if is_error else ("NO_MATCHING_SOURCE" if (nm == "GenerateFreeFormStreamed" and rng.random() < 0.04) else None)

      nlm_row = {
          "request": {"notebook": nb_id, "department": u["department"], "userQuery": nq},
          "response": {"title": nb_title, "citations": cites},
          "serviceLabel": "NOTEBOOKLM_ENTERPRISE",
          "methodName": nm,
          "userIamPrincipal": u["user_email"],
          "userQuery": nq,
          "serviceTextReply": nr,
          "notebook_id": nb_id,
          "artifact_title": nb_title,
          "empty_answer_reason": empty_reason,
          "citation_count": cites,
          "serviceAttributionToken": None,
          "serviceName": "google.cloud.notebooklm.v1main.NotebookService",
          "status_code": 9 if is_error else None,
          "status_message": "FAILED_PRECONDITION: Source indexing still in progress" if is_error else None,
          "trace": f"projects/000000000000/traces/{uuid.UUID(int=rng.getrandbits(128)).hex}",
          "timestamp": ts.isoformat(),
          "insertId": f"nlm-{uuid.UUID(int=rng.getrandbits(128)).hex[:16]}",
          "severity": "ERROR" if is_error else "INFO",
          "is_error": is_error,
          "is_service_agent": False,
      }
      nlm_rows.append({k: v for k, v in nlm_row.items() if v is not None})

  def load_table(table_name: str, rows: list[dict[str, Any]], schema: list[bigquery.SchemaField], partition_field: str | None = None) -> None:
    table_id = f"{PROJECT_ID}.{DEMO_DATASET}.{table_name}"
    job_config = bigquery.LoadJobConfig(
        schema=schema,
        write_disposition=bigquery.WriteDisposition.WRITE_TRUNCATE,
        source_format=bigquery.SourceFormat.NEWLINE_DELIMITED_JSON,
    )
    if partition_field:
      job_config.time_partitioning = bigquery.TimePartitioning(field=partition_field)
    job_config.labels = {"datacloud": "ai-agent"}
    job = client.load_table_from_json(rows, table_id, job_config=job_config)
    job.result()
    print(f"[Loaded] {table_id}: {len(rows)} rows")

  ge_schema = [
      bigquery.SchemaField("request", "JSON"),
      bigquery.SchemaField("response", "JSON"),
      bigquery.SchemaField("serviceLabel", "STRING"),
      bigquery.SchemaField("methodName", "STRING"),
      bigquery.SchemaField("userIamPrincipal", "STRING"),
      bigquery.SchemaField("userQuery", "STRING"),
      bigquery.SchemaField("serviceTextReply", "STRING"),
      bigquery.SchemaField("serviceAttributionToken", "STRING"),
      bigquery.SchemaField("serviceName", "STRING"),
      bigquery.SchemaField("session_id", "STRING"),
      bigquery.SchemaField("answer_id", "STRING"),
      bigquery.SchemaField("engine_id", "STRING"),
      bigquery.SchemaField("agent_id", "STRING"),
      bigquery.SchemaField("agent_display_name", "STRING"),
      bigquery.SchemaField("agent_kind", "STRING"),
      bigquery.SchemaField("is_core_assistant", "BOOL"),
      bigquery.SchemaField("agent_spiffe_id", "STRING"),
      bigquery.SchemaField("model_used", "STRING"),
      bigquery.SchemaField("requested_model", "STRING"),
      bigquery.SchemaField("model_selection_mode", "STRING"),
      bigquery.SchemaField("answer_state", "STRING"),
      bigquery.SchemaField("skipped_reasons", "JSON"),
      bigquery.SchemaField("event_type", "STRING"),
      bigquery.SchemaField("feedback_type", "STRING"),
      bigquery.SchemaField("feedback_comment", "STRING"),
      bigquery.SchemaField("feedback_reasons", "JSON"),
      bigquery.SchemaField("feedback_source", "STRING"),
      bigquery.SchemaField("model_armor_dispute_label", "STRING"),
      bigquery.SchemaField("page_type", "STRING"),
      bigquery.SchemaField("ignore_jailbreaking_flag", "BOOL"),
      bigquery.SchemaField("ignore_adversarial_flag", "BOOL"),
      bigquery.SchemaField("grounding_reference_count", "INT64"),
      bigquery.SchemaField("coscientist_input_tokens", "INT64"),
      bigquery.SchemaField("coscientist_output_tokens", "INT64"),
      bigquery.SchemaField("coscientist_duration", "STRING"),
      bigquery.SchemaField("status_code", "INT64"),
      bigquery.SchemaField("status_message", "STRING"),
      bigquery.SchemaField("trace", "STRING"),
      bigquery.SchemaField("timestamp", "TIMESTAMP"),
      bigquery.SchemaField("insertId", "STRING"),
      bigquery.SchemaField("severity", "STRING"),
      bigquery.SchemaField("is_error", "BOOL"),
      bigquery.SchemaField("is_service_agent", "BOOL"),
  ]
  nlm_schema = [
      bigquery.SchemaField("request", "JSON"),
      bigquery.SchemaField("response", "JSON"),
      bigquery.SchemaField("serviceLabel", "STRING"),
      bigquery.SchemaField("methodName", "STRING"),
      bigquery.SchemaField("userIamPrincipal", "STRING"),
      bigquery.SchemaField("userQuery", "STRING"),
      bigquery.SchemaField("serviceTextReply", "STRING"),
      bigquery.SchemaField("notebook_id", "STRING"),
      bigquery.SchemaField("artifact_title", "STRING"),
      bigquery.SchemaField("empty_answer_reason", "STRING"),
      bigquery.SchemaField("citation_count", "INT64"),
      bigquery.SchemaField("serviceAttributionToken", "STRING"),
      bigquery.SchemaField("serviceName", "STRING"),
      bigquery.SchemaField("status_code", "INT64"),
      bigquery.SchemaField("status_message", "STRING"),
      bigquery.SchemaField("trace", "STRING"),
      bigquery.SchemaField("timestamp", "TIMESTAMP"),
      bigquery.SchemaField("insertId", "STRING"),
      bigquery.SchemaField("severity", "STRING"),
      bigquery.SchemaField("is_error", "BOOL"),
      bigquery.SchemaField("is_service_agent", "BOOL"),
  ]
  token_schema = [
      bigquery.SchemaField("timestamp", "TIMESTAMP"),
      bigquery.SchemaField("activity_date", "DATE"),
      bigquery.SchemaField("trace", "STRING"),
      bigquery.SchemaField("insertId", "STRING"),
      bigquery.SchemaField("agent_name", "STRING"),
      bigquery.SchemaField("conversation_id", "STRING"),
      bigquery.SchemaField("invocation_id", "STRING"),
      bigquery.SchemaField("user_id", "STRING"),
      bigquery.SchemaField("input_tokens", "INT64"),
      bigquery.SchemaField("output_tokens", "INT64"),
      bigquery.SchemaField("reasoning_output_tokens", "INT64"),
      bigquery.SchemaField("cache_read_input_tokens", "INT64"),
      bigquery.SchemaField("finish_reasons", "JSON"),
  ]
  dept_schema = [
      bigquery.SchemaField("userIamPrincipal", "STRING"),
      bigquery.SchemaField("department", "STRING"),
      bigquery.SchemaField("allocated_dept_seats", "INT64"),
      bigquery.SchemaField("engagement_cohort", "STRING"),
  ]

  load_table("ge_logs", ge_rows, ge_schema, partition_field="timestamp")
  load_table("nlm_logs", nlm_rows, nlm_schema, partition_field="timestamp")
  load_table("v_exec_genai_token_usage", token_rows, token_schema, partition_field="timestamp")
  load_table("department_directory", dept_rows, dept_schema)

  print(f"\nExact 500-seat demo dataset {PROJECT_ID}.{DEMO_DATASET} ready! (active pool={len(users)}, total directory={len(dept_rows)})")
  return 0


if __name__ == "__main__":
  sys.exit(main())
