# BuildMind — Official AI Agents Business Canvas
**Create AI Agents Championship — Dubai Chamber of Digital Economy**
**Track:** Best Business AI Agent | **Date:** December 28, 2026 | **Repo:** `https://github.com/Rowther/buildmind-championship`

> This canvas maps **BuildMind** directly to every box of the official *AI Agents Business Canvas* and separates **Verified Proof** (built & tested in repo) from **Modeled Assumptions** (pricing/unit economics) and **Pending External Validation** (live pilots/LOIs).

---

## 1. Problem *(Session 1)*
UAE construction projects lose real cash and contractual entitlement inside thousands of fragmented PDFs, spreadsheets, and email chains:
- **IPC over-certification & billing leakage:** Claimed Interim Payment Certificate (IPC) quantities exceed approved Work Inspection Requests (WIRs). In our Marina Heights Tower benchmark (`AED 30.71M` BOQ package), **one line item (`C-201`) claimed 620 m³ vs. 400 m³ approved** — **`AED 70,400` in unsupported billing**.
- **Contractual time-bar forfeiture:** Under **FIDIC 2017 Sub-Clause 20.2.1** (28-day standard Notice of Claim time-bar, often tightened to **14 days** in UAE Particular Conditions), missing a notice deadline can permanently extinguish recovery rights (*upheld in DIFC Court of Appeal, Panther v. MESC*).
- **Margin squeeze:** With UAE tender price inflation projected at **~8% in 2026** (*JLL*), mid-market contractors cannot absorb manual audit errors or forfeited claims.
- **Why generic AI doesn't solve it:** Chatbots hallucinate arithmetic, drop page citations, fall for hidden prompt-injection instructions inside external PDFs, and have zero governance gate blocking unapproved ledger writes.

## 2. Ideal Customer Persona (ICP) *(Session 1)*
- **Primary Champion / Daily User:** **Senior Quantity Surveyor (QS) / Commercial Manager** at a UAE mid-market main contractor or independent QS consultancy.
- **Economic Buyer:** **Managing Director / Commercial Director / Head of Projects**.
- **Company Profile:** 30–350 employees, managing 3–15 active projects valued **`AED 20M–500M`**, using FIDIC Red/Yellow Book contracts, drowning in Excel BOQs, PDF IPCs, WIR/MIR scans, and correspondence logs — without a 20-person enterprise Aconex admin team.

## 3. Target Audience *(Session 1)*
- **Launch Beachhead (Phase 1 — Dubai & UAE):** Mid-market UAE main contractors, MEP/facade subcontractors, and independent QS consultancies delivering residential towers, commercial builds, and fit-out packages.
- **Secondary Horizontal Expansion (Phase 2 — Same Engine, Re-Roled Agents):** Any document-heavy, regulated organization requiring exact page citations and human sign-off — **Law firms** (thousands of contract pages daily, client-matter isolation, partner approval), **Audit & Finance** (invoice vs. policy reconciliation), **Healthcare/Compliance**, and **Procurement/Government** (tender evaluation).

## 4. Current Solutions *(Session 1)*
- **Manual Excel + PDF folders:** Most common for AED 20M–500M teams. Error-prone, slow month-end IPC cycles, zero proactive deadline radar.
- **Enterprise CDEs (Oracle Aconex, Procore, Autodesk Construction Cloud):** Strong document storage/field tracking, but high cost/admin burden and not built around autonomous, multi-step commercial auditing with exact WIR-to-IPC math.
- **Generic AI Chatbots (ChatGPT / Copilot / basic RAG):** Unreliable arithmetic, weak auditability, no sequential approval chains, and vulnerable to indirect prompt injection inside vendor PDFs.

## 5. Market Opportunity *(Sessions 1 & 5)*
- **UAE Construction Output:** **$127B–$134B** active market value, growing **~4.6%–5.8% CAGR** (*Mordor Intelligence / Ken Research / IMARC*); broader project pipeline exceeds **$1T** (*Ventures Onsite*).
- **Dubai Concentration:** Dubai alone accounts for **~47%–50%** of total UAE construction output (*Ken Research / Arabian Business*), anchored by the Dubai 2040 Urban Master Plan.
- **Serviceable Wedge (Bottom-Up, Modeled):** Targeting **~1,500–2,500 active mid-market UAE commercial/residential projects** (`AED 20M–500M`). At **`AED 5,900/project/month` blended**, even **1% penetration (~20 projects)** = **`AED 1.42M ARR`**; **5% penetration (~100 projects)** = **`AED 7.08M ARR`**. *(Assumptions explicitly marked as modeled; exact count to be refined during pilot discovery.)*

