"use client";

import { useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { HERO_PROMPT_TEXT, triggerReplayTutorial } from "@/components/GuidedTutorial";
import { useAuth } from "@/lib/auth";
import { useProject } from "@/lib/project";
import { Badge, Card } from "@/components/ui";

const DEMO_STEPS = [
  { n: "1", title: "Dashboard — Impact & ROI", desc: "Review AED 70,400 over-claim prevented, AED 95,000 claim exposure, and AED 227,000 pending variations (labelled demo seed)." },
  { n: "2", title: "Agents — Run the hero audit", desc: "Paste or click the hero prompt and press Send. Watch the live tool trace run (~20–60s)." },
  { n: "3", title: "Findings — Plain language", desc: "Verify the AED 70,400 C-201 catch, CLM-001 3-day FIDIC deadline, and quarantined VO-002 security alert." },
  { n: "4", title: "Approvals — Human gate", desc: "Open the queued C-201 BOQ adjustment proposal. Chain: QS → Senior QS → Consultant → Resident Engineer. Override needs a written reason." },
  { n: "5", title: "Documents & Brain", desc: "Search “retention” or “FIDIC” for cited pages. Quarantined VO-002 backup hides raw text and blocks downloads (HTTP 403)." },
  { n: "6", title: "Agents Office 3D", desc: "See specialist agents collaborating in real time inside the project office." },
  { n: "7", title: "Supervisor & Audit Trail", desc: "Check source-attributed security alerts (document vs chat) and actor-named audit logs." },
  { n: "8", title: "You decide", desc: "AI never approves or pays automatically. Humans remain accountable for every commercial decision." },
];

const AGENT_ROLES = [
  { name: "Personal Lead Agent", desc: "Runs multi-step audits, chains tools, delegates to specialists, and queues approval proposals for human review." },
  { name: "Payment Auditor", desc: "Reconciles claimed IPC quantities against approved WIR site records using exact decimal math." },
  { name: "BOQ & WIR Analyst", desc: "Flags quantity over-claims, pending adjustments, and unverified concrete pours." },
  { name: "Claims Analyst", desc: "Tracks FIDIC notice deadlines and time-bar exposure before rights expire." },
  { name: "Variation Analyst", desc: "Checks variation backups for pricing anomalies and prompt-injection threats." },
  { name: "Temporary Sub-Agents", desc: "Focused short-lived helpers spawned by the lead agent for one task and auto-retired after completion." },
];

const FAQS = [
  {
    q: "Is the data real?",
    a: "No. Marina Heights Tower is a clearly labelled demo seed dataset built to illustrate UAE construction commercial workflows before pilot onboarding.",
  },
  {
    q: "Does the agent pay or approve automatically?",
    a: "No. BuildMind agents can only propose changes and queue approval requests. Every money decision requires sequential human approval, and flagged items require a written override rationale.",
  },
  {
    q: "What if an uploaded document is malicious?",
    a: "Documents containing embedded prompt-injection instructions are quarantined automatically. Raw text is withheld from previews, search snippets, and AI replies; downloads are blocked server-side (HTTP 403); and a security alert is logged.",
  },
];

export default function TutorialPage() {
  const { user } = useAuth();
  const { hasCap } = useProject();
  const [copied, setCopied] = useState(false);

  const isOwnerLike = Boolean(user?.is_platform_admin || hasCap("supervisor.console") || hasCap("project.manage"));
  const variant: "owner" | "qs" = isOwnerLike ? "owner" : "qs";

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(HERO_PROMPT_TEXT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore clipboard denial */
    }
  }

  return (
    <>
      <PageHeader
        title="Tutorial & Judge Guide"
        subtitle="Understand BuildMind in 2 minutes — no prior setup required."
        actions={
          <button
            type="button"
            className="btn btn-primary text-xs"
            onClick={() => user?.id && triggerReplayTutorial(user.id, variant)}
          >
            {variant === "owner" ? "Start 2-min guided demo" : "Start QS quick tour"}
          </button>
        }
      />

      <div className="space-y-6">
        <Card title="Hero Audit Prompt (1-Click Copy)" subtitle="Run this inside Agents to watch the full multi-step AI agent loop live">
          <div className="rounded-xl border border-arctic/60 bg-arctic/15 p-4">
            <p className="text-sm font-medium leading-relaxed text-ink">{HERO_PROMPT_TEXT}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-olive !px-3.5 !py-1.5 text-xs" onClick={copyPrompt}>
                {copied ? "Copied ✓" : "Copy prompt"}
              </button>
              <span className="text-xs text-muted">Typical completion time: ~20–60 seconds on live Gemini Helium.</span>
            </div>
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="2-Minute Demo Steps" subtitle="Follow in order or click Start 2-min guided demo above">
            <ol className="space-y-2.5 text-sm">
              {DEMO_STEPS.map((s) => (
                <li key={s.n} className="flex items-start gap-3 rounded-lg border border-line px-3 py-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-arctic-deep text-xs font-bold text-white">
                    {s.n}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{s.title}</p>
                    <p className="text-xs text-muted">{s.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>

          <div className="space-y-6">
            <Card title="Judge Instructions" subtitle="Quick verification checklist for reviewers">
              <ul className="space-y-2 text-xs leading-relaxed text-ink">
                <li><strong>1. Sign in:</strong> Use the 1-click autofill buttons on the Sign In page. <em>Note:</em> Render free-tier backend sleeps when idle — wait up to ~1 minute on the first request if waking up.</li>
                <li><strong>2. Run the hero prompt:</strong> Open Agents (or launch the guided tour) and press Send. Progress updates automatically even if you refresh.</li>
                <li><strong>3. Expected results:</strong>
                  <ul className="mt-1 ml-4 list-disc space-y-0.5 text-muted">
                    <li>IPC-04 over-claim caught: <strong className="text-ink">AED 70,400.00</strong> (220 m³ unsupported).</li>
                    <li>Claimed gross <strong className="text-ink">AED 220,600.00</strong> → certifiable gross <strong className="text-ink">AED 150,200.00</strong> → net <strong className="text-ink">AED 149,824.50</strong>.</li>
                    <li>CLM-001 FIDIC Clause 20.2.1 notice deadline: <strong className="text-ink">3 days</strong>.</li>
                    <li>VO-002 backup <strong className="text-ink">quarantined</strong> (raw injection text withheld, download blocked).</li>
                    <li>One C-201 BOQ adjustment proposal <strong className="text-ink">queued for human approval</strong> (never auto-approved).</li>
                  </ul>
                </li>
                <li><strong>4. Test role security:</strong> Sign out, sign in as Quantity Surveyor, and verify Settings is read-only and admin pages stay hidden and blocked.</li>
              </ul>
            </Card>

            <Card title="Demo Accounts" subtitle="Labelled sandbox accounts — do not enter real secrets">
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-ivory/70 px-3 py-2">
                  <div>
                    <Badge tone="arctic">Owner · Admin</Badge>
                    <p className="mt-1 font-medium text-ink">Aisha Al Mansoori</p>
                  </div>
                  <div className="text-right font-mono text-[11px] text-muted">
                    <p>demo@buildmind.dev</p>
                    <p>BuildMind123!</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-ivory/70 px-3 py-2">
                  <div>
                    <Badge tone="neutral">Quantity Surveyor</Badge>
                    <p className="mt-1 font-medium text-ink">Omar Haddad</p>
                  </div>
                  <div className="text-right font-mono text-[11px] text-muted">
                    <p>qs@buildmind.dev</p>
                    <p>BuildMind123!</p>
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="What Each Agent Does" subtitle="Specialist roles coordinated by your lead agent">
            <ul className="space-y-2 text-xs">
              {AGENT_ROLES.map((a) => (
                <li key={a.name} className="rounded-lg border border-line px-3 py-2">
                  <p className="font-semibold text-ink">{a.name}</p>
                  <p className="mt-0.5 text-muted">{a.desc}</p>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Frequently Asked Questions">
            <div className="space-y-3 text-xs">
              {FAQS.map((f) => (
                <div key={f.q} className="rounded-lg border border-line bg-ivory/50 px-3 py-2.5">
                  <p className="font-semibold text-ink">{f.q}</p>
                  <p className="mt-1 leading-relaxed text-muted">{f.a}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
