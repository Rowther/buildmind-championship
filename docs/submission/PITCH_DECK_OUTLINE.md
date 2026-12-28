# BuildMind — Official 12-Slide Pitch Deck Outline (English)

Aligned **1-to-1** with the official *Create AI Agents Championship* mapping: **“From your canvas to your pitch deck.”**
Delivered as editable PowerPoint (`BuildMind_Pitch_Deck_Final.pptx`) and print-ready PDF (`BuildMind_Pitch_Deck_Final.pdf`), using **100% real product screenshots** and transparent evidence labeling.

---

## Slide 1 — Solution & Agent Card *(Overview)*
- **Headline:** **BuildMind** — The Human-Gated, Autonomous AI Commercial Office
- **Subline:** Purpose-built for UAE Construction · Re-roleable for Law, Audit, Compliance & Gov
- **Agent Card Snapshot:** Lead Commercial Agent v1.0 · `gemini-helium` + `gemini-embedding-001` · Level 3 bounded autonomy · **20 typed tools** · Zero direct ledger writes · Self-approval blocked (`HTTP 403`)
- **Visual:** Real WebGL 3D Agents Office (`/office`).

## Slide 2 — Problem & Current Solutions *(Canvas 1 & 4)*
- **Headline:** Billions Leak Between Thousands of PDFs and Human Sign-Off
- **3 Real Costs:**
  - **IPC over-certification:** `IPC-04` claimed **620 m³** vs. **400 m³** approved `WIR-001` — **`AED 70,400` unsupported** on one line inside an **`AED 30.71M` BOQ package**.
  - **FIDIC time-bars:** **FIDIC 2017 Sub-Clause 20.2.1** — 28-day standard Notice of Claim bar (often tightened to **14 days** in UAE Particular Conditions); upheld in DIFC Court of Appeal (*Panther v. MESC*).
  - **Margin squeeze:** **~8% UAE tender price inflation** projected in 2026 (*JLL*).
- **Why Current Solutions Fail:** Manual Excel/PDF folders (slow, zero radar) · Enterprise CDEs like Aconex/Procore (heavy admin, passive storage) · Generic LLMs (hallucinate math, drop citations, vulnerable to PDF prompt injection, no approval gate).

## Slide 3 — Persona, Audience & Market *(Canvas 2, 3 & 5)*
- **Headline:** A \$127B–\$134B UAE Construction Engine — Half in Dubai
- **ICP:** Champion = **Senior QS / Commercial Manager**; Buyer = **MD / Commercial Director** (30–350 staff, 3–15 active projects worth `AED 20M–500M`, FIDIC contracts, Excel + PDF workflows).
- **Target Audience:** Phase 1 = Dubai/UAE mid-market main contractors, subcontractors & QS consultancies; Phase 2 = Law firms, Audit/Finance, Healthcare Compliance & Procurement.
- **Market Opportunity (Cited):**
  - **\$127B–\$134B** active UAE construction output, **~4.6%–5.8% CAGR** (*Mordor Intelligence / Ken Research / IMARC*); **\$1T+** broader pipeline (*Ventures Onsite*).
  - **47%–50%** of output in **Dubai** (*Ken Research / Arabian Business*).
  - **Modeled Bottom-Up Wedge:** ~1,500–2,500 active mid-market UAE projects → **20 projects = `AED 1.42M ARR`** · **100 projects = `AED 7.08M ARR`** (`AED 5,900/mo` blended, explicitly modeled).