## 6. Solution *(Sessions 2 & 3)*
**BuildMind** is a multi-tenant, **human-gated autonomous AI commercial office** — combining:
1. **Isolated Project Brain:** Multi-format ingestion (PDF/DOCX/XLSX/text/images), SHA-256 deduplication, hybrid search (FTS + trigram + exact IDs + `gemini-embedding-001` vectors) returning clickable `[doc:<id> p<N>]` citations.
2. **Deterministic Commercial Engine:** Exact Python `Decimal` / PostgreSQL `Numeric` math for BOQ revisions, WIR caps, retention, advance recovery, and 5% UAE VAT — zero LLM arithmetic guesswork.
3. **Autonomous Multi-Agent Team:** Lead Personal Agent + 6 permanent specialists + dynamically spawned temporary sub-agents (max 2/mission, auto-retired) + proactive Risk Watchdog + persistent mission memory.
4. **Sequential Human Approval Gate:** Agents investigate, draft memos, and queue proposals — **never modifying approved records until authorized humans approve**.
5. **Configurable 3D Command Floor:** Real-time WebGL 3D Agents Office & 3D Causal Event Timeline; users rename, re-prompt, and re-tool agents in-app for any industry workflow.

## 7. Official Agent Card *(Sessions 2–4)*
| Field | Specification |
| --- | --- |
| **Agent Name & Version** | BuildMind Lead Commercial Agent v1.0 (+ 6 specialists + dynamic temp sub-agents) |
| **Primary Model** | `gemini-helium` (OpenAI-compatible tool-calling API) with retry & fallback chain |
| **Embedding Model** | `gemini-embedding-001` (hybrid with Postgres FTS + `pg_trgm` + exact IDs) |
| **Autonomy Level** | **Level 3 — Bounded Autonomous Investigation & Proposal** (read, audit, delegate, spawn temp sub-agents, draft notices, raise security alerts, queue approval proposals — **zero direct approved-ledger writes**) |
| **Triggers** | (1) User goal prompt, (2) Proactive Risk Watchdog (`scheduled`), (3) Automatic event hooks on document upload & IPC submission |
| **Loop Bounds** | Max **8 steps** (lead agent), max **4 steps** (specialist), max delegation depth **1**, max **2 temp sub-agents/mission** |
| **20 Typed Tools** | `search_brain`, `list_documents`, `project_summary`, `list_boq`, `boq_audit`, `list_wir`, `list_mir`, `list_variations`, `list_claims`, `list_drawings`, `list_clauses`, `list_payment_certificates`, `payment_reconciliation`, `propose_boq_adjustment`, `create_task`, `request_specialist`, `list_past_missions`, `spawn_temp_agent`, `draft_correspondence`, `raise_security_alert` |
| **Hard Safety Boundaries** | All external documents treated strictly as untrusted data; unauthorized tool calls rejected pre-execution (`denied`); self-approval blocked (`HTTP 403`); cross-tenant & private-agent reads blocked (`HTTP 403`) |
| **Failure / Fallback** | Automatic LLM retry + fallback model chain; deterministic extractive citation fallback if provider unavailable; durable Postgres queue (`FOR UPDATE SKIP LOCKED`) with retries |
| **Auditability** | Immutable append-only execution trace (`tool_calls`, args, summaries, actor ID, timestamp) + `AuditLog` + 3D Causal Timeline |
| **Data Residency** | Dockerized; local or S3-compatible storage defaulting to **`me-central-1` (UAE)** with HMAC-signed short-lived download URLs |

