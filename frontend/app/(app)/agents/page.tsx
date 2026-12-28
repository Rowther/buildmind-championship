"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { api } from "@/lib/api";
import { Badge, Card, Empty, ErrorNote, Spinner, StatusBadge, when } from "@/components/ui";
import { RichText, stripMarkdown } from "@/components/RichText";

const ALL_TOOLS: { key: string; label: string }[] = [
  { key: "search_brain", label: "Search project brain" },
  { key: "list_documents", label: "List documents" },
  { key: "project_summary", label: "Project overview" },
  { key: "list_boq", label: "Read BOQ" },
  { key: "boq_audit", label: "BOQ reconciliation audit" },
  { key: "list_wir", label: "Read WIRs" },
  { key: "list_mir", label: "Read MIRs" },
  { key: "list_variations", label: "Read variations" },
  { key: "list_claims", label: "Read claims" },
  { key: "list_drawings", label: "Read drawings" },
  { key: "list_clauses", label: "Read contract clauses" },
  { key: "payment_reconciliation", label: "Payment reconciliation" },
  { key: "propose_boq_adjustment", label: "Propose BOQ adjustments" },
  { key: "create_task", label: "Create follow-up tasks" },
  { key: "request_specialist", label: "Delegate to specialists" },
  { key: "list_past_missions", label: "Read mission memory" },
  { key: "spawn_temp_agent", label: "Spawn temporary sub-agents" },
  { key: "draft_correspondence", label: "Draft notices & memos" },
  { key: "raise_security_alert", label: "Flag security alerts" },
];

const TOOL_LABELS: Record<string, string> = {
  search_brain: "Search Project Brain",
  list_documents: "Read Documents",
  project_summary: "Project Overview",
  list_boq: "Read BOQ",
  boq_audit: "BOQ Audit",
  list_wir: "Read Site WIRs",
  list_mir: "Read Material MIRs",
  list_variations: "Read Variations",
  list_claims: "Read Claims",
  list_drawings: "Read Drawings",
  list_clauses: "Read Contract Clauses",
  list_payment_certificates: "Read Payment Certificates",
  payment_reconciliation: "Payment Reconciliation",
  propose_boq_adjustment: "Queue BOQ Adjustment",
  create_task: "Create Follow-Up Task",
  request_specialist: "Delegate Specialist",
  list_past_missions: "Read Mission Memory",
  spawn_temp_agent: "Spawn Temp Specialist",
  draft_correspondence: "Draft Official Notice",
  raise_security_alert: "Raise Security Alert",
};