## Slide 4 — Agent Card: Architecture & 20 Typed Tools *(Canvas 7, Part 1)*
- **Headline:** Official Agent Card — Bounded Autonomy, Not a Chatbot
- **Visual:** Unclipped **14-tool live `gemini-helium` execution trace** (`/agents`).
- **Core Spec:**
  - **Models:** `gemini-helium` (OpenAI-compatible tool-calling + retry/fallback) · `gemini-embedding-001` hybrid with Postgres FTS + `pg_trgm` + exact IDs.
  - **Autonomy:** **Level 3** — investigates, delegates, spawns temp sub-agents, drafts notices, raises security alerts, queues approval proposals (**zero direct approved-ledger writes**).
  - **Triggers & Bounds:** Goal prompt / Proactive Watchdog / Document & IPC event hooks · Max **8 lead steps**, **4 specialist steps**, delegation depth **1**, **2 temp sub-agents/mission**.
  - **20 Typed Tools:** `search_brain`, `list_documents`, `project_summary`, `list_boq`, `boq_audit`, `list_wir`, `list_mir`, `list_variations`, `list_claims`, `list_drawings`, `list_clauses`, `list_payment_certificates`, `payment_reconciliation`, `propose_boq_adjustment`, `create_task`, `request_specialist`, `list_past_missions`, `spawn_temp_agent`, `draft_correspondence`, `raise_security_alert`.

## Slide 5 — Agent Card: Safety, Oversight & Residency *(Canvas 7, Part 2)*
- **Headline:** Hard Boundaries Built Into Code — Safe Near Real Money
- **Visual:** Real `VO-002` **SECURITY ALERT** + Approvals Queue (`Admin review`, `HTTP 403` self-approval block).
- **4 Non-Negotiable Safeguards:**
  1. **Prompt-Injection Defense:** Untrusted document isolation — hidden PDF override refused, quarantined, and alerted.
  2. **12-Role Server-Side RBAC:** Cross-tenant & private-agent reads return `HTTP 403`; unpermitted tool calls denied pre-execution.
  3. **Sequential Human Approval Gate:** Self-approval blocked (`HTTP 403`), optimistic record versioning, append-only `AuditLog`.
  4. **Fallback & UAE Residency:** Extractive citation fallback, durable Postgres queue (`FOR UPDATE SKIP LOCKED`), Docker + S3 `me-central-1` (UAE) with HMAC-signed URLs.

## Slide 6 — Your Tests & Evidence: Live Product Proof *(Canvas 13, Part 1)*
- **Headline:** Marina Heights Tower (`AED 30.71M` BOQ): 3 Real Catches in One Run
- **Visual:** Supervisor Desk (`WAITING APPROVAL`, `CLM-001 3D`) + `IPC-04` printable certificate modal + Draft Memo.
- **Verified Live:**
  - `IPC-04` over-claim caught: **620 m³ vs. 400 m³ `WIR-001`** = **`AED 70,400` unsupported** (`AED 4.46M` certified prior IPCs, exact `Decimal` retention & 5% UAE VAT).
  - `CLM-001` flagged **3 days** before `2026-12-29` FIDIC notice bar (consistent across DB, Watchdog & Missions).
  - `VO-002` backup PDF prompt injection blocked & alerted (`C-201` BOQ untouched).

## Slide 7 — Your Tests & Evidence: Benchmarks & Honest Audit *(Canvas 13, Part 2)*
- **Headline:** Verified Engineering Proof — With Zero Inflated Claims
- **Automated Verification Table:**
  - **11 / 11** automated checks passed (`docs/eval_results.json`): `DOC-01`, `FIN-01`, `WDC-01/02`, `AGT-01/02`, `SEC-01/02/03/04`, `GOV-01`.
  - **39 / 39** backend `pytest` tests passed · **20 / 20** Next.js production routes built cleanly · Real AMD Radeon GPU `30 fps` WebGL 3D.
  - *Transparency note:* CI orchestration evals (`AGT-01/02`) use deterministic tool-call simulation; live demos run on `gemini-helium`.
- **Honest Evidence Audit:** Live/verified = Product, Agent Loop, Tests & Security · Cited = Market & Competitors · Modeled = Pricing/COGS · **Open Gap = 0 paying pilots / 0 LOIs today (pre-pilot).**

