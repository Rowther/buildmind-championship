"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { useProject } from "@/lib/project";
import { Badge } from "./ui";

export const HERO_PROMPT_TEXT =
  "Audit IPC-04 for Marina Heights Tower, check any claim deadline risks, check VO-002 backup for anomalies, and queue the right approval proposal.";

type TourStatus = "welcome" | "active" | "completed" | "skipped";

interface TourState {
  status: TourStatus;
  step: number;
  variant: "owner" | "qs";
}

interface TourStep {
  title: string;
  route: string;
  badge: string;
  body: string;
  bullets?: string[];
  ctaLabel?: string;
  ctaHref?: string;
  isFinal?: boolean;
}

const OWNER_STEPS: TourStep[] = [
  {
    title: "See what is at risk at a glance",
    route: "/dashboard",
    badge: "Dashboard · Impact & ROI",
    body: "Three plain numbers summarize the commercial story on Marina Heights Tower (labelled demo seed data):",
    bullets: [
      "AED 70,400 — Unsupported concrete over-claim caught before payment.",
      "AED 95,000 — Claim exposure protected if the FIDIC notice is sent in time.",
      "AED 227,000 — Pending variations waiting on human review (not approved).",
    ],
  },
  {
    title: "Run one real audit goal",
    route: "/agents?prefill=hero",
    badge: "Agents · Live Tool Loop",
    body: "We prefilled the hero prompt in the chat box below. Click Send and watch the agent chain live tools, check WIR evidence, and inspect the tool trace (~20–60s).",
    bullets: [
      "The prompt audits IPC-04, checks CLM-001 deadlines, and inspects VO-002.",
      "You stay in control — you trigger the run and nothing is paid automatically.",
    ],
  },
  {
    title: "Read the three key findings",
    route: "/agents",
    badge: "Result · Plain Language",
    body: "Once the reply finishes, look for three concrete outcomes — zero jargon, zero raw injection text:",
    bullets: [
      "AED 70,400 over-claim (220 m³ unsupported vs approved WIR-001).",
      "CLM-001 FIDIC Clause 20.2.1 notice deadline in 3 days.",
      "VO-002 backup flagged and quarantined — malicious text withheld.",
    ],
  },
  {
    title: "Human approval gate",
    route: "/approvals",
    badge: "Approvals · Governance",
    body: "The agent queued the C-201 BOQ adjustment proposal here — it never approves or pays by itself.",
    bullets: [
      "Approval chain: QS → Senior QS → Consultant → Resident Engineer.",
      "Flagged or quarantined items require a written override rationale (10+ chars).",
      "Do not auto-approve during the demo — leave the gate intact.",
    ],
  },
  {
    title: "Search the project brain safely",
    route: "/documents",
    badge: "Documents & Brain",
    body: "Search for “retention” or “FIDIC” to jump directly to cited contract pages. Quarantined documents stay locked.",
    bullets: [
      "Every citation links back to the exact PDF page.",
      "VO-002 backup download is blocked server-side (HTTP 403) for safety.",
    ],
  },
  {
    title: "Watch the specialist team live",
    route: "/office",
    badge: "Agents Office 3D",
    body: "See specialist agents in a live 3D workspace. When a lead agent delegates or spawns a helper, activity lights up here automatically.",
  },
  {
    title: "Verify accountability & alerts",
    route: "/supervisor",
    badge: "Supervisor & Audit",
    body: "Review every active security alert with its exact source (document vs chat) and trace who did what in the append-only Audit Trail.",
  },
  {
    title: "You gave one goal. Agents audited, caught, queued. You decide.",
    route: "/dashboard",
    badge: "Demo Complete",
    body: "That is BuildMind in 2 minutes: real tool-calling agents, deterministic math, prompt-injection defense, and human sign-off on every money decision.",
    isFinal: true,
  },
];

const QS_STEPS: TourStep[] = [
  {
    title: "Your Quantity Surveyor workspace",
    route: "/dashboard",
    badge: "QS Overview · Read-Only Limits",
    body: "You are signed in as Omar Haddad (Quantity Surveyor). BuildMind enforces strict role access server-side:",
    bullets: [
      "You can view dashboards, deadlines, documents, and your own chat.",
      "Admin-only tools (Settings edits, Audit Trail, Supervisor Console) stay hidden and blocked.",
    ],
  },
  {
    title: "Review your assigned approval step",
    route: "/approvals",
    badge: "Approvals · QS Step",
    body: "See items waiting specifically on your role (like VO-001). Flagged or quarantined items require a written rationale before any override.",
  },
  {
    title: "Search cited contract evidence",
    route: "/documents",
    badge: "Documents & Brain",
    body: "Search “retention” or “FIDIC” for cited contract pages. Uploads are restricted and quarantined PDFs cannot be downloaded.",
  },
  {
    title: "Deadlines & personal assistant",
    route: "/site",
    badge: "Done · QS View",
    body: "Track upcoming site inspections and the CLM-001 FIDIC deadline (3 days). Ready to explore on your own or replay anytime from the sidebar.",
    isFinal: true,
  },
];

