"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { Badge, Card, Empty, ErrorNote, Spinner, StatusBadge, when } from "@/components/ui";
import type { TimelineEvent } from "@/components/three/TimelineTreeScene";

const TimelineTreeScene = dynamic(() => import("@/components/three/TimelineTreeScene"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-[#f8f6f0] p-8">
      <div className="grid w-full max-w-2xl grid-cols-4 gap-3">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-[#e6e2d8]" />
        ))}
      </div>
      <Spinner label="Loading interactive 3D project timeline…" />
    </div>
  ),
});

const fmtEvent = (t: string) => t.replace(/[._]/g, " ");

export default function TimelinePage() {
  const { project } = useProject();
  const [filter, setFilter] = useState("");
  const [view, setView] = useState<"3d" | "feed">("3d");
  const { data, error, loading, reload } = useApi<any>("/timeline", filter ? { event_type: filter } : undefined, {
    deps: [project?.id, filter],
  });
  const [selected, setSelected] = useState<TimelineEvent | null>(null);

  const events: TimelineEvent[] = useMemo(() => data?.events || [], [data]);
  const counts: Record<string, number> = data?.type_counts || {};

  useEffect(() => {
    if (events.length && (!selected || !events.some((e) => e.id === selected.id))) {
      setSelected(events[events.length - 1]);
    }
  }, [events, selected]);

  const groupedByDate = useMemo(() => {
    const groups: { date: string; items: TimelineEvent[] }[] = [];
    const byDate = new Map<string, TimelineEvent[]>();
    [...events].reverse().forEach((ev) => {
      const label = new Date(ev.occurred_at).toLocaleDateString(undefined, {
        weekday: "short",
        year: "numeric",
        month: "short",
        day: "numeric",
      });
      if (!byDate.has(label)) {
        const list: TimelineEvent[] = [];
        byDate.set(label, list);
        groups.push({ date: label, items: list });
      }
      byDate.get(label)!.push(ev);
    });
    return groups;
  }, [events]);

  if (!project) return <PageHeader title="Timeline" subtitle="Select a project first." />;

  return (
    <>
      <PageHeader
        title="Project timeline"
        subtitle="Swimlane causal map tracking documents, commercial changes, site inspections, approvals, and AI actions over time."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-line bg-white p-0.5">
              <button
                type="button"
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${view === "3d" ? "bg-[#1e2a31] text-white" : "text-muted hover:text-ink"}`}
                onClick={() => setView("3d")}
              >
                3D Causal Map
              </button>
              <button
                type="button"
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${view === "feed" ? "bg-[#1e2a31] text-white" : "text-muted hover:text-ink"}`}
                onClick={() => setView("feed")}
              >
                Chronological Feed
              </button>
            </div>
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
            <div className={view === "3d" ? "h-[30rem] w-full lg:h-[38rem]" : "hidden"}>
              {loading && !data ? (
                <div className="grid h-full place-items-center"><Spinner /></div>
              ) : events.length === 0 ? (
                <div className="grid h-full place-items-center px-6">
                  <Empty>No events recorded yet. Upload a document or create a record to populate the timeline.</Empty>
                </div>
              ) : (
                <TimelineTreeScene
                  events={events}
                  selectedId={selected?.id ?? null}
                  onSelect={(e) => setSelected(e)}
                />
              )}
            </div>
            {view === "feed" && (
              <div className="scroll-thin max-h-[38rem] overflow-y-auto p-5">
                {loading && !data ? (
                  <Spinner />
                ) : groupedByDate.length === 0 ? (
                  <Empty>No events recorded yet.</Empty>
                ) : (
                  <div className="space-y-6">
                    {groupedByDate.map((g) => (
                      <div key={g.date}>
                        <p className="mb-3 text-[11px] font-semibold uppercase tracking-widest text-muted">{g.date}</p>
                        <ol className="relative space-y-3 border-l border-line pl-5">
                          {g.items.map((e) => {
                            const active = selected?.id === e.id;
                            return (
                              <li key={e.id} className="relative">
                                <span
                                  className={`absolute -left-[25px] top-2 h-2.5 w-2.5 rounded-full border-2 border-white ${
                                    active ? "bg-arctic-deep" : "bg-olive"
                                  }`}
                                />
                                <button
                                  type="button"
                                  onClick={() => setSelected(e)}
                                  className={`w-full rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                                    active ? "border-arctic-deep bg-arctic/15" : "border-line bg-white hover:bg-ivory"
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-sm font-medium capitalize">{fmtEvent(e.event_type)}</span>
                                    <span className="text-[11px] text-muted">{new Date(e.occurred_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                                  </div>
                                  {e.summary && <p className="mt-1 text-xs text-muted">{e.summary}</p>}
                                  <div className="mt-2 flex flex-wrap gap-1.5">
                                    {e.discipline && <Badge tone="neutral">{e.discipline}</Badge>}
                                    {e.approval_status && <StatusBadge value={e.approval_status} />}
                                    <Badge tone="arctic">{e.actor_agent_id ? "AI agent" : e.actor_user_id ? "Team member" : "System"}</Badge>
                                  </div>
                                </button>
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-line bg-white px-4 py-3">
              <button
                className={`btn !px-3 !py-1 text-xs ${filter === "" ? "btn-primary" : "btn-ghost"}`}
                onClick={() => setFilter("")}
              >
                All events ({Object.values(counts).reduce((a, b) => a + b, 0)})
              </button>
              {Object.entries(counts)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 8)
                .map(([type, count]) => (
                  <button
                    key={type}
                    className={`btn !px-3 !py-1 text-xs capitalize ${filter === type ? "btn-primary" : "btn-ghost"}`}
                    onClick={() => setFilter(filter === type ? "" : type)}
                  >
                    {fmtEvent(type)} · {count}
                  </button>
                ))}
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <Card title="Selected event">
            {!selected ? (
              <Empty>Click a milestone on the timeline.</Empty>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="arctic">{fmtEvent(selected.event_type)}</Badge>
                  {selected.approval_status && <StatusBadge value={selected.approval_status} />}
                </div>
                {selected.summary && <p className="text-sm">{selected.summary}</p>}
                <dl className="space-y-1.5 text-sm">
                  <Row label="Occurred" value={when(selected.occurred_at)} />
                  <Row label="Discipline" value={selected.discipline || "—"} />
                  <Row label="Branch" value={selected.branch_key || "main"} />
                  <Row label="Actor" value={selected.actor_agent_id ? "AI agent" : selected.actor_user_id ? "Team member" : "System"} />
                </dl>
              </div>
            )}
          </Card>

          <Card title="Recent events" subtitle={`${events.length} shown`}>
            <ul className="scroll-thin max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
              {[...events].reverse().map((e) => (
                <li key={e.id}>
                  <button
                    onClick={() => setSelected(e)}
                    className={`w-full rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                      selected?.id === e.id ? "border-arctic-deep bg-arctic/20" : "border-line hover:bg-ivory"
                    }`}
                  >
                    <p className="font-medium capitalize">{fmtEvent(e.event_type)}</p>
                    <p className="text-muted">{when(e.occurred_at)}</p>
                  </button>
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
    <div className="flex items-start justify-between gap-2">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right text-xs font-medium capitalize">{value}</dd>
    </div>
  );
}