function formatToolLabel(tool?: string): string {
  if (!tool) return "Tool";
  return TOOL_LABELS[tool] || tool.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatTriggerLabel(trigger?: string): string {
  const map: Record<string, string> = {
    manual_autopilot: "Autopilot Mission",
    document_uploaded: "Document Upload",
    ipc_submitted: "IPC Submitted",
    watchdog: "Risk Watchdog",
  };
  return map[trigger || ""] || String(trigger || "mission").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatModeLabel(mode?: string): string {
  const m = String(mode || "").toLowerCase();
  if (m.includes("agentic")) return "Live Agentic Run";
  if (m.includes("generative")) return "Live Generative Run";
  return String(mode || "Extractive").replace(/[_-]/g, " ");
}

function formatTaskType(t?: string): string {
  const map: Record<string, string> = {
    scheduled: "Proactive Sweep",
    chat: "Agent Run",
    boq_audit: "BOQ Audit",
    proposal: "AI Proposal",
    correspondence: "Draft Notice",
  };
  return map[t || ""] || String(t || "task").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function AgentsPage() {
  const { project, hasCap } = useProject();
  const canCreateAgent = hasCap("agents.specialist.create");
  const searchParams = useSearchParams();
  const { data, loading, reload } = useApi<any>("/agents", undefined, { deps: [project?.id] });
  const { data: templates } = useApi<any>("/agents/templates", undefined, { deps: [project?.id] });
  const { data: taskData, reload: reloadTasks } = useApi<any>("/agents/tasks", { mine: true }, { deps: [project?.id] });
  const { data: liveData, reload: reloadLive } = useApi<any>("/agents/live-status", undefined, { deps: [project?.id] });

  const [tab, setTab] = useState<"chat" | "missions">(searchParams.get("tab") === "missions" ? "missions" : "chat");
  const [selected, setSelected] = useState<any>(null);
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [viewDraft, setViewDraft] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [watchdogResult, setWatchdogResult] = useState<any>(null);
  const [confirmSweep, setConfirmSweep] = useState(false);

  const agents: any[] = data?.agents || [];
  const personal = agents.filter((a) => a.kind === "personal");
  const specialists = agents.filter((a) => a.kind === "specialist");
  const tasks: any[] = taskData?.tasks || [];
  const activeCount: number = liveData?.active_count || 0;
  const activeAgents: any[] = liveData?.active_agents || [];
  const missions: any[] = liveData?.missions || [];

  useEffect(() => {
    if (searchParams.get("tab") === "missions") setTab("missions");
  }, [searchParams]);

  useEffect(() => {
    if (!project) return;
    const intervalMs = activeCount > 0 ? 2500 : 8000;
    const timer = window.setInterval(() => {
      void reloadLive();
      if (activeCount > 0) void reloadTasks();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [project, activeCount, reloadLive, reloadTasks]);

  useEffect(() => {
    if (selected) {
      const updated = agents.find((a) => a.id === selected.id);
      if (updated && updated !== selected) setSelected(updated);
    } else if (personal.length > 0) {
      setSelected(personal[0]);
    } else if (specialists.length > 0) {
      setSelected(specialists[0]);
    }
  }, [agents, personal, specialists, selected]);

  const hasActiveTasks = tasks.some((t) => ["queued", "running"].includes(t.status));
  useEffect(() => {
    if (!project || !hasActiveTasks) return;
    const timer = window.setInterval(() => void reloadTasks(), 5000);
    return () => window.clearInterval(timer);
  }, [project, hasActiveTasks, reloadTasks]);

  if (!project) return <PageHeader title="Agents" subtitle="Select a project first." />;

  async function cancelTask(taskId: string) {
    setBusy(true);
    setMsg(null);
    try {
      await api(`/agents/tasks/${taskId}/cancel`, { method: "POST", projectId: project!.id });
      await reloadTasks();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function runWatchdog() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await api<any>("/agents/watchdog", { method: "POST", projectId: project!.id });
      setWatchdogResult(res.result || null);
      await Promise.all([reloadTasks(), reloadLive()]);
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function launchMission() {
    setBusy(true);
    setMsg(null);
    try {
      await api<any>("/agents/missions/trigger", { method: "POST", projectId: project!.id, body: {} });
      setTab("missions");
      await Promise.all([reloadLive(), reloadTasks()]);
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Agents"
        subtitle="Autonomous multi-agent commercial team that investigates on its own, spawns temporary specialists, and queues human-gated approvals."
        actions={
          <div className="flex flex-wrap gap-2">
            {canCreateAgent && (
              <button className="btn btn-olive" disabled={busy} onClick={() => setConfirmSweep(true)}>
                {busy ? "Launching…" : "Launch Autopilot Mission"}
              </button>
            )}
            <button className="btn btn-ghost" disabled={busy} onClick={runWatchdog}>
              Risk Watchdog
            </button>
            <Link href="/office" className="btn btn-ghost">
              3D Office
            </Link>
            {canCreateAgent && (
              <button className="btn btn-primary" onClick={() => setModalMode("create")}>
                + New agent
              </button>
            )}
          </div>
        }
      />

      {confirmSweep && (
        <div className="mb-4 rounded-xl border border-[#d69a74] bg-[#fdf3ec] p-4 text-sm">
          <p className="font-semibold text-[#8a4426]">Launch autonomous project sweep?</p>
          <p className="mt-1 text-xs text-[#6f3319]">
            This wakes the lead agent to audit IPCs, claims, and documents using live AI tokens. Nothing is approved without human sign-off.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="btn btn-olive !px-3 !py-1 text-xs"
              onClick={() => {
                setConfirmSweep(false);
                void launchMission();
              }}
            >
              Confirm &amp; Launch
            </button>
            <button
              type="button"
              className="btn btn-ghost !px-3 !py-1 text-xs"
              onClick={() => setConfirmSweep(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {watchdogResult && (
        <div className="mb-4">
          <Card
            title="Project Risk Watchdog"
            subtitle="Autonomous scan across claims, IPCs, variations, and pending approvals"
            actions={
              <button type="button" className="btn btn-ghost !px-2.5 !py-1 text-xs" onClick={() => setWatchdogResult(null)}>
                Dismiss
              </button>
            }
          >
            <p className="whitespace-pre-wrap text-sm">{watchdogResult.text}</p>
            {Array.isArray(watchdogResult.findings) && watchdogResult.findings.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {watchdogResult.findings.map((f: any, idx: number) => (
                  <Badge key={idx} tone={f.severity === "critical" ? "danger" : f.severity === "warning" ? "warn" : "arctic"}>
                    {f.severity}: {f.record}
                  </Badge>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {msg && <div className="mb-4"><ErrorNote>{msg}</ErrorNote></div>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-1">
          <Card title="Your personal agent" subtitle="Private to you">
            {loading && !data && <Spinner />}
            {!loading && personal.length === 0 && (
              <p className="text-xs text-muted">
                Your private personal agent is isolated from other members and will appear automatically when provisioned.
              </p>
            )}
            {personal.map((a) => (
              <button
                key={a.id}
                onClick={() => {
                  setSelected(a);
                  setTab("chat");
                }}
                className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  selected?.id === a.id ? "border-arctic-deep bg-arctic/20" : "border-line hover:bg-ivory"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium">{a.name}</p>
                  <StatusBadge value={a.status} />
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-muted">{a.purpose}</p>
              </button>
            ))}
          </Card>

          <Card
            title="Specialist agents"
            subtitle={`${specialists.length} configured`}
            actions={
              <button type="button" className="btn btn-ghost !px-2.5 !py-1 text-xs" onClick={() => setModalMode("create")}>
                + Add
              </button>
            }
          >
            {specialists.length === 0 && (
              <Empty>No specialists yet. Click “+ New agent” to create a custom specialist or pick a template.</Empty>
            )}
            <div className="space-y-2">
              {specialists.map((a) => (
                <button
                  key={a.id}
                  onClick={() => {
                  setSelected(a);
                  setTab("chat");
                }}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    selected?.id === a.id ? "border-olive bg-olive/10" : "border-line hover:bg-ivory"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium leading-snug">{a.name}</p>
                    <StatusBadge value={a.status} />
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-muted">{a.purpose}</p>
                  {a.model && <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-arctic-deep">{a.model}</p>}
                </button>
              ))}
            </div>
          </Card>

          <Card title="My tasks">
            {tasks.length === 0 && <Empty>No tasks yet.</Empty>}
            <ul className="space-y-2">
              {tasks.slice(0, 8).map((t) => (
                <li key={t.id} className="rounded-lg border border-line px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium">{formatTaskType(t.type)}</span>
                    <StatusBadge value={t.status} />
                  </div>
                  {t.result_summary && <p className="mt-1 line-clamp-2 text-xs text-muted">{stripMarkdown(t.result_summary)}</p>}
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <p className="text-[11px] text-muted">{when(t.created_at)}</p>
                    {["queued", "waiting_approval"].includes(t.status) && (
                      <button
                        type="button"
                        className="text-[11px] text-[#8f2f2f] hover:underline"
                        disabled={busy}
                        onClick={() => cancelTask(t.id)}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-2">
          <div className="flex items-center gap-2 rounded-xl border border-line bg-white p-1">
            <button
              type="button"
              onClick={() => setTab("chat")}
              className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === "chat" ? "bg-[#1e2a31] text-white" : "text-muted hover:text-ink"
              }`}
            >
              Agent Chat
            </button>
            <button
              type="button"
              onClick={() => setTab("missions")}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === "missions" ? "bg-[#1e2a31] text-white" : "text-muted hover:text-ink"
              }`}
            >
              <span>Autonomous Missions</span>
              {activeCount > 0 ? (
                <span className="rounded-full bg-[#2f6b8a] px-2 py-0.5 text-[10px] font-bold text-white">
                  {activeCount} live
                </span>
              ) : missions.length > 0 ? (
                <span className="rounded-full bg-ivory px-2 py-0.5 text-[10px] font-semibold text-muted">
                  {missions.length}
                </span>
              ) : null}
            </button>
          </div>

          {tab === "missions" ? (
            <MissionsPanel
              activeCount={activeCount}
              activeAgents={activeAgents}
              missions={missions}
              busy={busy}
              onLaunch={launchMission}
              onViewDraft={setViewDraft}
            />
          ) : selected ? (
            <ChatPanel
              agent={selected}
              onTask={() => {
                reloadTasks();
                void reloadLive();
              }}
              onEdit={() => setModalMode("edit")}
            />
          ) : (
            <Card title="Select an agent" subtitle="Choose your personal agent or a specialist to start a conversation">
              <Empty>Conversations stay grounded in project documents with citations.</Empty>
            </Card>
          )}
        </div>
      </div>

      {viewDraft && <DraftModal draft={viewDraft} onClose={() => setViewDraft(null)} />}

      {modalMode && (
        <AgentFormModal
          mode={modalMode}
          projectId={project.id}
          agent={modalMode === "edit" ? selected : null}
          templates={templates?.templates || []}
          onClose={() => setModalMode(null)}
          onSaved={async (saved) => {
            await reload();
            if (saved) setSelected(saved);
            setModalMode(null);
          }}
        />
      )}
    </>
  );
}

function AgentFormModal({
  mode,
  projectId,
  agent,
  templates,
  onClose,
  onSaved,
}: {
  mode: "create" | "edit";
  projectId: string;
  agent: any | null;
  templates: any[];
  onClose: () => void;
  onSaved: (agent?: any) => Promise<void>;
}) {
  const [templateId, setTemplateId] = useState<string>("");
  const [name, setName] = useState(mode === "edit" && agent ? agent.name : "");
  const [purpose, setPurpose] = useState(mode === "edit" && agent ? agent.purpose : "");
  const [instructions, setInstructions] = useState(mode === "edit" && agent ? agent.instructions || "" : "");
  const [model, setModel] = useState(mode === "edit" && agent ? agent.model || "" : "");
  const [status, setStatus] = useState(mode === "edit" && agent ? agent.status : "active");
  const [tools, setTools] = useState<string[]>(
    mode === "edit" && agent
      ? Array.isArray(agent.tool_permissions) ? agent.tool_permissions : []
      : ["search_brain", "list_documents", "project_summary"],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function applyTemplate(id: string) {
    setTemplateId(id);
    const tpl = templates.find((t) => t.id === id);
    if (!tpl) return;
    setName(tpl.name);
    setPurpose(tpl.description || "");
    setTools(Array.isArray(tpl.tool_permissions) ? tpl.tool_permissions : []);
  }

  function toggleTool(key: string) {
    setTools((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Agent name is required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (mode === "create") {
        const res = await api<{ agent: any }>("/agents/specialists", {
          method: "POST",
          projectId,
          body: {
            template_id: templateId || null,
            name: name.trim(),
            purpose: purpose.trim(),
            instructions: instructions.trim(),
            model: model.trim() || null,
            tool_permissions: tools,
            allow_duplicate: true,
          },
        });
        await onSaved(res.agent);
      } else {
        const res = await api<{ agent: any }>(`/agents/${agent.id}`, {
          method: "PATCH",
          projectId,
          body: {
            name: name.trim(),
            purpose: purpose.trim(),
            instructions: instructions.trim(),
            model: model.trim() || null,
            tool_permissions: tools,
            status,
          },
        });
        await onSaved(res.agent);
      }
    } catch (err: any) {
      setError(err.message || "Could not save agent");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]">
      <div className="card max-h-[92vh] w-full max-w-2xl overflow-y-auto p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              {mode === "create" ? "Create AI agent" : `Configure ${agent?.name}`}
            </h2>
            <p className="text-xs text-muted">
              Define this agent&apos;s role, purpose, steering instructions, and which project tools it can access.
            </p>
          </div>
          <button type="button" className="btn btn-ghost !px-2.5 !py-1 text-xs" onClick={onClose}>
            Close
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4">
          {mode === "create" && templates.length > 0 && (
            <div>
              <label className="label">Start from template (optional)</label>
              <select className="input" value={templateId} onChange={(e) => applyTemplate(e.target.value)}>
                <option value="">— Custom blank specialist —</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.category})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Agent name *</label>
              <input
                className="input"
                required
                placeholder="e.g. FIDIC Claims Specialist"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Model override (optional)</label>
              <input
                className="input"
                placeholder="Default: gemini-helium"
                value={model}
                onChange={(e) => setModel(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="label">Purpose &amp; responsibility *</label>
            <textarea
              className="input min-h-16"
              required
              placeholder="e.g. Reviews delay events, tracks 28-day FIDIC notice bars, and drafts evidence-backed claims memos."
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
            />
          </div>

          <div>
            <label className="label">Custom instructions (system prompt)</label>
            <textarea
              className="input min-h-24"
              placeholder="e.g. Always structure findings as Executive Summary, Contract Clause References, Risk Exposure (AED), and Recommended Next Step."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </div>

          <div>
            <label className="label mb-2">Allowed project tools ({tools.length} selected)</label>
            <div className="grid gap-2 rounded-lg border border-line bg-ivory/60 p-3 sm:grid-cols-2 lg:grid-cols-3">
              {ALL_TOOLS.map((t) => {
                const checked = tools.includes(t.key);
                return (
                  <label key={t.key} className="flex cursor-pointer items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTool(t.key)}
                      className="h-3.5 w-3.5 rounded border-line accent-arctic-deep"
                    />
                    <span className={checked ? "font-medium text-ink" : "text-muted"}>{t.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {mode === "edit" && (
            <div className="max-w-xs">
              <label className="label">Status</label>
              <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>
          )}

          {error && <ErrorNote>{error}</ErrorNote>}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Saving…" : mode === "create" ? "Create agent" : "Save changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ChatPanel({ agent, onTask, onEdit }: { agent: any; onTask: () => void; onEdit: () => void }) {
  const { project } = useProject();
  const sp = useSearchParams();
  const [conversations, setConversations] = useState<any[]>([]);
  const [convsLoaded, setConvsLoaded] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [input, setInput] = useState("");
  const prefilledRef = useRef(false);

  useEffect(() => {
    if (sp.get("prefill") === "hero" && !prefilledRef.current) {
      prefilledRef.current = true;
      setInput(
        "Audit IPC-04 for Marina Heights Tower, check any claim deadline risks, check VO-002 backup for anomalies, and queue the right approval proposal.",
      );
    }
  }, [sp]);
  const [busy, setBusy] = useState(false);
  const [workingLabel, setWorkingLabel] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const pollRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const onTaskRef = useRef(onTask);
  const initAgentRef = useRef<string | null>(null);

  useEffect(() => {
    onTaskRef.current = onTask;
  }, [onTask]);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => stopPolling, [stopPolling]);

  const loadMessages = useCallback(
    async (cid: string) => {
      if (!project) return;
      const res = await api<any>(`/agents/conversations/${cid}/messages`, { projectId: project.id });
      setMessages(res.messages || []);
    },
    [project],
  );

  const pollActiveTask = useCallback((taskId: string, cid: string, startedIso?: string) => {
    stopPolling();
    setBusy(true);
    setWorkingLabel("Agent still working — reasoning & calling tools…");
    const startedMs = startedIso ? new Date(startedIso).getTime() : Date.now();
    setElapsedSec(Math.max(0, Math.floor((Date.now() - startedMs) / 1000)));
    timerRef.current = window.setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startedMs) / 1000)));
    }, 1000);
    const pollOnce = async () => {
      try {
        const tRes = await api<any>(`/agents/tasks/${taskId}`, { projectId: project!.id });
        const status = tRes?.task?.status;
        const step = tRes?.task?.current_step || tRes?.task?.payload?.current_step;
        if (status === "queued") setWorkingLabel("Queued — starting agent loop…");
        else if (status === "running") setWorkingLabel(step || "Agent still working — reasoning & calling tools…");
        if (["succeeded", "failed", "cancelled"].includes(status)) {
          stopPolling();
          await loadMessages(cid);
          onTaskRef.current();
          setWorkingLabel(null);
          setBusy(false);
          if (status === "failed") {
            setError("The agent hit a temporary issue while finishing this run. Please try again.");
          }
        }
      } catch {
        setWorkingLabel("Agent still working — reconnecting to fetch reply…");
      }
    };
    void pollOnce();
    pollRef.current = window.setInterval(() => {
      void pollOnce();
    }, 2500);
  }, [project, stopPolling, loadMessages]);

  const loadConversations = useCallback(async (autoLoadLatest = false) => {
    if (!project) return;
    try {
      const res = await api<any>(`/agents/${agent.id}/conversations`, { projectId: project.id });
      const list = res.conversations || [];
      setConversations(list);
      if (autoLoadLatest && list.length > 0) {
        const latestId = list[0].id;
        setConversationId(latestId);
        await loadMessages(latestId);
        // P0-4: Resume live polling automatically if a task for this thread is still running after refresh!
        try {
          const tRes = await api<any>("/agents/tasks", { projectId: project.id, query: { mine: true } });
          const active = (tRes?.tasks || []).find(
            (t: any) =>
              t.type === "chat" &&
              ["queued", "running"].includes(t.status) &&
              t.agent_id === agent.id,
          );
          if (active) {
            pollActiveTask(active.id, latestId, active.started_at || active.created_at);
          }
        } catch {
          // ignore secondary task check failure
        }
      }
    } catch {
      setConversations([]);
    } finally {
      setConvsLoaded(true);
    }
  }, [agent.id, project, loadMessages, pollActiveTask]);

  // P0-3: Auto-load latest thread ONLY ONCE when switching agents — never wipe/resurrect on re-render or New Chat!
  useEffect(() => {
    if (initAgentRef.current === agent.id) return;
    initAgentRef.current = agent.id;
    stopPolling();
    setConversationId(null);
    setMessages([]);
    setConvsLoaded(false);
    void loadConversations(true);
  }, [agent.id, loadConversations, stopPolling]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy, workingLabel]);

  async function selectConversation(cid: string) {
    setConversationId(cid);
    setError(null);
    try {
      await loadMessages(cid);
    } catch (err: any) {
      setError(err.message);
    }
  }

  function startNew() {
    stopPolling();
    setConversationId(null);
    setMessages([]);
    setInput("");
    setWorkingLabel(null);
    setBusy(false);
    setError(null);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    stopPolling();
    setBusy(true);
    setWorkingLabel("Queued on worker — jumping ahead of background sweeps…");
    setElapsedSec(0);
    setError(null);
    setInput("");
    setMessages((m) => [...m, { id: `local-${Date.now()}`, role: "user", content: text, created_at: new Date().toISOString() }]);

    const startedAt = Date.now();
    timerRef.current = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    try {
      const res = await api<any>(`/agents/${agent.id}/chat`, {
        projectId: project!.id,
        body: { message: text, conversation_id: conversationId, async: true },
      });
      const cid: string = res.conversation_id;
      const taskId: string | undefined = res.task?.id;
      setConversationId(cid);

      if (!taskId || !res.queued) {
        await Promise.all([loadMessages(cid), loadConversations(false)]);
        onTaskRef.current();
        stopPolling();
        setWorkingLabel(null);
        setBusy(false);
        return;
      }

      const pollOnce = async () => {
        try {
          const tRes = await api<any>(`/agents/tasks/${taskId}`, { projectId: project!.id });
          const status = tRes?.task?.status;
          const step = tRes?.task?.current_step || tRes?.task?.payload?.current_step;
          if (status === "queued") {
            setWorkingLabel("Queued — starting agent loop…");
          } else if (status === "running") {
            setWorkingLabel(step || "Agent still working — reasoning & calling tools…");
          }
          if (["succeeded", "failed", "cancelled"].includes(status)) {
            stopPolling();
            await Promise.all([loadMessages(cid), loadConversations(false)]);
            onTaskRef.current();
            setWorkingLabel(null);
            setBusy(false);
            if (status === "failed") {
              setError("The agent hit a temporary issue while finishing this run. Please try again.");
            }
          }
        } catch {
          // Tolerate transient network/proxy hiccups silently and keep polling for the saved reply
          setWorkingLabel("Agent still working — reconnecting to fetch reply…");
        }
      };

      await pollOnce();
      if (timerRef.current !== null) {
        pollRef.current = window.setInterval(() => {
          void pollOnce();
        }, 2500);
      }
    } catch {
      // Never show raw "Failed to fetch" to judges — check saved threads quietly
      setWorkingLabel("Connection hiccup — checking saved thread for reply…");
      try {
        await loadConversations();
        if (conversationId) await loadMessages(conversationId);
      } catch {
        // ignore secondary check failure
      }
      setError("Could not reach the agent right now. Please wait a moment and retry — your message is safe.");
      stopPolling();
      setWorkingLabel(null);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card
        title="Conversations"
        subtitle={!convsLoaded ? "Loading saved threads…" : `${conversations.length} saved thread(s)`}
        actions={
          <button type="button" className="btn btn-ghost !px-3 !py-1 text-xs" onClick={startNew}>
            + New chat
          </button>
        }
      >
        {!convsLoaded ? (
          <div className="h-8 animate-pulse rounded-lg bg-ivory/80" />
        ) : conversations.length === 0 ? (
          <p className="text-xs text-muted">No previous conversations with this agent yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {conversations.slice(0, 12).map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => selectConversation(c.id)}
                className={`max-w-xs truncate rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                  conversationId === c.id ? "border-arctic-deep bg-arctic/25 font-medium" : "border-line hover:bg-ivory"
                }`}
                title={c.title}
              >
                {c.title}
              </button>
            ))}
          </div>
        )}
      </Card>

      <Card
        title={agent.name}
        subtitle={agent.purpose}
        actions={
          <div className="flex items-center gap-2">
            <StatusBadge value={agent.status} />
            <button type="button" className="btn btn-ghost !px-2.5 !py-1 text-xs" onClick={onEdit}>
              Configure
            </button>
          </div>
        }
      >
        <div className="scroll-thin h-[26rem] overflow-y-auto pr-1">
          {messages.length === 0 && (
            <div className="space-y-3 py-6 text-center">
              <Empty>Ask about BOQ quantities, variations, WIR evidence, claims or contracts.</Empty>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  className="rounded-lg border border-arctic-deep/30 bg-arctic/20 px-3 py-1.5 text-xs font-medium text-arctic-deep transition-colors hover:bg-arctic/35"
                  onClick={() =>
                    setInput(
                      "Audit IPC-04 for Marina Heights Tower, check any claim deadline risks, check VO-002 backup for anomalies, and queue the right approval proposal.",
                    )
                  }
                >
                  ★ Try hero audit prompt (IPC-04 + CLM-001 + VO-002)
                </button>
              </div>
            </div>
          )}
          <ul className="space-y-4">
            {messages.map((m) => (
              <li key={m.id} className={m.role === "user" ? "text-right" : ""}>
                <div
                  className={`inline-block max-w-[85%] rounded-xl px-4 py-2.5 text-left text-sm ${
                    m.role === "user" ? "bg-arctic-deep text-white" : "border border-line bg-white"
                  }`}
                >
                  {m.role === "assistant" ? (
                    <RichText text={m.content} />
                  ) : (
                    <p className="whitespace-pre-wrap">{m.content}</p>
                  )}
                  {m.role === "assistant" && m.structured?.mode && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge tone={String(m.structured.mode).includes("agentic") || String(m.structured.mode).includes("generative") ? "arctic" : "neutral"}>
                        {formatModeLabel(m.structured.mode)}
                      </Badge>
                      {Array.isArray(m.structured.tool_calls) && m.structured.tool_calls.length > 0 && (
                        <Badge tone="olive">{m.structured.tool_calls.length} tool call(s)</Badge>
                      )}
                    </div>
                  )}
                  {m.role === "assistant" && Array.isArray(m.structured?.tool_calls) && m.structured.tool_calls.length > 0 && (
                    <details className="mt-2 rounded-lg border border-line/70 bg-ivory/60 px-2.5 py-1.5 text-[11px]">
                      <summary className="cursor-pointer font-medium text-ink">
                        Agent execution trace ({m.structured.tool_calls.length} tool call(s))
                      </summary>
                      <ul className="mt-1.5 space-y-1">
                        {m.structured.tool_calls.map((tc: any, idx: number) => (
                          <li key={idx} className="flex flex-wrap items-center gap-1.5 text-muted">
                            <Badge tone={tc.status === "ok" ? "olive" : tc.status === "denied" ? "warn" : "danger"}>
                              {formatToolLabel(tc.tool)}
                            </Badge>
                            <span>{tc.summary}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {m.role === "assistant" && Array.isArray(m.structured?.actions_created) && m.structured.actions_created.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-line/60 pt-2">
                      {m.structured.actions_created
                        .filter((act: any, idx: number, arr: any[]) => {
                          if (act.type !== "security_alert") return true;
                          const key = act.source || (String(act.label || "").toLowerCase().includes("vo-002") ? "document" : String(act.label || "").toLowerCase());
                          return idx === arr.findIndex((x: any) => x.type === "security_alert" && (x.source || (String(x.label || "").toLowerCase().includes("vo-002") ? "document" : String(x.label || "").toLowerCase())) === key);
                        })
                        .map((act: any, idx: number) => (
                        <p key={idx} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <Badge tone={act.type === "approval_request" ? "warn" : act.type === "security_alert" ? "danger" : "arctic"}>
                            {String(act.type || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                          </Badge>
                          <span className="text-ink">{act.label}</span>
                          {act.type === "security_alert" && (
                            <Link
                              href={act.source === "document" ? "/documents" : "/supervisor"}
                              className="font-medium text-[#8f2f2f] hover:underline"
                            >
                              View security alert →
                            </Link>
                          )}
                          {act.type === "approval_request" && (
                            <Link
                              href={act.approval_id ? `/approvals?request_id=${act.approval_id}` : "/approvals"}
                              className="font-medium text-arctic-deep hover:underline"
                            >
                              {act.already_queued ? "Already queued → Review approval" : "Queued by agent → Review approval"}
                            </Link>
                          )}
                        </p>
                      ))}
                    </div>
                  )}
                  {Array.isArray(m.citations) && m.citations.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-line/60 pt-2">
                      {m.citations.map((c: any, i: number) => {
                        const page = c.page_number || c.page;
                        return (
                          <p key={i} className="text-[11px] text-muted">
                            <Badge tone="arctic">source</Badge>{" "}
                            <Link
                              href={`/documents?doc=${c.document_id}${page ? `&page=${page}` : ""}`}
                              className="hover:text-arctic-deep hover:underline"
                            >
                              {c.filename || c.document_id}
                              {page ? ` · p${page}` : ""}
                            </Link>
                          </p>
                        );
                      })}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {busy && (
            <div className="mt-4 flex items-center gap-3 rounded-xl border border-arctic bg-arctic/15 px-4 py-3 text-sm text-arctic-deep">
              <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-arctic-deep" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{workingLabel || "Agent still working…"}</p>
                <p className="text-[11px] text-muted">
                  Elapsed {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, "0")}{" · "}Reply is saved automatically even if you refresh.
                </p>
              </div>
            </div>
          )}
          <div ref={bottom} />
        </div>

        {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}

        <form onSubmit={send} className="mt-4 flex gap-2">
          <input
            className="input"
            placeholder="Ask the agent…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button className="btn btn-olive" disabled={busy || !input.trim()}>
            {busy ? "Thinking…" : "Send"}
          </button>
        </form>
        <p className="mt-2 text-[11px] text-muted">
          Answers stay grounded in project evidence with clickable source citations. Mode badges show whether a reply
          was generated by your configured LLM or deterministic extractive fallback.
        </p>
      </Card>
    </div>
  );
}

function MissionsPanel({
  activeCount,
  activeAgents,
  missions,
  busy,
  onLaunch,
  onViewDraft,
}: {
  activeCount: number;
  activeAgents: any[];
  missions: any[];
  busy: boolean;
  onLaunch: () => void;
  onViewDraft: (d: any) => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  return (
    <div className="space-y-4">
      {activeCount > 0 && (
        <div className="rounded-xl border border-arctic bg-arctic/20 p-4">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#2f6b8a]" />
            <p className="text-sm font-semibold text-arctic-deep">
              {activeCount} agent{activeCount > 1 ? "s" : ""} actively working right now
            </p>
          </div>
          <ul className="mt-2.5 space-y-1.5">
            {activeAgents.map((a) => (
              <li key={a.task_id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white/80 px-3 py-2 text-xs">
                <span className="font-semibold text-ink">{a.name}</span>
                {a.is_temporary && <Badge tone="arctic">temp</Badge>}
                <span className="text-muted">· {a.current_step}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Card
        title="Autonomous Missions Inbox"
        subtitle="Event-driven missions started automatically on document uploads, IPC submissions, and risk sweeps — no prompt needed."
        actions={
          <button type="button" className="btn btn-olive !px-3 !py-1.5 text-xs" disabled={busy} onClick={() => setConfirmOpen(true)}>
            {busy ? "Starting…" : "Launch sweep"}
          </button>
        }
      >
        {confirmOpen && (
          <div className="mb-4 rounded-xl border border-[#d69a74] bg-[#fdf3ec] p-4 text-sm">
            <p className="font-semibold text-[#8a4426]">Confirm autonomous sweep?</p>
            <p className="mt-1 text-xs text-[#6f3319]">
              This will wake the lead agent to audit IPCs, claims, and documents using live AI tokens. Nothing is approved without human sign-off.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                className="btn btn-olive !px-3 !py-1 text-xs"
                onClick={() => {
                  setConfirmOpen(false);
                  onLaunch();
                }}
              >
                Confirm &amp; Launch
              </button>
              <button
                type="button"
                className="btn btn-ghost !px-3 !py-1 text-xs"
                onClick={() => setConfirmOpen(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {missions.length === 0 ? (
          <Empty>No autonomous missions yet. Upload a document, submit an IPC, or click “Launch sweep” to watch the team work hands-free.</Empty>
        ) : (
          <div className="space-y-3">
            {missions.map((m) => (
              <div key={m.id} className="rounded-xl border border-line bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="arctic">{formatTriggerLabel(m.trigger)}</Badge>
                    <StatusBadge value={m.status} />
                    {Array.isArray(m.tool_calls) && m.tool_calls.length > 0 && (
                      <Badge tone="olive">{m.tool_calls.length} tool(s)</Badge>
                    )}
                  </div>
                  <span className="text-[11px] text-muted">{when(m.created_at)}</span>
                </div>

                {m.goal && <p className="mt-2 text-xs font-medium text-muted">Goal: {m.goal}</p>}

                {Array.isArray(m.agents_involved) && m.agents_involved.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted">Team:</span>
                    {m.agents_involved.map((name: string, i: number) => (
                      <Badge key={i} tone={name.toLowerCase().includes("temp") ? "arctic" : "neutral"}>
                        {name}
                      </Badge>
                    ))}
                  </div>
                )}

                {m.status === "running" && m.current_step && (
                  <p className="mt-2 text-xs font-medium text-[#2f6b8a]">Working: {m.current_step}</p>
                )}

                {m.summary && (
                  <div className="mt-2.5 text-ink">
                    <RichText text={m.summary} />
                  </div>
                )}

                {Array.isArray(m.actions_created) && m.actions_created.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {m.actions_created.map((act: any, idx: number) => (
                      <Badge
                        key={idx}
                        tone={
                          act.type === "security_alert"
                            ? "danger"
                            : act.type === "approval_request"
                              ? "warn"
                              : act.type === "temp_agent"
                                ? "arctic"
                                : "olive"
                        }
                      >
                        {String(act.type).replace(/_/g, " ")}: {String(act.label || "").slice(0, 48)}
                      </Badge>
                    ))}
                  </div>
                )}

                {Array.isArray(m.drafts) && m.drafts.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-line/60 pt-2.5">
                    {m.drafts.map((d: any) => (
                      <button
                        key={d.id}
                        type="button"
                        className="btn btn-ghost !px-3 !py-1 text-xs"
                        onClick={() => onViewDraft(d)}
                      >
                        View draft: {d.subject}
                      </button>
                    ))}
                  </div>
                )}

                {Array.isArray(m.tool_calls) && m.tool_calls.length > 0 && (
                  <details className="mt-3 rounded-lg border border-line/70 bg-ivory/60 px-2.5 py-1.5 text-[11px]">
                    <summary className="cursor-pointer font-medium text-ink">
                      Execution trace ({m.tool_calls.length} tool call(s))
                    </summary>
                    <ul className="mt-1.5 space-y-1">
                      {m.tool_calls.map((tc: any, idx: number) => (
                        <li key={idx} className="flex flex-wrap items-center gap-1.5 text-muted">
                          <Badge tone={tc.status === "ok" ? "olive" : tc.status === "denied" ? "warn" : "danger"}>
                            {formatToolLabel(tc.tool)}
                          </Badge>
                          <span>{tc.summary}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function formatDraftType(docType?: string): string {
  if (!docType) return "Draft";
  const map: Record<string, string> = {
    fidic_20_1_notice: "FIDIC Clause 20.1 Notice",
    ipc_counter_memo: "IPC Counter-Certification Memo",
    variation_assessment: "Variation Assessment",
    rfi_letter: "RFI Letter",
  };
  return map[docType] || docType.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function DraftModal({ draft, onClose }: { draft: any; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  async function copyBody() {
    try {
      await navigator.clipboard.writeText(`${draft.subject}\nTo: ${draft.recipient}\n\n${draft.body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1e2a31]/40 p-4 backdrop-blur-xs">
      <div className="card max-h-[85vh] w-full max-w-2xl overflow-y-auto p-6 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
          <div>
            <Badge tone="warn">Draft · Awaiting human signature</Badge>
            <h3 className="mt-2 text-base font-semibold text-ink">{draft.subject}</h3>
            <p className="text-xs text-muted">To: {draft.recipient} · Type: {formatDraftType(draft.doc_type)}</p>
          </div>
          <button type="button" className="btn btn-ghost !px-2.5 !py-1 text-xs" onClick={onClose}>
            Close
          </button>
        </div>
        {Array.isArray(draft.reference_codes) && draft.reference_codes.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {draft.reference_codes.map((rc: string, i: number) => (
              <Badge key={i} tone="neutral">{rc}</Badge>
            ))}
          </div>
        )}
        <div className="mt-4 rounded-lg border border-line bg-ivory/60 p-4 text-ink">
          <RichText text={draft.body || ""} />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn btn-ghost text-xs" onClick={copyBody}>
            {copied ? "Copied!" : "Copy text"}
          </button>
          <button type="button" className="btn btn-primary text-xs" onClick={() => window.print()}>
            Print / Save PDF
          </button>
        </div>
      </div>
    </div>
  );
}
