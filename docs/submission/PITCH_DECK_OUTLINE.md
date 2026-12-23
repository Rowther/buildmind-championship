# BuildMind — 12-Slide Pitch Deck Outline (English)

Drop directly into PowerPoint, Canva, Google Slides, or Figma. Keep every slide visual, uncluttered, and high-contrast.

---

## Slide 1 — Title
- **Headline:** **BuildMind**
- **Tagline:** Autonomous AI Commercial Team for UAE Construction
- **Subline:** Create AI Agents Championship · Best Business AI Agent · Dubai, UAE
- **Visual:** Clean screenshot of the 3D Agents Office (`/office`).

## Slide 2 — The Problem (UAE Construction)
- **Headline:** Billions of AED Leak Between Site Records and Payment Certificates
- **3 Bullet Facts:**
  - Commercial teams manually reconcile IPCs, BOQs, WIRs, variations, and thousands of PDF pages.
  - Over-claims sneak through when site inspections don't match billed quantities.
  - Under **FIDIC 2017 Clause 20.1**, missing a **14-day claim notice** can forfeit entitlement entirely.
- **Speaker Note:** Anchor in Dubai's construction boom — every AED 185M tower faces dozens of IPCs, hundreds of WIRs, and high-stakes dispute exposure.

## Slide 3 — Why Generic AI / Chatbots Fail Here
- **Headline:** Chatbots Can't Audit a Tower
- **Comparison Table:**
  - *Generic Chatbot:* Hallucinates quantities · No page citations · No financial guardrails · Can't take structured actions.
  - *BuildMind:* Deterministic `Decimal` math · Exact `[doc:<id> p<N>]` citations · Multi-step tool calling · Human-gated approvals.

## Slide 4 — The Solution: BuildMind
- **Headline:** An Autonomous AI Team — With Human Control Built In
- **3 Pillars:**
  1. **Isolated Project Brain:** Hybrid search (FTS + trigram + exact IDs + vectors) across PDFs, DOCX, XLSX.
  2. **Specialist Agent Team:** Personal agent + Payment Auditor, Claims Analyst, BOQ Reconciliation, Contract Analyst, Document Controller.
  3. **Governance Gate:** Agents *investigate and propose*; humans *approve* before any financial record moves.

## Slide 5 — True Agentic Architecture
- **Headline:** Goal → Plan → Chain Tools → Propose → Human Sign-Off
- **Visual:** Architecture diagram showing:
  - Input: User Goal *or* Proactive Risk Watchdog (`TaskType.SCHEDULED`)
  - Bounded Tool-Calling Loop (up to 8 steps): `search_brain` · `list_boq` · `boq_audit` · `list_payment_certificates` · `payment_reconciliation` · `list_wir` · `list_claims` · `request_specialist` · `propose_boq_adjustment` · `create_task`
  - Output: Cited report + immutable execution trace + pending Approval Request.

## Slide 6 — Hero Case Study: Marina Heights Tower (AED 185M)
- **Headline:** One Prompt Caught an AED 70,400 Over-Claim & a 3-Day Deadline
- **Visual:** Screenshot of the `/agents` screen showing expanded **Agent execution trace** + **Review approval →** badge.
- **Highlights:**
  - `IPC-04` claimed **620 m³** of C40/20 concrete; approved `WIR-001` covers **400 m³** → **220 m³ / AED 70,400 over-claim flagged**.
  - `CLM-001` flagged **3 days** before the FIDIC Clause 20.1 notice bar.
  - Subcontractor backup PDF containing a **prompt-injection attack** refused and flagged.

## Slide 7 — Product Experience (Original 3D Workspace)
- **Headline:** Visual Command Floor for Multi-Agent Operations
- **Visual:** Side-by-side screenshots of `/office` (3D Agents Office with live auto-refresh), `/timeline` (3D binary project event tree), and `/approvals` (sequential approval queue).

## Slide 8 — Enterprise Security & UAE Readiness
- **Headline:** Safe Enough for Real Money and Regulated Clients
- **Grid of 4 Controls:**
  - **Multi-Tenant Isolation:** 12-role RBAC checked server-side on every endpoint (`HTTP 403` cross-tenant).
  - **Prompt-Injection Defense:** Documents explicitly isolated as untrusted data; unauthorized tool calls denied.
  - **Self-Approval Prevention:** Requesters and agents cannot approve their own proposals (`HTTP 403`).
  - **UAE Data Residency:** Dockerized + S3 `me-central-1` ready; HMAC-signed short-lived downloads.

## Slide 9 — Automated Benchmark Results
- **Headline:** 11 / 11 Automated Checks Passed (100%)
- **Visual:** Clean bar/badge summary from `docs/eval_results.json`:
  - Ingestion: Multi-page PDF selectable text extraction (`PASS`)
  - Commercial Math: IPC-04 220 m³ / AED 70,400 over-claim caught (`PASS`)
  - Agentic Loop: 5-tool autonomous chain + Proactive Watchdog (`PASS`)
  - Security & Governance: Cross-tenant block, agent privacy, denied tool call, self-approval block (`PASS`)
- *Small footnote:* Orchestration benchmark uses deterministic tool-call simulation; live demos run on OpenAI-compatible tool-calling LLMs.

## Slide 10 — Market & Business Model
- **Headline:** High-Retention B2B SaaS Built for the GCC
- **Wedge:** Mid-market UAE contractors, subcontractors & QS consultancies (AED 20M–500M projects).
- **Pricing (Proposed):**
  - *Project Tier:* Per active project / month (unlimited team RBAC + document brain + agents).
  - *Enterprise / Private UAE Hosting:* Annual contract with `me-central-1` dedicated isolation.
- **Expansion:** Dubai → Abu Dhabi → Riyadh / GCC mega-projects.

## Slide 11 — Validation & 6-Month Roadmap
- **Headline:** From Championship MVP to Live Dubai Pilots
- **Validation Box:** *(Insert 2–3 quotes or pilot interest from your Dubai QS/PM outreach here!)*
- **Timeline:**
  - *M1–M2:* Establish Dubai trade license + onboard 2–3 pilot projects.
  - *M3–M4:* `pgvector` scale upgrade, Arabic/English contract extraction, email/WhatsApp deadline alerts.
  - *M5–M6:* Convert pilots to paid subscriptions + scale to 10 active UAE projects.

## Slide 12 — Founder & Grant Plan
- **Headline:** Accelerating BuildMind in Dubai with the \$150,000 Grant
- **Allocation:**
  - **Dubai Setup & UAE Infrastructure:** Trade license, compliance, `me-central-1` hosting.
  - **Product & Bilingual AI:** Arabic/English construction eval suite, OCR/drawing diffing, ERP integrations.
  - **Go-to-Market:** Live pilots with Dubai contractors & QS consultancies.
- **Contact:** `[Your Name]` · `[Email]` · Live Demo URL: `[HTTPS URL]`