## Slide 8 — Competitors & Differentiators *(Canvas 8 & 12)*
- **Headline:** Why Incumbents Leave an Autonomous Auditing Gap — & Beyond Construction
- **Competitor Matrix:** Procore (US AIA-centric, field-first) · Oracle Aconex (mega-project mail audit, admin drag) · Autodesk ACC (BIM/CDE, custom FIDIC needed) · Xpedeon/ERPs (passive ledger entry) · Generic LLMs (unsafe math, no citations/RBAC/gate) vs. **BuildMind** (deterministic `Decimal` + **20-tool** loop + injection defense + `403` gate; candid gap: pre-pilot, no ERP links yet).
- **Re-Roleable Differentiator:** Same engine serves **Law firms** (thousands of contract pages, partner sign-off), **Audit & Finance**, **Healthcare Compliance**, and **Procurement/Gov** via in-app agent role configuration.

## Slide 9 — Commercial & Operational Model *(Canvas 9 & 10)*
- **Headline:** ~89%–94% Modeled Gross Margin · 1 Catch Covers ~9 Months
- **Proposed Pricing *(to validate in pilots)*:**
  - **Starter:** `AED 4,900/project/mo` (`≤ AED 75M`, unlimited 12-role seats, Brain, Watchdog & approvals).
  - **Pro:** `AED 7,900/project/mo` (`AED 75M–500M`, temp sub-agents, draft memos, XLSX/CSV/PDF exports).
  - **Enterprise / UAE:** From `AED 18,000/mo` annual (dedicated `me-central-1`, Law/Audit role packs).
- **Modeled Pro COGS:** AI APIs `~AED 180–420` + cloud `~AED 260–400` = **`AED 440–820/mo`** → **`~89%–94%` modeled GM**. Catching **1× `AED 70,400` over-claim** covers **~9 months of Pro**.
- **Operational Model:** FastAPI + Postgres 16 + Next.js 15 + React Three Fiber + Docker Compose; **48h pilot-assisted onboarding** (BOQ, contract PDF, approval roles — not naive self-serve).

## Slide 10 — Go-to-Market Plan *(Canvas 11)*
- **Headline:** Pilot-Led Dubai Launch → Bilingual AI → GCC Scale
- **Visual:** 3D Project Causal Timeline Tree (`/timeline`).
- **3 Phases:**
  - **M1–M2 (Dubai Wedge):** Establish Dubai trade license, deploy sovereign UAE HTTPS URL, onboard **2–3 mid-market contractor/QS pilot projects** (60 days free/discounted for anonymized savings data).
  - **M3–M4 (Convert & Deepen):** Convert pilots to paid subscriptions, upgrade to `pgvector`, add **Arabic/English bilingual extraction** & WhatsApp/email deadline alerts.
  - **M5–M6 (Scale & Horizontal):** **10 active UAE organizations**, launch **Law Firm & Audit role packs**, expand to Abu Dhabi & Riyadh.

## Slide 11 — Next Steps & $150,000 Grant Plan *(Canvas 14, Part 1)*
- **Headline:** Immediate Priorities & How the \$150,000 Grant Accelerates Dubai Launch
- **Immediate Pre-Pilot Actions (Jan–Feb 2027):** Public `me-central-1` HTTPS deployment, Docker Compose runtime check, 2–3 QS discovery interviews & signed pilot LOIs, live-LLM regression suite.
- **Grant Allocation:**
  - **Dubai Entity & Sovereign Cloud:** Trade license, compliance & `me-central-1` infrastructure.
  - **Product & Bilingual AI:** Arabic/English contract extraction, `pgvector`, ERP connectors, Law/Audit templates.
  - **Pilot GTM & First 10 Teams:** Hands-on QS onboarding & verified Dubai case studies.

## Slide 12 — The Team & Closing *(Canvas 14, Part 2)*
- **Headline:** Built End-to-End for Dubai — Open to Inspect Today
- **Founder & Build:** Solo builder (25) — architected and shipped full-stack FastAPI, PostgreSQL 16, Next.js 15, original React Three Fiber 3D workspace, **20-tool** `gemini-helium` agent engine, and `11/11` eval harness.
- **Post-Grant Hiring Plan (6 Months):** 1 full-stack/AI engineer (Arabic/English + `pgvector`) · 1 UAE commercial/QS advisor (pilot onboarding) · founder-led GTM.
- **Links & CTA:** `https://github.com/Rowther/buildmind-championship` · Live Demo / Contact: `[Insert Email / URL]`