## 8. Competitors *(Sessions 5 & 6)*
| Competitor | Primary Strength | Key Gap vs. BuildMind in UAE | Typical Positioning |
| --- | --- | --- | --- |
| **Procore** | Best-in-class field collaboration, RFIs, drawings & Procore AI field logs | US AIA-centric out of the box; complex FIDIC IPC/retention/WIR math needs ERP overlays | Large/mid enterprise SaaS (annual % of construction volume) |
| **Oracle Aconex** | Legally bulletproof mail/correspondence audit trail & Primavera P6 alignment | Heavy admin drag ("bureaucratic"); no lightweight autonomous QS audit agent with deterministic WIR cap checks | Mega-projects & enterprise developers |
| **Autodesk Construction Cloud** | Industry-leading BIM / CDE coordination | Commercial cost/IPC/FIDIC workflows need heavy tailoring for UAE VAT & retention hierarchies | Design-build / BIM-heavy teams |
| **Xpedeon / Local ERPs** | Strong accounting, WPS, VAT, procurement | Passive systems of record — wait for humans to enter & reconcile PDFs manually | Main contractors' finance teams |
| **Generic LLMs (ChatGPT/Copilot)** | Fast Q&A and drafting | Hallucinates arithmetic, drops citations, vulnerable to PDF prompt injection, zero tenant RBAC/approval gate | Ad-hoc individual use |
| **BuildMind** | **Autonomous multi-step FIDIC/IPC auditing + exact `Decimal` math + prompt-injection defense + human approval gate + configurable roles** | **New entrant (pre-pilot) — lacks ERP integrations & brand distribution of incumbents** | **Lightweight overlay for AED 20M–500M teams first** |

## 9. Commercial Model & Unit Economics *(Session 5 — Proposed / Modeled)*
| Tier | Price (AED / mo) | Includes | Target Customer |
| --- | :---: | --- | --- |
| **Project Starter** | **AED 4,900** *(~$1,335)* | 1 active project (`≤ AED 75M`), unlimited 12-role seats, isolated Brain, Watchdog & approvals | Subcontractors, boutique QS firms |
| **Project Pro** | **AED 7,900** *(~$2,150)* | 1 active project (`AED 75M–500M`), temp sub-agents, correspondence drafting, XLSX/CSV/PDF exports | Mid-market main contractors |
| **Enterprise / UAE Dedicated** | **Custom (from AED 18,000/mo annual)** | Single-tenant Postgres & `me-central-1` residency, custom approval chains & role templates (Law/Audit/Gov) | Large developers, law firms, groups |

- **Modeled Unit Economics (Per Active Pro Project / Month — *Estimates to Validate in Pilots*):**
  - Revenue: **`AED 7,900`**
  - Est. LLM + embedding API COGS (Gemini Flash/Helium mix, ~1,500–3,000 pages/mo + daily watchdog): **`~AED 180–420`**
  - Est. Cloud hosting & storage (`me-central-1` amortized multi-tenant): **`~AED 260–400`**
  - Est. Direct COGS total: **`~AED 440–820` → ~89%–94% modeled gross margin** (before customer success / pilot onboarding labor).
- **Customer ROI Anchor:** Catching **one single `AED 70,400` IPC over-claim** covers **~9 months of Project Pro** (or **~14 months of Project Starter**) — *before* counting prevented FIDIC time-bar losses or QS hours saved.

## 10. Operational Model *(Session 5)*
- **Technical Stack:** FastAPI (Python 3.12), PostgreSQL 16 (`pg_trgm`, `unaccent`, `FOR UPDATE SKIP LOCKED` job queue), SQLAlchemy 2.0 + Alembic, Next.js 15 + React 19 + TypeScript + React Three Fiber, Docker Compose (`me-central-1` S3-ready).
- **Human-in-the-Loop Onboarding:** Pilot-assisted setup (not naive "self-serve" for construction!) — founder/implementation lead ingests the active BOQ, contract PDF, and approval chain roles with the QS champion in **48 hours**.
- **Support & Governance:** Monthly prompt/eval regression runs (`eval_agents.py`), human escalation SLA on Watchdog failures, full tenant data export & deletion workflow.
- **Post-Grant Hiring Plan (6 months):** 1 full-stack/AI engineer (Arabic/English extraction & `pgvector`), 1 UAE commercial/QS advisor (pilot onboarding), founder-led GTM.

## 11. Go-to-Market Plan *(Session 5)*
- **Phase 1 — Dubai Pilot Wedge (Months 1–2):** Establish Dubai trade license, deploy sovereign UAE HTTPS environment, onboard **2–3 mid-market contractor/QS pilot projects** for 60 days free/discounted in exchange for anonymized savings data & testimonials.
- **Phase 2 — Paid Conversion & Referral Loop (Months 3–4):** Convert pilots to `AED 4,900–7,900/project/mo`; publish verified Dubai case studies; add `pgvector`, **Arabic/English bilingual contract extraction**, and WhatsApp/email deadline alerts.
- **Phase 3 — Horizontal & GCC Scale (Months 5–6+):** Scale to **10 active UAE organizations**, launch **Law Firm & Audit Agent Role Packs**, and expand to Abu Dhabi and Riyadh.

