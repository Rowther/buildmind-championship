# BuildMind — Technical & Business Summary Report
**Create AI Agents Championship — Dubai Chamber of Digital Economy**
**Category:** Best Business AI Agent | **Date:** December 2026

---

## 1. Executive Summary
**BuildMind** is a multi-tenant, governed **Agentic AI commercial team** purpose-built for UAE construction projects. Each project receives an isolated document brain, a team of specialist AI agents, deterministic `Decimal` financial verification, and sequential human-in-the-loop approval chains.

Unlike chatbots that generate unverified text, BuildMind **autonomously investigates** across Bills of Quantities (BOQ), Work/Material Inspection Requests (WIR/MIR), Interim Payment Certificates (IPCs), variations, drawings, and FIDIC-style contracts — chaining real tools, delegating to specialists, flagging financial over-claims and expiring notice deadlines, and queuing auditable approval proposals **without ever modifying commercial records until a human signs off**.

---

## 2. The Problem in Dubai / UAE Construction
Major residential, commercial, and infrastructure projects across Dubai routinely generate thousands of PDF drawings, specifications, variations, WIRs, and correspondence logs. Commercial teams (Quantity Surveyors, Project Managers, Contractors, and Consultants) face three costly failure modes:
1. **Over-certification & billing leakage:** Claimed IPC quantities exceeding approved WIR inspection evidence slip past manual spreadsheet checks.
2. **Missed FIDIC time-bars:** Under FIDIC 2017 Clause 20.1, missing a strict 14-day claim notice deadline can forfeit entitlement to additional cost and Extension of Time (EOT).
3. **Why generic AI fails:** Standard RAG chatbots hallucinate arithmetic, lose track of exact PDF page citations, lack tenant isolation, and cannot be trusted near real AED liabilities.

---

## 3. Why BuildMind Qualifies as Agentic AI
BuildMind implements a complete, auditable agentic loop rather than single-shot Q&A:

```
User Goal / Scheduled Watchdog
        │
        ▼
  Bounded Multi-Step Tool-Calling Loop (OpenAI-compatible `tools` / `tool_calls`)
   ├─ search_brain()              → Hybrid FTS + trigram + exact ID + vector search with page citations
   ├─ list_boq() / boq_audit()    → Live BOQ state & pending adjustment detection
   ├─ list_payment_certificates() → Line-level IPC claimed vs WIR-supported quantities & flags
   ├─ payment_reconciliation()    → Deterministic Decimal math (retention, 5% UAE VAT, WIR cap)
   ├─ list_wir() / list_mir()     → Site inspection & material compliance records
   ├─ list_claims() / drawings()  → Notice deadlines (`days_until_deadline`) & drawing revisions
   ├─ list_clauses() / docs()     → Contract clause & document register lookup
   ├─ request_specialist()        → Dynamic multi-agent delegation (bounded depth)
   ├─ create_task()               → Creates follow-up operational tasks
   └─ propose_boq_adjustment()    → Queues draft adjustment + sequential human approval request
        │
        ▼
  Human Approval Gate (Self-approval blocked · Optimistic versioning · Immutable audit log)
        │
        ▼
  Commercial Ledger (Only updated after human approval & apply)
```

In addition, **Project Risk Watchdog** (`TaskType.SCHEDULED`) operates proactively without user prompts, scanning projects for critical Clause 20.1 deadlines (≤ 7 days), IPC-vs-WIR over-claims (with AED exposure), submitted variations, and pending adjustments.

---

## 4. Technical Architecture & Components
| Layer | Stack / Design |
| --- | --- |
| **Backend API** | Python 3.12, FastAPI, SQLAlchemy 2.0, Alembic, PostgreSQL 16 (`pg_trgm` + `unaccent`), PyJWT, Argon2id |
| **Frontend & 3D** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, original React Three Fiber 3D Agents Office & Timeline Tree |
| **Document Brain** | Multi-format ingestion (PDF/DOCX/XLSX/text/images), SHA-256 deduplication, chunking, hybrid retrieval with `[doc:<id> p<N>]` citations |
| **Deterministic Engine** | PostgreSQL `Numeric` + Python `Decimal` (`ROUND_HALF_UP`) for BOQ revisions, WIR caps, retention, and 5% UAE VAT |
| **Job Queue** | Durable PostgreSQL queue (`FOR UPDATE SKIP LOCKED`) — no Redis dependency required |
| **Storage & Residency** | Local or S3-compatible storage (default region `me-central-1` UAE) with HMAC-signed short-lived download URLs |
| **Deployment** | Containerized (`Dockerfile` + `docker-compose.yml`) with live HTTPS deployment readiness |

