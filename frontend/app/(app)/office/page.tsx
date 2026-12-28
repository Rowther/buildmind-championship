"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { Badge, Card, Empty, ErrorNote, Spinner, StatusBadge, when } from "@/components/ui";

const AgentsOfficeScene = dynamic(() => import("@/components/three/AgentsOfficeScene"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-[#e8eef0] p-8">
      <div className="h-56 w-full max-w-2xl animate-pulse rounded-2xl bg-[#d6e0e4]" />
      <Spinner label="Loading interactive 3D AI office floor…" />
    </div>
  ),
});

const LEGEND = [
  { state: "idle", color: "#b8c4b4", label: "Idle at desk" },
  { state: "processing", color: "#416c83", label: "Processing task" },
  { state: "waiting_approval", color: "#c08a4a", label: "Waiting for approval" },
  { state: "collaborating", color: "#66734a", label: "Recently collaborated" },
  { state: "failed", color: "#a3542f", label: "Recent failure" },
  { state: "disabled", color: "#9aa09b", label: "Disabled" },
];

export default function OfficePage() {
  const { project, hasCap } = useProject();
  const canManageAgents = hasCap("agents.specialist.create");
  const { data, error, loading, reload } = useApi<any>("/office/state", undefined, {
    deps: [project?.id],
    projectScoped: true,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const agents = data?.agents || [];
  const selected = useMemo(() => agents.find((a: any) => a.id === selectedId) || null, [agents, selectedId]);
  const hasActive = useMemo(
    () => agents.some((a: any) => a.state === "processing" || (a.running_tasks || 0) > 0),
    [agents],
  );

  useEffect(() => {
    if (!project) return;
    const intervalMs = hasActive ? 3000 : 10000;
    const timer = window.setInterval(() => void reload(), intervalMs);
    return () => window.clearInterval(timer);
  }, [project, hasActive, reload]);

  if (!project) return <PageHeader title="Agents Office" subtitle="Select a project first." />;

  return (
    <>
      <PageHeader
        title="Agents Office"
        subtitle="Architectural command floor showing your project's AI team, live activity, and briefing room."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={hasActive ? "arctic" : "olive"}>
              {hasActive ? "Live · Agents active" : "Live · Auto-refresh"}
            </Badge>
            {canManageAgents && (
              <Link href="/agents" className="btn btn-primary">
                + Manage / Add agents
              </Link>
            )}
            <button className="btn btn-ghost" onClick={() => reload()}>
              Refresh
            </button>
          </div>
        }
      />

      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="grid gap-6 xl:grid-cols-4">
        <div className="xl:col-span-3">
          <div className="card overflow-hidden">
            <div className="h-[30rem] w-full lg:h-[36rem]">
              {loading && !data ? (
                <div className="grid h-full place-items-center"><Spinner /></div>
              ) : agents.length === 0 ? (
                <div className="grid h-full place-items-center px-6">
                  <Empty>No agents are registered in this project yet. Open Agents to create a specialist.</Empty>
                </div>
              ) : (
                <AgentsOfficeScene
                  agents={agents}
                  selectedId={selectedId}
                  onSelect={(a) => setSelectedId(a.id)}
                  projectCode={project.code}
                  pendingCount={(data?.pending_approvals || []).length}
                />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4 border-t border-line bg-white px-4 py-3">
              {LEGEND.map((l) => (
                <span key={l.state} className="flex items-center gap-1.5 text-[11px] text-muted">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: l.color }} />
                  {l.label}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <Card title="Agents on the floor" subtitle={`${agents.length} present`}>
            {agents.length === 0 ? (
              <Empty>No agents yet.</Empty>
            ) : (
              <ul className="space-y-1.5">
                {agents.map((a: any) => (
                  <li key={a.id}>
                    <button
                      onClick={() => setSelectedId(a.id)}
                      className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                        selectedId === a.id ? "border-arctic-deep bg-arctic/20" : "border-line hover:bg-ivory"
                      }`}
                    >
                      <span
                        className="mt-1 h-2 w-2 shrink-0 rounded-full"
                        style={{ background: LEGEND.find((l) => l.state === a.state)?.color || "#b8c4b4" }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words font-medium leading-snug text-ink">{a.name}</span>
                        <span className="mt-0.5 block capitalize text-[11px] text-muted">{a.state.replace(/_/g, " ")}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Selected agent">
            {!selected ? (
              <Empty>Click an avatar on the floor.</Empty>
            ) : (
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-semibold">{selected.name}</p>
                  <p className="text-xs text-muted">{selected.purpose}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge value={selected.state} />
                  <Badge tone="neutral">{selected.kind}</Badge>
                </div>
                <dl className="space-y-1 text-sm">
                  <Row label="Owner" value={selected.owner_name || "Project shared"} />
                  <Row label="Running tasks" value={String(selected.running_tasks ?? 0)} />
                  <Row label="Waiting approvals" value={String(selected.waiting_approvals ?? 0)} />
                  <Row label="Recent failures" value={String(selected.recent_failures ?? 0)} />
                  <Row label="Last activity" value={when(selected.last_activity_at)} />
                </dl>
                {selected.last_task_summary?.summary && (
                  <p className="rounded-lg border border-line bg-ivory px-3 py-2 text-xs text-muted">
                    {selected.last_task_summary.summary}
                  </p>
                )}
              </div>
            )}
          </Card>

          <Card title="Pending approvals" subtitle={`${(data?.pending_approvals || []).length} in your queue`}>
            {(data?.pending_approvals || []).length === 0 ? (
              <Empty>Nothing waiting.</Empty>
            ) : (
              <ul className="space-y-2">
                {data.pending_approvals.map((a: any) => (
                  <li key={a.id} className="rounded-lg border border-line px-3 py-2">
                    <p className="truncate text-sm font-medium">{a.title}</p>
                    <p className="text-xs text-muted">
                      {a.request_type.replace(/_/g, " ")} · step {a.current_step}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Office zones">
            <ul className="space-y-1.5 text-sm">
              {(data?.zones || []).map((z: any) => (
                <li key={z.key} className="flex items-center gap-2 text-muted">
                  <span className="h-1.5 w-1.5 rounded-full bg-olive" />
                  {z.label}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}