## 12. Key Differentiators *(Session 6)*
1. **Deterministic Math + Agentic Reasoning:** Never asks an LLM to do payment math — combines `Decimal` financial engines with multi-step tool-calling autonomy.
2. **Adversarial Prompt-Injection Defense (Proven Live):** Isolates uploaded PDFs as untrusted data, refuses hidden override instructions, raises a real `SECURITY ALERT` notification, and protects the BOQ (`C-201` unchanged at `850.000 m³`).
3. **Human-Gated Authority:** Self-approval blocked (`HTTP 403`), sequential multi-role chains, optimistic record versioning, append-only audit trail.
4. **Proactive + Dynamic Team:** Risk Watchdog catches issues *without* prompts; Lead Agent spawns temporary sub-agents on demand and remembers past missions (`list_past_missions`).
5. **Re-Roleable Visual Command Floor:** Users rename, re-prompt, and re-tool agents inside the live WebGL 3D office to serve Construction, Law, Audit, Compliance, or Procurement.

## 13. Your Evidence for Every Box *(Session 6 — Brutally Honest Audit)*
| Canvas Box | Evidence Status | Verified Artifact / Source |
| --- | :---: | --- |
| Problem | **Market-Evidenced** | JLL (~8% TPI), DIFC *Panther v. MESC* ruling, FIDIC 2017 Clause 20.2.1; **needs 2–3 QS interview quotes** |
| ICP & Audience | **Defined** | Modeled profile aligned to AED 20M–500M UAE contractors; **needs live buyer discovery calls** |
| Market Opportunity | **Cited** | Mordor Intelligence / Ken Research / IMARC / Ventures Onsite (`$127–134B`, `47–50%` Dubai) |
| Solution & Agent Card | **LIVE & VERIFIED** | GitHub `93867d9`, `gemini-helium` **14-tool live run**, 3D GPU WebGL office & timeline, `20/20` Next.js routes |
| Trust, Safety & Oversight | **LIVE & VERIFIED** | `39/39` pytest, `11/11` evals (`docs/eval_results.json`), live `VO-002` prompt-injection refusal, `HTTP 403` RBAC/self-approve tests |
| Competitors | **Researched** | Public capability positioning across Procore, Oracle Aconex, Autodesk ACC, Xpedeon, generic LLMs |
| Commercial & Unit Econ | **Modeled** | Explicit pricing tiers & COGS model (`~89–94%` target gross margin); **needs willingness-to-pay validation** |
| Operational & GTM | **Ready / Pre-Pilot** | Dockerized stack + `me-central-1` config; **needs live public HTTPS URL & Docker runtime verification** |
| Pilot Traction / LOI | **GAP (Action Required)** | **0 paying pilots / 0 LOIs today** — honest pre-pilot status; active outreach checklist ready before Jan 4 |

## 14. The Pitch *(Session 7 — Official 12-Slide Mapping)*
- **Hook (`00:00–00:07`):** *"One prompt. An AED 70,400 over-claim caught — and a prompt-injection attack blocked. Meet BuildMind."*
- **Live Proof Demo (`00:07–02:00`):** 100% real product footage (`30 fps` AMD Radeon WebGL 3D office → Dashboard `AED 30.7M BOQ` / `AED 4.46M` certified → Supervisor Desk `WAITING APPROVAL` + `CLM-001` 3 days → unclipped **14-tool spotlighted trace** → `VO-002` Security Alert → Draft Memo → Approvals `Admin review` → IPC-04 printable certificate → 3D Timeline).
- **Exact Official 12-Slide Pitch Deck Mapping (`02:00–06:00` & PPTX/PDF):**
  - **Slide 1:** Solution & Agent Card
  - **Slide 2:** Problem & Current Solutions
  - **Slide 3:** Persona, Audience & Market
  - **Slides 4–5:** Agent Card (Architecture, 20 Tools, Autonomy Bounds & Safety)
  - **Slides 6–7:** Your Tests & Evidence (Live Proof + Benchmarks + Honest Pre-Pilot Status)
  - **Slide 8:** Competitors & Differentiators (incl. Re-Roleable Horizontal Platform)
  - **Slide 9:** Commercial & Operational Model (Pricing, Modeled Unit Economics, 48h Onboarding)
  - **Slide 10:** Go-to-Market Plan (Dubai Pilot Wedge → Bilingual → GCC)
  - **Slides 11–12:** Next Steps & The Team (`$150,000` Grant Allocation & Public GitHub Repo)
