"use client";

import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  Badge,
  Card,
  Empty,
  ErrorNote,
  Spinner,
  Stat,
  StatusBadge,
  money,
  when,
} from "@/components/ui";

export default function DashboardPage() {
  const { projects, project, reload } = useProject();
  const { organizations } = useAuth();
  const { data, error, loading, reload: reloadDash } = useApi<any>("/dashboard", undefined, {
    deps: [project?.id],
  });
  const [creating, setCreating] = useState(false);

  if (!project) {
    return (
      <>
        <PageHeader
          title="Dashboard"
          subtitle="Create your first project to unlock the project brain, agents and controls."
        />
        <Card title="No projects yet" subtitle={organizations[0] ? `Organization: ${organizations[0].name}` : ""}>
          {organizations.length === 0 ? (
            <Empty>You are not a member of any organization yet.</Empty>
          ) : (
            <NewProjectPrompt
              organizationId={organizations[0].id}
              busy={creating}
              setBusy={setCreating}
              onCreated={async () => {
                await reload();
                await reloadDash();
              }}
            />
          )}
        </Card>
      </>
    );
  }

  const commercial = data?.commercial;
  const site = data?.site;
  const claims = data?.claims;
  const agents = data?.agents;
  const alerts: any[] = data?.alerts || [];
  const activity: any[] = data?.recent_activity || [];

  return (
    <>
      <PageHeader
        title={data?.project?.name || project.name}
        subtitle={`${data?.project?.code || project.code} · ${String(data?.project?.status || project.status).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}${
          data?.project?.client_name ? ` · ${data.project.client_name}` : ""
        }`}
        actions={<Link href="/office" className="btn btn-olive">Open 3D Agents Office</Link>}
      />

      {error && <ErrorNote>{error}</ErrorNote>}
      {loading && !data && <Spinner />}

      {data && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Revised BOQ value" value={money(commercial.revised_boq_value)} tone="arctic" hint={`Original ${money(commercial.original_boq_value)}`} />
            <Stat label="Certified to date" value={money(commercial.certified_to_date)} tone="olive" hint={`${commercial.boq_item_count} BOQ items`} />
            <Stat label="Approved variations" value={money(commercial.approved_variations_value)} hint={`Potential ${money(commercial.potential_variations_value)}`} />
            <Stat
              label="Pending approvals"
              value={data.approvals.pending_for_me}
              tone={data.approvals.pending_for_me > 0 ? "warn" : "default"}
              hint={`${data.approvals.pending_in_project} in project`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="WIR approved" value={site.wir_approved} hint={`${site.wir_pending} pending · ${site.wir_rejected} rejected`} />
            <Stat label="MIR approved" value={site.mir_approved} hint={`${site.mir_pending} pending`} />
            <Stat label="Drawings" value={site.drawings_total} hint={site.drawings_latest_revision ? `Latest rev ${site.drawings_latest_revision}` : "No revisions"} />
            <Stat label="Open claims" value={claims.open} hint={`of ${claims.total} · claimed ${money(claims.claimed_amount)}`} />
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card title="Approvals waiting on you" subtitle="You hold the current review step" className="lg:col-span-2">
              {data.approvals.items.length === 0 ? (
                <Empty>Nothing waiting for your decision.</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {data.approvals.items.map((a: any) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{a.title}</p>
                        <p className="text-xs text-muted">
                          {a.request_type.replace(/_/g, " ")} · step {a.current_step} · {when(a.submitted_at)}
                        </p>
                      </div>
                      <Link href="/approvals" className="btn btn-ghost !px-3 !py-1 text-xs">
                        Review
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card
              title="AI agents"
              subtitle={`${agents.active} active · ${agents.running_tasks} running ${agents.running_tasks === 1 ? "task" : "tasks"}`}
            >
              <div className="space-y-2">
                {Object.entries(agents.by_status as Record<string, number>).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between text-sm">
                    <span className="capitalize text-muted">{k}</span>
                    <span className="font-semibold tabular-nums">{v}</span>
                  </div>
                ))}
              </div>
              <div className="mt-4">
                <Link href="/agents" className="btn btn-ghost w-full text-xs">
                  Open agents workspace
                </Link>
              </div>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card title="Discrepancy alerts" subtitle="Deterministic checks across documents, BOQ, WIR, claims and certificates" className="lg:col-span-2">
              {alerts.length === 0 ? (
                <Empty>No discrepancies detected. As records accumulate, audit checks run automatically.</Empty>
              ) : (
                <ul className="space-y-2">
                  {alerts.map((a, i) => (
                    <li key={i} className="flex items-start justify-between gap-3 rounded-lg border border-line px-3 py-2.5">
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <Badge tone={a.severity === "critical" ? "danger" : a.severity === "high" ? "warn" : "arctic"}>
                          {String(a.code || "ALERT").replace(/_/g, " ")}
                        </Badge>
                        <span className="break-words text-sm leading-snug">{a.message}</span>
                      </div>
                      {a.link && (
                        <Link href={a.link} className="shrink-0 text-xs font-medium text-arctic-deep hover:underline">
                          Open →
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="My open tasks">
              {agents.my_open_tasks.length === 0 ? (
                <Empty>No tasks assigned to you.</Empty>
              ) : (
                <ul className="space-y-2">
                  {agents.my_open_tasks.map((t: any) => (
                    <li key={t.id} className="rounded-lg border border-line px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{t.type.replace(/_/g, " ")}</span>
                        <StatusBadge value={t.status} />
                      </div>
                      {t.summary && <p className="mt-1 line-clamp-2 text-xs text-muted">{String(t.summary).replace(/\*{1,3}|^#+\s*|-{3,}/gm, "").trim()}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card title="Recent project activity" subtitle="Immutable event stream powering the 3D timeline">
            {activity.length === 0 ? (
              <Empty>No activity recorded yet.</Empty>
            ) : (
              <ol className="relative space-y-4 border-l border-line pl-5">
                {activity.map((e) => (
                  <li key={e.id} className="relative">
                    <span className="absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full bg-arctic-deep" />
                    <p className="text-sm">{e.summary || e.event_type}</p>
                    <p className="text-xs text-muted">
                      {String(e.event_type || "").replace(/[._]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())} · {when(e.occurred_at)}
                      {e.approval_status ? ` · ${String(e.approval_status).replace(/_/g, " ")}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

function NewProjectPrompt({
  organizationId,
  busy,
  setBusy,
  onCreated,
}: {
  organizationId: string;
  busy: boolean;
  setBusy: (b: boolean) => void;
  onCreated: () => Promise<void>;
}) {
  const [name, setName] = useState("Marina Tower");
  const [code, setCode] = useState("MT-001");
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api("/projects", {
        body: {
          organization_id: organizationId,
          name,
          code,
          contract_value: "150000000",
          currency: "AED",
          client_name: "Emaar",
          location: "Dubai Marina",
        },
      });
      await onCreated();
    } catch (err: any) {
      setError(err.message || "Could not create project");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={create} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label">Project name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div>
          <label className="label">Project code</label>
          <input className="input" value={code} onChange={(e) => setCode(e.target.value)} required />
        </div>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <button className="btn btn-primary" disabled={busy}>
        {busy ? "Creating…" : "Create project"}
      </button>
    </form>
  );
}