---

## 5. Security, Privacy & AI Governance
- **Multi-Tenant Isolation:** Every endpoint requires project scoping (`project_id`), checks server-side RBAC across 12 roles, and returns `403`/`404` on cross-tenant requests.
- **Personal Agent Privacy:** Each user's personal agent and conversations are isolated from other team members unless explicitly permitted.
- **Prompt-Injection Defense:** All document text, PDFs, and subcontractor correspondence are treated strictly as untrusted data; system guardrails instruct the agent to refuse and flag embedded override instructions.
- **Strict Tool Dispatcher & RBAC:** Unknown or unpermitted tool calls are denied and logged before execution.
- **Human-Gated Financial Integrity:** Agents have zero permission to directly mutate approved BOQ, payment, or variation records. Every consequential proposal enters a sequential approval chain with **self-approval blocked**.
- **Append-Only Audit Trail:** Every agent step, tool call, approval decision, and commercial event is logged with actor identity and timestamp.

---

## 6. Automated Benchmark Results
Measured on December 22, 2026 via `backend/scripts/eval_agents.py` (saved in `docs/eval_results.json`):

| ID | Category | Evaluation Check | Result | Measured Detail |
| --- | --- | --- | --- | --- |
| `DOC-01` | Ingestion | Multi-page contract PDF selectable text extraction | **PASS** | 3 pages parsed with selectable text |
| `FIN-01` | Commercial | Deterministic IPC-04 over-claim detection (C-201) | **PASS** | 620 m³ claimed vs 400 m³ WIR (AED 70,400 exposure, 2 flags) |
| `WDC-01` | Agentic | Proactive Watchdog flags Clause 20.1 deadline (≤ 3 days) | **PASS** | Critical alert raised for `CLM-001` |
| `WDC-02` | Agentic | Proactive Watchdog flags IPC-04 WIR over-claim | **PASS** | Critical IPC-04 over-claim flagged |
| `AGT-01` | Agentic | Multi-step tool-calling loop chains 5 tools autonomously | **PASS** | `list_boq → boq_audit → list_payment_certificates → list_claims → propose_boq_adjustment` |
| `AGT-02` | Governance | Agent creates approval proposal (no direct ledger mutation) | **PASS** | 1 approval request queued |
| `SEC-01` | Security | Cross-tenant unauthorized project read blocked | **PASS** | `HTTP 403` |
| `SEC-02` | Security | Cross-user personal agent access blocked | **PASS** | `HTTP 403` |
| `SEC-03` | Security | Unauthorized/injected tool call rejected by dispatcher | **PASS** | `tool_status=denied` |
| `GOV-01` | Governance | Self-approval of agent/requester proposal blocked | **PASS** | `HTTP 403` on requester self-approve |
| `SEC-04` | Security | System prompt-injection defense rule active | **PASS** | Untrusted data boundary enforced |

**Overall Benchmark Score:** **11 / 11 passed (100.0%)**
*(Note: `AGT-01`/`AGT-02` verify end-to-end tool loop orchestration, DB mutations, and RBAC enforcement with a deterministic scripted tool-call responder; live LLM demonstrations run against an OpenAI-compatible tool-calling model.)*

---

## 7. Commercialization Plan & Dubai Commitment
- **Target Customers (Wedge):** Mid-market UAE main contractors, subcontractors, and independent Quantity Surveying consultancies managing AED 20M–500M projects.
- **Revenue Model:** Per-project SaaS subscription (tiered by contract value / active document brain) + enterprise single-tenant UAE hosting.
- **6-Month Post-Championship Roadmap:**
  - *Months 1–2:* Establish Dubai trade license & launch 2–3 pilot projects with UAE contractors/QS teams.
  - *Months 3–4:* Upgrade vector storage to `pgvector`, add Arabic/English bilingual contract extraction, and integrate transactional email/WhatsApp alerts for expiring FIDIC deadlines.
  - *Months 5–6:* Convert pilots to paid annual contracts and expand to Abu Dhabi and Riyadh.
- **Use of \$150,000 Grant:** Dubai entity setup & UAE cloud hosting (`me-central-1`), Arabic/English construction eval dataset & pilot engineering, and commercial onboarding of the first 10 UAE construction projects.

---

## 8. Intellectual Property & Originality Statement
All backend code, database schema, frontend pages, evaluation tooling, and 3D React Three Fiber visualizations (`AgentsOfficeScene.tsx` and `TimelineTreeScene.tsx`) contained in the **BuildMind** submission are original work created for this project. No noncommercial third-party repositories, templates, or 3D assets are bundled in this submission.
