"use client";

import { useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { api } from "@/lib/api";
import { Card, Empty, ErrorNote, Spinner, when } from "@/components/ui";

export default function NotificationsPage() {
  const { project } = useProject();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { data, error, loading, reload } = useApi<any>("/notifications", unreadOnly ? { unread_only: true } : undefined, {
    deps: [project?.id, unreadOnly],
  });
  const [busy, setBusy] = useState<string | null>(null);

  if (!project) return <PageHeader title="Notifications" subtitle="Select a project first." />;
  const items: any[] = data?.notifications || [];
  const unread = items.filter((n) => !n.read_at);
  const unreadCount = typeof data?.unread_count === "number" ? data.unread_count : unread.length;

  async function markRead(id: string) {
    setBusy(id);
    try {
      await api(`/notifications/${id}/read`, { method: "POST", projectId: project!.id });
      await reload();
    } finally {
      setBusy(null);
    }
  }

  async function markAll() {
    setBusy("all");
    try {
      await Promise.all(unread.map((n) => api(`/notifications/${n.id}/read`, { method: "POST", projectId: project!.id })));
      await reload();
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Approval outcomes, agent results, document processing and commercial alerts."
        actions={
          <>
            <button className={`btn ${unreadOnly ? "btn-primary" : "btn-ghost"}`} onClick={() => setUnreadOnly((v) => !v)}>
              Unread only
            </button>
            <button className="btn btn-ghost" disabled={busy !== null || unread.length === 0} onClick={markAll}>
              Mark all read
            </button>
          </>
        }
      />

      {error && <ErrorNote>{error}</ErrorNote>}

      <Card title="Inbox" subtitle={`${unreadCount} unread · ${items.length} shown`}>
        {loading && !data && <Spinner />}
        {data && items.length === 0 && <Empty>You are all caught up.</Empty>}
        <ul className="divide-y divide-line">
          {items.map((n) => (
            <li key={n.id} className={`flex items-start gap-3 py-3 ${n.read_at ? "opacity-65" : ""}`}>
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? "bg-line" : "bg-arctic-deep"}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium">{n.title}</p>
                  <span className="text-[11px] text-muted">{when(n.created_at)}</span>
                </div>
                {n.body && <p className="mt-0.5 text-sm text-muted">{n.body}</p>}
                {n.link && (
                  <a href={n.link} className="mt-1 inline-block text-xs text-arctic-deep underline-offset-2 hover:underline">
                    Open
                  </a>
                )}
              </div>
              {!n.read_at && (
                <button className="btn btn-ghost shrink-0 text-xs" disabled={busy !== null} onClick={() => markRead(n.id)}>
                  Mark read
                </button>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
