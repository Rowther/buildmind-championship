"use client";

import { useMemo, useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { Card, Empty, ErrorNote, Spinner, Table, when } from "@/components/ui";

function formatAuditAction(action: string): string {
  const map: Record<string, string> = {
    "auth.login": "User Sign-In",
    "auth.register": "User Registered",
    "agent.task_completed": "Agent Run Completed",
    "security.alert_raised": "Security Alert Raised",
    "approval.submitted": "Approval Submitted",
    "approval.approve": "Approval Approved",
    "approval.reject": "Approval Rejected",
    "approval.request_changes": "Changes Requested",
    "organization.created": "Organization Created",
    "organization.invitation_created": "Team Invitation Created",
    "project.created": "Project Created",
  };
  return map[action] || action.replace(/[._]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function AuditPage() {
  const { project } = useProject();
  const { data, error, loading, reload } = useApi<any>("/audit", { limit: 300 }, { deps: [project?.id] });
  const [query, setQuery] = useState("");
  const [action, setAction] = useState("");

  if (!project) return <PageHeader title="Audit log" subtitle="Select a project first." />;

  const isForbidden = !!error && /403|missing capability|not allowed|forbidden|audit\.view/i.test(error);
  const entries: any[] = error ? [] : data?.entries || [];
  const actions = useMemo(() => Array.from(new Set(entries.map((e) => e.action))).sort(), [entries]);

  const filtered = entries.filter((e) => {
    if (action && e.action !== action) return false;
    if (!query) return true;
    const hay = `${e.action} ${e.resource_type} ${e.resource_id || ""} ${e.actor_user_id || ""}`.toLowerCase();
    return hay.includes(query.toLowerCase());
  });

  if (isForbidden) {
    return (
      <>
        <PageHeader
          title="Audit log"
          subtitle="Organization-wide, append-only record of sensitive actions. Tenant scoped — never cross-organization."
        />
        <Card title="Restricted access">
          <Empty>Your current role does not include audit log viewing permissions (audit.view). Ask an organization owner or admin if you need access.</Empty>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle="Organization-wide, append-only record of sensitive actions. Tenant scoped — never cross-organization."
        actions={
          <button className="btn btn-ghost" onClick={() => reload()}>
            Refresh
          </button>
        }
      />

      {error && <ErrorNote>{error}</ErrorNote>}

      <Card
        title="Entries"
        subtitle={`${filtered.length} of ${entries.length}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <input
              className="input !h-9 !w-52 !py-1 text-xs"
              placeholder="Filter…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select className="input !h-9 !w-44 !py-1 text-xs" value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="">All actions</option>
              {actions.map((a) => (
                <option key={a} value={a}>
                  {formatAuditAction(a)}
                </option>
              ))}
            </select>
          </div>
        }
      >
        {loading && !data && <Spinner />}
        {data && filtered.length === 0 && <Empty>No matching audit entries.</Empty>}
        {filtered.length > 0 && (
          <Table head={["When", "Action", "Resource", "Actor", "Change"]}>
            {filtered.map((e) => (
              <tr key={e.id} className="border-b border-line/70 align-top">
                <td className="whitespace-nowrap px-3 py-2 text-muted">{when(e.created_at)}</td>
                <td className="px-3 py-2 font-medium">{formatAuditAction(e.action)}</td>
                <td className="px-3 py-2 text-muted">
                  {String(e.resource_type || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                </td>
                <td className="px-3 py-2 font-medium text-ink">
                  {e.actor_name || (e.actor_user_id ? "Team Member" : "System / AI Agent")}
                </td>
                <td className="max-w-[24rem] px-3 py-2">
                  <details>
                    <summary className="cursor-pointer text-xs text-arctic-deep">view payload</summary>
                    <pre className="scroll-thin mt-1 max-h-40 overflow-auto rounded-lg bg-ivory p-2 text-[10px] leading-snug">
{JSON.stringify({ before: e.before, after: e.after }, null, 2)}
                    </pre>
                  </details>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