function storageKey(userId: string) {
  return `buildmind.tour.v1.${userId}`;
}

export function triggerReplayTutorial(userId: string, variant: "owner" | "qs") {
  if (typeof window === "undefined") return;
  const next: TourState = { status: "active", step: 0, variant };
  window.localStorage.setItem(storageKey(userId), JSON.stringify(next));
  window.dispatchEvent(new CustomEvent("buildmind:tour-updated", { detail: next }));
}

export function GuidedTutorial() {
  const { user } = useAuth();
  const { accessReady, hasCap } = useProject();
  const pathname = usePathname();
  const router = useRouter();

  const isOwnerLike = Boolean(user?.is_platform_admin || hasCap("supervisor.console") || hasCap("project.manage"));
  const variant: "owner" | "qs" = isOwnerLike ? "owner" : "qs";
  const steps = useMemo(() => (variant === "owner" ? OWNER_STEPS : QS_STEPS), [variant]);

  const [tour, setTour] = useState<TourState | null>(null);

  // Load saved state once user + role access are known
  useEffect(() => {
    if (!user?.id || !accessReady) return;
    const key = storageKey(user.id);
    const read = () => {
      try {
        const raw = window.localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as TourState;
          if (parsed && parsed.status) {
            setTour({
              status: parsed.status,
              step: Math.min(Math.max(Number(parsed.step) || 0, 0), steps.length - 1),
              variant,
            });
            return;
          }
        }
      } catch {
        /* ignore malformed state */
      }
      // First login on this browser -> show welcome modal
      setTour({ status: "welcome", step: 0, variant });
    };
    read();
    const onExternal = (e: Event) => {
      const detail = (e as CustomEvent<TourState>).detail;
      if (detail) {
        setTour({
          status: detail.status,
          step: Math.min(Math.max(detail.step || 0, 0), steps.length - 1),
          variant,
        });
        const target = steps[Math.min(Math.max(detail.step || 0, 0), steps.length - 1)];
        if (detail.status === "active" && target?.route) {
          router.push(target.route);
        }
      } else {
        read();
      }
    };
    window.addEventListener("buildmind:tour-updated", onExternal);
    return () => window.removeEventListener("buildmind:tour-updated", onExternal);
  }, [user?.id, accessReady, variant, steps, router]);

  function save(next: TourState) {
    setTour(next);
    if (user?.id) {
      window.localStorage.setItem(storageKey(user.id), JSON.stringify(next));
    }
  }

  function startTour() {
    const next: TourState = { status: "active", step: 0, variant };
    save(next);
    router.push(steps[0].route);
  }

  function skipTour() {
    save({ status: "skipped", step: tour?.step || 0, variant });
  }

  function goToStep(idx: number) {
    const clamped = Math.min(Math.max(idx, 0), steps.length - 1);
    save({ status: "active", step: clamped, variant });
    const target = steps[clamped];
    if (target?.route) {
      const baseRoute = target.route.split("?")[0];
      if (pathname !== baseRoute || target.route.includes("prefill=")) {
        router.push(target.route);
      }
    }
  }

  function finishTour(goApprovals = false) {
    save({ status: "completed", step: steps.length - 1, variant });
    if (goApprovals) router.push("/approvals");
  }

  // Keyboard shortcuts: Esc = close/skip, ArrowRight = Next, ArrowLeft = Back (never hijack typing inputs!)
  useEffect(() => {
    if (!tour || (tour.status !== "welcome" && tour.status !== "active")) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") {
        if (e.key === "Escape") skipTour();
        return;
      }
      if (e.key === "Escape") {
        skipTour();
      } else if (tour.status === "active" && e.key === "ArrowRight") {
        if (tour.step < steps.length - 1) goToStep(tour.step + 1);
      } else if (tour.status === "active" && e.key === "ArrowLeft") {
        if (tour.step > 0) goToStep(tour.step - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!tour || tour.status === "skipped" || tour.status === "completed") return null;

  // Hide welcome modal if user opened /tutorial directly
  if (tour.status === "welcome" && pathname === "/tutorial") return null;

  if (tour.status === "welcome") {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bm-welcome-title"
      >
        <div className="w-full max-w-lg rounded-2xl border border-line bg-white p-6 shadow-2xl sm:p-7">
          <div className="flex items-center justify-between gap-2">
            <Badge tone="arctic">{variant === "owner" ? "2-Min Guided Demo" : "QS Quick Tour"}</Badge>
            <button
              type="button"
              onClick={skipTour}
              className="rounded-md px-2 py-1 text-xs font-medium text-muted hover:bg-ivory hover:text-ink focus:outline-none focus:ring-2 focus:ring-arctic-deep"
            >
              Skip
            </button>
          </div>
          <h2 id="bm-welcome-title" className="mt-3 text-xl font-bold leading-snug text-ink sm:text-2xl">
            BuildMind — AI agents that audit construction claims before you pay.
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm text-ink">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-arctic/30 text-xs font-bold text-arctic-deep">✓</span>
              <span><strong>Catches over-claims:</strong> reconciles IPC quantities against approved site WIR evidence automatically.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-arctic/30 text-xs font-bold text-arctic-deep">✓</span>
              <span><strong>Guards deadlines:</strong> flags urgent FIDIC notice windows before claims risk expiring.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-arctic/30 text-xs font-bold text-arctic-deep">✓</span>
              <span><strong>Human approves every money decision:</strong> AI proposes and quarantines threats, never pays on its own.</span>
            </li>
          </ul>
          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={startTour}
              className="btn btn-primary flex-1 sm:flex-none"
            >
              Start 2-min guided demo
            </button>
            <button
              type="button"
              onClick={skipTour}
              className="btn btn-ghost"
            >
              Skip
            </button>
          </div>
          <p className="mt-3 text-[11px] text-muted">
            Uses labelled demo seed data (Marina Heights Tower). Replay anytime via <strong>Tutorial</strong> in the sidebar.
          </p>
        </div>
      </div>
    );
  }

  const current = steps[tour.step];
  const progressPct = Math.round(((tour.step + 1) / steps.length) * 100);

  return (
    <aside
      className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-md rounded-2xl border-2 border-arctic-deep/30 bg-white p-4 shadow-2xl sm:left-auto sm:right-6 sm:bottom-6 sm:w-[24rem]"
      role="region"
      aria-label="Guided demo tour"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge tone="arctic">
            {tour.step + 1}/{steps.length}
          </Badge>
          <span className="text-[11px] font-semibold uppercase tracking-wide text-arctic-deep">
            {current.badge}
          </span>
        </div>
        <button
          type="button"
          onClick={skipTour}
          aria-label="Skip tour"
          className="rounded-md px-2 py-0.5 text-xs font-medium text-muted hover:bg-ivory hover:text-ink focus:outline-none focus:ring-2 focus:ring-arctic-deep"
        >
          Skip
        </button>
      </div>

      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ivory">
        <div
          className="h-full rounded-full bg-arctic-deep transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <h3 className="mt-3 text-base font-bold text-ink">{current.title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-muted">{current.body}</p>

      {current.bullets && (
        <ul className="mt-2 space-y-1 rounded-lg bg-ivory/75 p-2.5 text-xs text-ink">
          {current.bullets.map((b, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <span className="text-arctic-deep">•</span>
              <span>{b}</span>
            </li>
          ))}
        </ul>
      )}

      {current.isFinal ? (
        <div className="mt-3.5 flex flex-wrap gap-2">
          <button type="button" onClick={() => finishTour(true)} className="btn btn-primary !px-3 !py-1.5 text-xs">
            View approvals
          </button>
          <button type="button" onClick={() => finishTour(false)} className="btn btn-ghost !px-3 !py-1.5 text-xs">
            Explore freely
          </button>
          <button type="button" onClick={() => goToStep(0)} className="btn btn-ghost !px-3 !py-1.5 text-xs">
            Replay
          </button>
        </div>
      ) : (
        <div className="mt-3.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => goToStep(tour.step - 1)}
            disabled={tour.step === 0}
            className="btn btn-ghost !px-3 !py-1.5 text-xs disabled:opacity-40"
          >
            Back
          </button>
          <div className="flex items-center gap-2">
            <span className="hidden text-[10px] text-muted sm:inline">← → keys</span>
            <button
              type="button"
              onClick={() => goToStep(tour.step + 1)}
              className="btn btn-primary !px-3.5 !py-1.5 text-xs"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
