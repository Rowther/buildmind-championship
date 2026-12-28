"use client";

import Link from "next/link";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { useAuth } from "@/lib/auth";
import { Badge, Card, Empty, ErrorNote, Spinner, StatusBadge, money, when } from "@/components/ui";

export default function SupervisorPage() {
  const { project, hasCap, accessReady } = useProject();
  const { user } = useAuth();
  const canSupervisor = Boolean(user?.is_platform_admin || hasCap("supervisor.console"));
  const { data: dash, error, loading, reload } = useApi<any>(canSupervisor ? "/dashboard" : null, undefined, { deps: [project?.id, canSupervisor] });
  const { data: pending, reload: reloadPending } = useApi<any>(canSupervisor ? "/approvals/pending" : null, undefined, { deps: [project?.id, canSupervisor] });
  const { data: taskData, reload: reloadTasks } = useApi<any>(canSupervisor ? "/agents/tasks" : null, { mine: false, status: "waiting_approval" }, { deps: [project?.id, canSupervisor] });

  if (!project) return <PageHeader title="Supervisor" subtitle="Select a project first." />;
  if (accessReady && !canSupervisor) {
    return (
      <>
        <PageHeader title="Supervisor desk" subtitle="Everything that needs a human decision, in one place." />
        <Card title="Restricted access">
          <Empty>Your current role does not include Supervisor Console access. Ask an organization owner or admin if you need access.</Empty>
        </Card>
      </>
    );
  }

  const agentsWaiting = taskData?.tasks || [];
  const approvals = pending?.requests || [];
  const aiPendingApprovals = approvals.filter(
    (r: any) => r.request_type === "boq_adjustment" || String(r.title || "").toLowerCase().startsWith("ai proposal"),
  );
  const alerts: any[] = dash?.alerts || [];

  return (
    <>
      <PageHeader
        title="Supervisor desk"
        subtitle="Everything that needs a human decision, in one place."
        actions={
          <button
            className="btn btn-ghost"
            onClick={() => {
              reload();
              reloadPending();
              reloadTasks();
            }}
          >
            Refresh
          </button>
        }
      />

      {error && <ErrorNote>{error}</ErrorNote>}
      {loading && !dash ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="card h-44 animate-pulse bg-ivory/70 p-5" />
          ))}
        </div>
      ) : (
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Approvals waiting on you" subtitle={`${approvals.length} request(s)`}>
          {approvals.length === 0 ? (
            <Empty>Your approval queue is clear.</Empty>
          ) : (
            <ul className="space-y-2">
              {approvals.map((r: any) => (
                <li key={r.id} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{r.title}</p>
                    <p className="text-xs text-muted">
                      {r.request_type.replace(/_/g, " ")} · step {r.current_step}
                    </p>
                  </div>
                  <Link href="/approvals" className="btn btn-ghost shrink-0 text-xs">
                    Review
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Agent work held for approval" subtitle="AI proposals never self-approve">
          {agentsWaiting.length === 0 && aiPendingApprovals.length === 0 ? (
            <Empty>No agent output is waiting.</Empty>
          ) : (
            <ul className="space-y-2">
              {aiPendingApprovals.map((r: any) => (
                <li key={`ap-${r.id}`} className="rounded-lg border border-[#d69a74]/60 bg-[#fdf3ec]/50 px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">{r.title}</p>
                    <Badge tone="warn">Waiting approval</Badge>
                  </div>
                  {r.description && <p className="mt-1 text-xs text-muted">{r.description}</p>}
                  <div className="mt-1.5 flex items-center justify-between">
                    <p className="text-[11px] text-muted">{when(r.submitted_at || r.created_at)}</p>
                    <Link href="/approvals" className="text-xs font-medium text-arctic-deep hover:underline">
                      Review →
                    </Link>
                  </div>
                </li>
              ))}
              {agentsWaiting.map((t: any) => (
                <li key={t.id} className="rounded-lg border border-line px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">{t.type.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())}</p>
                    <StatusBadge value={t.status} />
                  </div>
                  {t.result_summary && <p className="mt-1 text-xs text-muted">{t.result_summary}</p>}
                  <p className="mt-1 text-[11px] text-muted">{when(t.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Commercial alerts">
          {alerts.length === 0 ? (
            <Empty>No alerts.</Empty>
          ) : (
            <ul className="space-y-2">
              {alerts.map((a: any, i: number) => (
                <li key={i} className="flex items-start gap-2 rounded-lg border border-line px-3 py-2.5">
                  <div className="flex shrink-0 flex-col gap-1">
                    <Badge tone={a.severity === "critical" ? "danger" : a.severity === "high" ? "warn" : a.severity === "medium" ? "neutral" : "arctic"}>
                      {a.severity || "info"}
                    </Badge>
                    {a.source && (
                      <Badge tone="neutral">{String(a.source).toUpperCase()}</Badge>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm leading-snug">{a.message || a.title}</p>
                    {a.link && (
                      <Link href={a.link} className="text-xs font-medium text-arctic-deep underline-offset-2 hover:underline">
                        Open →
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Claims notice deadlines">
          {(dash?.claims?.notice_deadlines || []).length === 0 ? (
            <Empty>No open notice deadlines.</Empty>
          ) : (
            <ul className="space-y-2">
              {dash.claims.notice_deadlines.map((c: any) => (
                <li key={c.claim_number} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {c.claim_number} · {c.title}
                    </p>
                    <p className="text-xs text-muted">Deadline {c.notice_deadline || "—"}</p>
                  </div>
                  <Badge tone={c.days_remaining != null && c.days_remaining <= 7 ? "warn" : "neutral"}>
                    {c.days_remaining != null ? `${c.days_remaining}d` : "—"}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      )}

      {!loading && dash && (
      <div className="mt-6">
        <Card title="Delivery snapshot">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Metric label="Approved variations" value={money(dash?.commercial?.approved_variations_value)} />
            <Metric label="Potential variations" value={money(dash?.commercial?.potential_variations_value)} />
            <Metric label="WIRs approved" value={dash?.site?.wir_approved ?? 0} />
            <Metric label="Open claims" value={dash?.claims?.open ?? 0} />
            <Metric label="Documents with issues" value={dash?.documents?.issues ?? 0} />
            <Metric label="Failed processing jobs" value={dash?.documents?.failed_processing_jobs ?? 0} />
            <Metric label="Running agent tasks" value={dash?.agents?.running_tasks ?? 0} />
            <Metric label="Project pending approvals" value={dash?.approvals?.pending_in_project ?? 0} />
          </div>
        </Card>
      </div>
      )}
    </>
  );
}

function Metric({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-line px-3 py-2.5">
      <p className="label mb-1">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}
