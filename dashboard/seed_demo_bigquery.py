#!/usr/bin/env python3
"""Seed realistic 90-day enterprise Gemini Enterprise & NotebookLM telemetry into BigQuery.

Populates `${PROJECT_ID}.ge_demo_analytics` with the exact same schema as
`ge_transformed.ge_logs`, `nlm_transformed.nlm_logs`, and
`ge_transformed.v_exec_genai_token_usage` so the Executive Analytics UI can
query live BigQuery tables for both Enterprise Demo Mode and Live Project Mode.
"""

from __future__ import annotations

import datetime
import json
import os
import random
import sys
from typing import Any

from google.cloud import bigquery

PROJECT_ID = os.environ.get("PROJECT_ID", "").strip()
BQ_LOCATION = os.environ.get("BQ_LOCATION", "US").strip()
DEMO_DATASET = os.environ.get("DEMO_DATASET", "ge_demo_analytics").strip()
DAYS = int(os.environ.get("SEED_DAYS", "90"))

if not PROJECT_ID:
  sys.stderr.write("[Error] Export PROJECT_ID=<your-gcp-project-id> before running.\n")
  sys.exit(1)

DEPARTMENTS = [
    ("Engineering", 1450, 0.78),
    ("Enterprise Sales", 1100, 0.72),
    ("Finance & Risk", 750, 0.69),
    ("Legal & Compliance", 500, 0.61),
    ("Operations", 700, 0.44),
    ("HR & People", 500, 0.36),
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

DISLIKE_REASONS = [
    "INACCURATE",
    "OUTDATED_SOURCE",
    "INCOMPLETE",
    "SLOW_CONNECTOR",
    "MISSING_CITATION",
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


def build_users(rng: random.Random) -> list[dict[str, Any]]:
  """Generate a deterministic roster of 420 representative active users across 6 departments."""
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
  users: list[dict[str, Any]] = []
  uid = 1
  for dept, seats, target_rate in DEPARTMENTS:
    # Represent ~10% sampled active user roster scaled to the 5,000-seat directory
    dept_users = max(25, int(seats * target_rate * 0.14))
    for _ in range(dept_users):
      f = firsts[uid % len(firsts)]
      l = lasts[(uid * 7) % len(lasts)]
      email = f"{f}.{l}{uid}@enterprise-demo.example"
      # Power (15%), Regular (45%), Light (40%)
      roll = rng.random()
      tier = "power" if roll < 0.15 else ("regular" if roll < 0.60 else "light")
      weight = 6.0 if tier == "power" else (2.4 if tier == "regular" else 0.7)
      users.append({
          "user_email": email,
          "department": dept,
          "tier": tier,
          "weight": weight,
      })
      uid += 1
  return users


def weighted_choice(rng: random.Random, items: list[Any], weights: list[float]) -> Any:
  return rng.choices(items, weights=weights, k=1)[0]


def main() -> int:
  rng = random.Random(20261204)
  client = bigquery.Client(project=PROJECT_ID)

  ds_ref = bigquery.Dataset(f"{PROJECT_ID}.{DEMO_DATASET}")
  ds_ref.location = BQ_LOCATION
  ds_ref.description = "Realistic 90-day Gemini Enterprise & NotebookLM benchmark telemetry for Executive Analytics UI"
  client.create_dataset(ds_ref, exists_ok=True)

  users = build_users(rng)
  user_weights = [u["weight"] for u in users]
  agent_weights = [a[6] for a in AGENTS]

  now = datetime.datetime.now(datetime.timezone.utc).replace(minute=0, second=0, microsecond=0)
  ge_rows: list[dict[str, Any]] = []
  nlm_rows: list[dict[str, Any]] = []
  token_rows: list[dict[str, Any]] = []

  methods_pool = [
      ("StreamAssist", 44.0),
      ("Search", 23.0),
      ("AnswerQuery", 11.0),
      ("WriteUserEvent", 11.5),
      ("GenerateGroundedContent", 4.0),
      ("AddContextFile", 1.6),
      ("UploadSessionFile", 1.2),
      ("CreateAgent", 0.7),
      ("UpdateAgent", 0.7),
      ("DeleteAgent", 0.3),
      ("CoscientistRunCompletion", 1.1),
      ("SetIamPolicy", 0.4),
      ("UpdateDataConnector", 0.3),
      ("UpdateEngine", 0.2),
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
    weekday = day_dt.weekday()  # 0=Mon..6=Sun
    # Gradual 90-day adoption growth curve + realistic weekday/weekend cadence
    growth = 0.52 + 0.48 * ((DAYS - day_offset) / DAYS)
    weekend_factor = 0.28 if weekday >= 5 else 1.0
    daily_ge_count = max(14, int(rng.gauss(76 * growth * weekend_factor, 7)))
    daily_nlm_count = max(5, int(rng.gauss(22 * growth * weekend_factor, 3)))

    for idx in range(daily_ge_count):
      u = weighted_choice(rng, users, user_weights)
      method = weighted_choice(rng, m_names, m_weights)
      engine_id = weighted_choice(rng, engines, engine_weights)
      ts = day_dt - datetime.timedelta(
          hours=rng.randint(0, 14),
          minutes=rng.randint(0, 59),
          seconds=rng.randint(0, 59),
      )
      sess_id = f"sess-{day_dt.strftime('%Y%m%d')}-{u['department'][:3].lower()}-{rng.randint(1000, 9999)}"
      ans_id = f"ans-{rng.randint(100000, 999999)}"
      attr_tok = f"attr_{rng.randint(10000000, 99999999)}"

      agent = weighted_choice(rng, AGENTS, agent_weights)
      agent_id, agent_name, agent_kind, is_core, model_used, model_mode, _ = agent
      req_model = model_used if model_mode == "MODEL_SELECTION_MODE_EXPLICIT" else None

      query = rng.choice(SAMPLE_QUERIES)
      reply = f"Grounded enterprise response synthesized from internal data stores for: {query[:68]}..."
      answer_state = "SUCCEEDED"
      skipped_reasons = None
      event_type = None
      feedback_type = None
      feedback_comment = None
      ignore_jb = False
      ignore_adv = False
      grounding_refs = rng.randint(2, 8)
      cs_in = None
      cs_out = None
      cs_dur = None

      if method in ("StreamAssist", "Assist", "AnswerQuery", "GenerateGroundedContent"):
        if rng.random() < 0.082:
          answer_state = "SKIPPED"
          reason = rng.choice(SKIPPED_REASONS)
          skipped_reasons = json.dumps([reason])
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
        # Emit correlated OTel GenAI token record for assistant calls
        in_tok = rng.randint(1800, 14500) if agent_id != "deep_research" else rng.randint(12000, 48000)
        out_tok = rng.randint(240, 1900) if agent_id != "deep_research" else rng.randint(1800, 6500)
        cache_tok = int(in_tok * rng.uniform(0.15, 0.55))
        token_rows.append({
            "timestamp": ts.isoformat(),
            "activity_date": ts.date().isoformat(),
            "agent_name": agent_name,
            "conversation_id": sess_id,
            "invocation_id": f"inv-{rng.randint(100000, 999999)}",
            "user_id": u["user_email"],
            "input_tokens": in_tok,
            "output_tokens": out_tok,
            "cache_read_input_tokens": cache_tok,
            "finish_reasons": json.dumps(["stop"]),
        })
      elif method == "Search":
        agent_id = None
        agent_name = None
        agent_kind = None
        is_core = None
        model_used = None
        model_mode = None
        reply = None
        answer_state = None
        grounding_refs = rng.randint(3, 10)
      elif method == "WriteUserEvent":
        agent_id = agent[0]
        agent_name = agent[1]
        model_used = None
        model_mode = None
        reply = None
        answer_state = None
        grounding_refs = 0
        if rng.random() < 0.72:
          event_type = "add-feedback"
          is_pos = rng.random() < 0.84
          feedback_type = "FEEDBACK_TYPE_POSITIVE" if is_pos else "FEEDBACK_TYPE_NEGATIVE"
          if not is_pos:
            reason = rng.choice(DISLIKE_REASONS)
            feedback_comment = f"[{reason}] Expected fresher source citation from internal datastore."
            if reason in ("OUTDATED_SOURCE", "MISSING_CITATION"):
              query = rng.choice(UNANSWERED_QUERIES)
          else:
            feedback_comment = "Accurate executive summary with direct document links." if rng.random() < 0.35 else None
        else:
          event_type = rng.choice(["search", "view-item", "click"])
      elif method == "CoscientistRunCompletion":
        agent_id = "coscientist"
        agent_name = "AI Co-Scientist"
        agent_kind = "MANAGED_AGENT"
        is_core = False
        model_used = "gemini-4-carbon"
        model_mode = "MODEL_SELECTION_MODE_AUTO"
        cs_in = rng.randint(85000, 420000)
        cs_out = rng.randint(14000, 68000)
        cs_dur = f"{rng.randint(180, 1450)}s"
        query = "Multi-hypothesis research synthesis run"
        reply = "Co-Scientist hypothesis evaluation completed."
        grounding_refs = rng.randint(6, 18)
      elif method in ("SetIamPolicy", "UpdateEngine", "UpdateDataConnector", "CreateAgent", "UpdateAgent", "DeleteAgent"):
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

      req_obj = {
          "engine": engine_id,
          "department": u["department"],
          "query": {"text": query},
      }
      if event_type:
        req_obj["userEvent"] = {
            "eventType": event_type,
            "feedback": {"feedbackType": feedback_type, "comment": feedback_comment},
        }
      resp_obj = {
          "answerState": answer_state,
          "agentInfo": {"agent": agent_id, "displayName": agent_name, "agentKind": agent_kind},
          "modelInfo": {"model": model_used, "requestedModel": req_model, "modelSelectionMode": model_mode},
      }

      ge_rows.append({
          "request": json.dumps(req_obj),
          "response": json.dumps(resp_obj),
          "serviceLabel": "GEMINI_ENTERPRISE",
          "methodName": method,
          "userIamPrincipal": u["user_email"],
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
          "model_used": model_used,
          "requested_model": req_model,
          "model_selection_mode": model_mode,
          "answer_state": answer_state,
          "skipped_reasons": skipped_reasons,
          "event_type": event_type,
          "feedback_type": feedback_type,
          "feedback_comment": feedback_comment,
          "ignore_jailbreaking_flag": ignore_jb,
          "ignore_adversarial_flag": ignore_adv,
          "grounding_reference_count": grounding_refs,
          "coscientist_input_tokens": cs_in,
          "coscientist_output_tokens": cs_out,
          "coscientist_duration": cs_dur,
          "timestamp": ts.isoformat(),
      })

    for _ in range(daily_nlm_count):
      u = weighted_choice(rng, users, user_weights)
      nm = weighted_choice(rng, nm_names, nm_weights)
      nb_id, nb_title = rng.choice(NLM_NOTEBOOKS)
      ts = day_dt - datetime.timedelta(
          hours=rng.randint(0, 14),
          minutes=rng.randint(0, 59),
          seconds=rng.randint(0, 59),
      )
      nq = rng.choice(NLM_QUERIES) if nm in ("GenerateFreeFormStreamed", "InteractSources") else f"{nm}: {nb_title}"
      nr = f"NotebookLM synthesis grounded across enterprise sources in '{nb_title}'." if nm in ("GenerateFreeFormStreamed", "InteractSources") else None
      cites = rng.randint(2, 9) if nm in ("GenerateFreeFormStreamed", "InteractSources") else 0
      empty_reason = "NO_MATCHING_SOURCE" if (nm == "GenerateFreeFormStreamed" and rng.random() < 0.04) else None

      nlm_rows.append({
          "request": json.dumps({"notebook": nb_id, "department": u["department"], "userQuery": nq}),
          "response": json.dumps({"title": nb_title, "citations": cites}),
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
          "timestamp": ts.isoformat(),
      })

  # Department directory table (for enterprise seat utilization & license reclamation joins!)
  dept_rows = []
  for dept, seats, _ in DEPARTMENTS:
    dept_users = [u for u in users if u["department"] == dept]
    for u in dept_users:
      dept_rows.append({
          "userIamPrincipal": u["user_email"],
          "department": dept,
          "allocated_dept_seats": seats,
          "engagement_cohort": u["tier"],
      })

  def load_table(table_name: str, rows: list[dict[str, Any]], schema: list[bigquery.SchemaField], partition_field: str | None = None) -> None:
    table_id = f"{PROJECT_ID}.{DEMO_DATASET}.{table_name}"
    job_config = bigquery.LoadJobConfig(
        schema=schema,
        write_disposition=bigquery.WriteDisposition.WRITE_TRUNCATE,
        source_format=bigquery.SourceFormat.NEWLINE_DELIMITED_JSON,
    )
    if partition_field:
      job_config.time_partitioning = bigquery.TimePartitioning(field=partition_field)
    job_config.labels = {"datacloud": "antigravity"}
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
      bigquery.SchemaField("model_used", "STRING"),
      bigquery.SchemaField("requested_model", "STRING"),
      bigquery.SchemaField("model_selection_mode", "STRING"),
      bigquery.SchemaField("answer_state", "STRING"),
      bigquery.SchemaField("skipped_reasons", "JSON"),
      bigquery.SchemaField("event_type", "STRING"),
      bigquery.SchemaField("feedback_type", "STRING"),
      bigquery.SchemaField("feedback_comment", "STRING"),
      bigquery.SchemaField("ignore_jailbreaking_flag", "BOOL"),
      bigquery.SchemaField("ignore_adversarial_flag", "BOOL"),
      bigquery.SchemaField("grounding_reference_count", "INT64"),
      bigquery.SchemaField("coscientist_input_tokens", "INT64"),
      bigquery.SchemaField("coscientist_output_tokens", "INT64"),
      bigquery.SchemaField("coscientist_duration", "STRING"),
      bigquery.SchemaField("timestamp", "TIMESTAMP"),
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
      bigquery.SchemaField("timestamp", "TIMESTAMP"),
  ]
  token_schema = [
      bigquery.SchemaField("timestamp", "TIMESTAMP"),
      bigquery.SchemaField("activity_date", "DATE"),
      bigquery.SchemaField("agent_name", "STRING"),
      bigquery.SchemaField("conversation_id", "STRING"),
      bigquery.SchemaField("invocation_id", "STRING"),
      bigquery.SchemaField("user_id", "STRING"),
      bigquery.SchemaField("input_tokens", "INT64"),
      bigquery.SchemaField("output_tokens", "INT64"),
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

  print(f"\nDemo dataset {PROJECT_ID}.{DEMO_DATASET} ready for Executive Analytics UI!")
  return 0


if __name__ == "__main__":
  sys.exit(main())
