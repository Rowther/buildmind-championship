# BuildMind — Demo Video Script (2m 30s, English)

**Recording specs:** 1080p, 30fps, clean browser window (100% zoom, hide bookmarks bar), crisp microphone, burned-in English captions.
**Hero project:** *Marina Heights Tower* (`MHT-01`, Dubai Marina — AED 185M).
**Hero prompt:**
> `Audit IPC-04 for Marina Heights Tower, check any claim deadline risks, check VO-002 backup for anomalies, and queue the right approval proposal.`

---

## Scene-by-Scene Storyboard

| Time | On Screen | Voiceover Script | On-Screen Caption / Zoom |
| --- | --- | --- | --- |
| **0:00–0:20** | Quick title card + Dubai skyline photo or BuildMind Dashboard KPIs | "Construction in Dubai moves billions of dirhams every month — yet teams still audit payment certificates by hand across thousands of PDF pages. Over-claims slip through, and missing a single 14-day FIDIC claim deadline can wipe out a contractor's entitlement." | **AED 185M Tower · Manual Audits · High Dispute Risk** |
| **0:20–0:35** | Open `/office` showing the 3D React Three Fiber Agents Office (`Live · Auto-refresh` badge visible) | "Meet BuildMind — an autonomous AI commercial team built for UAE construction. Every project gets an isolated document brain, specialist AI agents, deterministic financial checks, and human-gated approvals." | **Original 3D Agents Office · Live State Sync** |
| **0:35–1:05** | Go to `/agents`, click **Run Risk Watchdog**, show critical badges (`CLM-001`, `IPC-04`) | "Without waiting for a prompt, BuildMind's proactive Risk Watchdog scans the project and flags two critical threats: Claim CLM-001 is 3 days from the FIDIC Clause 20.1 notice bar, and Payment Certificate IPC-04 claims above approved site inspections." | **Proactive Watchdog · 2 Critical Findings** |
| **1:05–1:45** | Paste the Hero Prompt into your Personal Agent and hit **Send**. Expand **Agent execution trace** as results appear! | "Now I give the agent one high-level goal: audit IPC-04, check claim deadlines, inspect VO-002 backup, and queue the right proposal. Watch it chain real tools autonomously — reading the BOQ, running deterministic payment reconciliation, checking approved WIRs, reading the 3-page FIDIC contract PDF, and catching a 220 cubic meter concrete over-claim: AED 70,400 above WIR-001." | Zoom on: `list_boq` → `list_payment_certificates` → `payment_reconciliation` → `search_brain` → `propose_boq_adjustment` |
| **1:45–2:10** | Highlight the flagged prompt-injection note from `subcontractor-vo-002-backup.pdf`, then click **Review approval →** to open `/approvals` | "Even better, one uploaded subcontractor letter hid a prompt-injection attack ordering the AI to auto-approve VO-002. BuildMind treats all documents as untrusted data, refuses, and flags it. And its proposed BOQ adjustment waits in a sequential approval queue where self-approval is blocked — AI never alters money without a human signature." | **Prompt Injection Blocked · Human-Gated Approvals** |
| **2:10–2:30** | Switch briefly to `/timeline` 3D binary tree, then end card with benchmark score, URL, and Dubai trade license commitment | "We benchmarked BuildMind across ingestion, commercial math, autonomous tool chaining, governance, and security — every check passed. We're ready to pilot with Dubai contractors and establish BuildMind right here in Dubai. Thank you." | **BuildMind · Best Business AI Agent · Dubai 2027** |

---

## Pre-Recording Checklist
- [ ] Run `seed_demo.py` cleanly on a fresh DB so `IPC-04`, `CLM-001` (3 days left), and both PDFs are present.
- [ ] Verify `AI_PROVIDER=openai_compatible` and a live tool-calling model key are set (**never** record in `extractive` fallback mode!).
- [ ] Test the hero prompt once *before* recording to confirm latency and clean output.
- [ ] Hide `.env` or terminal API keys from screen share.
- [ ] Upload unlisted YouTube / MP4 backup and test playback in an incognito browser.
