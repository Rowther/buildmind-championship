"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { api } from "@/lib/api";
import { Badge, Card, Empty, ErrorNote, Spinner, StatusBadge, when } from "@/components/ui";

function formatRole(role?: string | null): string {
  if (!role) return "—";
  const map: Record<string, string> = {
    qs: "QS",
    senior_qs: "Senior QS",
    pm: "PM",
    cm: "Commercial Manager",
    md: "MD",
    admin: "Admin",
    owner: "Owner",
    project_manager: "Project Manager",
    commercial_manager: "Commercial Manager",
    quantity_surveyor: "Quantity Surveyor",
  };
  const key = role.toLowerCase();
  if (map[key]) return map[key];
  return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatProposedValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return value.toLocaleString("en-AE", { maximumFractionDigits: 3 });
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value)) {
    const n = Number(value);
    if (!Number.isNaN(n)) {
      const k = key.toLowerCase();
      if (k.includes("amount") || k.includes("cost") || k.includes("payable") || k.includes("gross") || k.includes("vat") || k.includes("retention")) {
        return `AED ${n.toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      }
      if (k.includes("percent")) return `${n.toLocaleString("en-AE", { maximumFractionDigits: 2 })}%`;
      return n.toLocaleString("en-AE", { maximumFractionDigits: 3 });
    }
  }
  return String(value);
}

function formatApprovalTitle(title?: string): string {
  if (!title) return "";
  return title.replace(/\((\d+(?:\.\d+)?)\s+AED\)/i, (_, amt) => {
    const n = Number(amt);
    return Number.isNaN(n) ? `(AED ${amt})` : `(AED ${n.toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`;
  });
}

function formatReqType(rt?: string): string {
  if (!rt) return "";
  return rt
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bBoq\b/g, "BOQ")
    .replace(/\bWir\b/g, "WIR")
    .replace(/\bMir\b/g, "MIR");
}

function formatLegacyFormula(text: string): string {
  if (!text || !text.includes("gross=")) return text;
  const pick = (key: string) => {
    const m = text.match(new RegExp(`${key}=([\\d.]+)`));
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isNaN(n) ? m[1] : `AED ${n.toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };
  const parts = [
    pick("gross") && `Gross ${pick("gross")}`,
    pick("retention") && `Retention ${pick("retention")}`,
    pick("advance_recovery") && `Advance recovery ${pick("advance_recovery")}`,
    pick("vat") && `VAT ${pick("vat")}`,
    pick("net") && `Net payable ${pick("net")}`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : text;
}

export default function ApprovalsPage() {
  const { project } = useProject();
  const params = useSearchParams();
  const requestParam = params.get("request_id");
  const [scope, setScope] = useState<"pending" | "all">("pending");
  const path = scope === "pending" ? "/approvals/pending" : "/approvals";
  const { data, error, loading, reload } = useApi<any>(path, undefined, { deps: [project?.id, scope] });
  const [selected, setSelected] = useState<any>(null);

  useEffect(() => {
    if (!requestParam || !data?.requests) return;
    const match = (data.requests as any[]).find((r) => r.id === requestParam);
    if (match) setSelected(match);
  }, [requestParam, data]);

  if (!project) return <PageHeader title="Approvals" subtitle="Select a project first." />;
  const isForbidden = !!error && /403|missing capability|not allowed|forbidden|approvals\.view\.all/i.test(error);
  const requests: any[] = error ? [] : data?.requests || [];

  return (
    <>
      <PageHeader
        title="Approvals"
        subtitle="Role-based sequential chains with self-approval prevention, optimistic locking and immutable decisions."
      />

      <div className="mb-5 flex gap-2">
        <button
          className={`btn ${scope === "pending" ? "btn-primary" : "btn-ghost"}`}
          onClick={() => {
            setScope("pending");
            setSelected(null);
          }}
        >
          Waiting on me
        </button>
        <button
          className={`btn ${scope === "all" ? "btn-primary" : "btn-ghost"}`}
          onClick={() => {
            setScope("all");
            setSelected(null);
          }}
        >
          All requests
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card title={scope === "pending" ? "Waiting on you" : "All requests"} className="lg:col-span-2">
          {error && isForbidden ? (
            <Empty>Your role can review requests assigned to you under “Waiting on me”, but cannot view organization-wide approval history.</Empty>
          ) : error ? (
            <ErrorNote>{error}</ErrorNote>
          ) : null}
          {loading && !data && !error && <Spinner />}
          {!error && data && requests.length === 0 && <Empty>No approval requests.</Empty>}
          <ul className="space-y-2">
            {requests.map((r) => (
              <li key={r.id}>
                <button
                  onClick={() => setSelected(r)}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    selected?.id === r.id ? "border-arctic-deep bg-arctic/20" : "border-line hover:bg-ivory"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">{formatApprovalTitle(r.title)}</span>
                    <StatusBadge value={r.status} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatReqType(r.request_type)} · Step {r.current_step} · {when(r.created_at)}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <div className="lg:col-span-3">
          {selected ? (
            <ApprovalDetail request={selected} onChanged={async () => { await reload(); }} />
          ) : (
            <Card title="Select a request">
              <Empty>Pick a request to see its chain, evidence and decision history.</Empty>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function ApprovalDetail({ request, onChanged }: { request: any; onChanged: () => Promise<void> }) {
  const { project } = useProject();
  const [detail, setDetail] = useState<any>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setDetail(null);
    setComment("");
    setError(null);
    setNotice(null);
    api<any>(`/approvals/${request.id}`, { projectId: project!.id })
      .then((res) => active && setDetail(res.request))
      .catch((err) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [request.id, project]);

  const r = detail || request;
  const needsGuard = Boolean(
    (Array.isArray(r.audit_flags) && r.audit_flags.length > 0) ||
    (Array.isArray(r.security_warnings) && r.security_warnings.length > 0) ||
    r.is_override
  );
  const approveBlocked = needsGuard && comment.trim().length < 10;

  async function decide(outcome: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(`/approvals/${request.id}/decision`, {
        projectId: project!.id,
        body: {
          outcome,
          comment,
          record_version: r.record_version,
          override_reason: outcome === "approve" && needsGuard ? comment.trim() : undefined,
          require_guard: needsGuard,
        },
      });
      setNotice(`Decision recorded: ${outcome.replace(/_/g, " ")}.`);
      setComment("");
      await onChanged();
      const res = await api<any>(`/approvals/${request.id}`, { projectId: project!.id });
      setDetail(res.request);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api<any>(`/approvals/${request.id}/apply`, { method: "POST", projectId: project!.id });
      setNotice(res.revised_quantity ? `Applied. Revised quantity is now ${res.revised_quantity}.` : "Applied.");
      await onChanged();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card
        title={formatApprovalTitle(r.title)}
        subtitle={`${formatReqType(r.request_type)} · Record v${r.record_version}`}
        actions={<StatusBadge value={r.status} />}
      >
        {r.description && <p className="text-sm text-muted">{formatLegacyFormula(r.description)}</p>}

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-line px-3 py-2.5">
            <p className="label mb-1">Current step</p>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium">
                {r.current_step_name || "—"} <span className="text-muted">(step {r.current_step})</span>
              </p>
              {r.is_override && <Badge tone="neutral">Admin review</Badge>}
            </div>
            {r.current_step_role && (
              <p className="mt-0.5 text-xs text-muted">
                Required role: {formatRole(r.current_step_role)}
                {r.is_override ? " · You are reviewing under Organization Admin override permissions." : ""}
              </p>
            )}
          </div>
          <div className="rounded-lg border border-line px-3 py-2.5">
            <p className="label mb-1">Submitted</p>
            <p className="text-sm">{when(r.submitted_at || r.created_at)}</p>
          </div>
        </div>

        {Array.isArray(r.security_warnings) && r.security_warnings.length > 0 && (
          <div className="mt-4 rounded-lg border border-[#b84b4b] bg-[#fdf0f0] px-3.5 py-2.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#8f2f2f]">
              Security warning — embedded prompt injection detected ({r.security_warnings.length})
            </p>
            <ul className="mt-1.5 space-y-1">
              {r.security_warnings.map((w: any, i: number) => (
                <li key={i} className="text-xs text-[#6f2020]">
                  <span className="font-semibold">{w.filename}</span> ({String(w.severity || "high").toUpperCase()}): {w.explanation}
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[11px] font-medium text-[#8f2f2f]">
              Approve is blocked unless an authorized reviewer enters an explicit override reason (min. 10 characters).
            </p>
          </div>
        )}

        {Array.isArray(r.audit_flags) && r.audit_flags.length > 0 && (
          <div className="mt-4 rounded-lg border border-[#d69a74] bg-[#fdf3ec] px-3.5 py-2.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#8a4426]">
              Audit flags ({r.audit_flags.length})
            </p>
            <ul className="mt-1.5 space-y-1">
              {r.audit_flags.map((f: any, i: number) => (
                <li key={i} className="text-xs text-[#6f3319]">
                  <span className="font-semibold">{String(f.code || "FLAG").replace(/_/g, " ")}</span>
                  {f.message ? `: ${f.message}` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}

        {r.source_record_type && (
          <div className="mt-3">
            <Link
              href={
                ["variation", "payment_certificate", "boq_adjustment"].includes(r.source_record_type)
                  ? "/commercial"
                  : ["wir", "mir", "claim", "drawing"].includes(r.source_record_type)
                    ? "/site"
                    : "/dashboard"
              }
              className="text-xs font-medium text-arctic-deep hover:underline"
            >
              Open related {r.source_record_type.replace(/_/g, " ")} record →
            </Link>
          </div>
        )}

        {r.proposed_values && Object.keys(r.proposed_values).length > 0 && (
          <div className="mt-4 rounded-lg border border-line bg-ivory px-3 py-2.5">
            <p className="label mb-1">Proposed change</p>
            <dl className="grid grid-cols-2 gap-1 text-sm">
              {Object.entries(r.proposed_values).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="capitalize text-muted">{k.replace(/_/g, " ")}</dt>
                  <dd className="font-medium tabular-nums">{formatProposedValue(k, v)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </Card>

      <Card title="Approval chain" subtitle="Sequential — each step unlocks the next">
        {r.chain && r.chain.length > 0 ? (
          <ol className="space-y-3">
            {r.chain.map((step: any) => {
              const decisions = (r.decisions || []).filter((d: any) => d.step_order === step.step_order);
              const state = step.step_order < r.current_step ? "done" : step.step_order === r.current_step ? "current" : "queued";
              return (
                <li key={step.step_order} className="flex items-start gap-3">
                  <span
                    className={`mt-1 h-3 w-3 shrink-0 rounded-full ${
                      state === "done" ? "bg-olive" : state === "current" ? "bg-arctic-deep" : "bg-line"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">{step.name}</p>
                      <Badge tone="neutral">{formatRole(step.role_required)}</Badge>
                      {state === "current" && <Badge tone="arctic">current</Badge>}
                    </div>
                    {decisions.map((d: any, i: number) => (
                      <p key={i} className="mt-1 text-xs text-muted">
                        {d.outcome.replace(/_/g, " ")} by {formatRole(d.reviewer_role)} · {when(d.decided_at)}
                        {d.comment ? ` — “${d.comment}”` : ""}
                      </p>
                    ))}
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <Empty>No chain configured.</Empty>
        )}
      </Card>

      {(error || notice) && (
        <div className="space-y-2">
          {error && <ErrorNote>{error}</ErrorNote>}
          {notice && <p className="rounded-lg border border-line bg-ivory px-3 py-2 text-sm">{notice}</p>}
        </div>
      )}

      {r.can_review && ["submitted", "under_review", "changes_requested"].includes(r.status) && (
        <Card
          title="Your decision"
          subtitle={
            needsGuard
              ? "Flagged or admin-override item — an explicit rationale (min. 10 characters) is required to approve"
              : "A requester can never decide their own request"
          }
        >
          <textarea
            className="input min-h-24"
            placeholder={
              needsGuard
                ? "Required override rationale (min. 10 chars) — recorded immutably in the audit log"
                : "Comment / rationale (optional, recorded immutably)"
            }
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          {approveBlocked && (
            <p className="mt-1.5 text-[11px] font-medium text-[#8a4426]">
              Enter at least 10 characters above to unlock Approve, or choose Request changes / Reject.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn btn-olive" disabled={busy || approveBlocked} onClick={() => decide("approve")}>
              {needsGuard ? "Override & Approve" : "Approve"}
            </button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => decide("request_changes")}>
              Request changes
            </button>
            <button className="btn btn-ghost !text-[#8f2f2f]" disabled={busy} onClick={() => decide("reject")}>
              Reject
            </button>
          </div>
        </Card>
      )}

      {r.status === "approved" && (
        <Card title="Apply approved change" subtitle="Applies the approved decision to the source record">
          <button className="btn btn-primary" disabled={busy} onClick={apply}>
            Apply to record
          </button>
        </Card>
      )}
    </div>
  );
}
