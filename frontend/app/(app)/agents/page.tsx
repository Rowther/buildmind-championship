"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { api } from "@/lib/api";
import { Badge, Card, Empty, ErrorNote, Spinner, StatusBadge, when } from "@/components/ui";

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
];

export default function AgentsPage() {
  const { project } = useProject();
  const { data, loading, reload } = useApi<any>("/agents", undefined, { deps: [project?.id] });
  const { data: templates } = useApi<any>("/agents/templates", undefined, { deps: [project?.id] });
  const { data: taskData, reload: reloadTasks } = useApi<any>("/agents/tasks", { mine: true }, { deps: [project?.id] });

  const [selected, setSelected] = useState<any>(null);
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [watchdogResult, setWatchdogResult] = useState<any>(null);

  const agents: any[] = data?.agents || [];
  const personal = agents.filter((a) => a.kind === "personal");
  const specialists = agents.filter((a) => a.kind === "specialist");
  const tasks: any[] = taskData?.tasks || [];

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
      await reloadTasks();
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
        subtitle="Create custom AI specialists, define their purpose and instructions, and run autonomous audits with citations."
        actions={
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ghost" disabled={busy} onClick={runWatchdog}>
              {busy ? "Scanning…" : "Run Risk Watchdog"}
            </button>
            <Link href="/office" className="btn btn-ghost">
              View 3D Office
            </Link>
            <button className="btn btn-primary" onClick={() => setModalMode("create")}>
              + New agent
            </button>
          </div>
        }
      />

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
            {personal.map((a) => (
              <button
                key={a.id}
                onClick={() => setSelected(a)}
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
                  onClick={() => setSelected(a)}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    selected?.id === a.id ? "border-olive bg-olive/10" : "border-line hover:bg-ivory"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-medium">{a.name}</p>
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
                    <span className="text-xs font-medium">{t.type.replace(/_/g, " ")}</span>
                    <StatusBadge value={t.status} />
                  </div>
                  {t.result_summary && <p className="mt-1 line-clamp-2 text-xs text-muted">{t.result_summary}</p>}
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

        <div className="lg:col-span-2">
          {selected ? (
            <ChatPanel
              agent={selected}
              onTask={reloadTasks}
              onEdit={() => setModalMode("edit")}
            />
          ) : (
            <Card title="Select an agent" subtitle="Choose your personal agent or a specialist to start a conversation">
              <Empty>Conversations stay grounded in project documents with citations.</Empty>
            </Card>
          )}
        </div>
      </div>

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
  const [conversations, setConversations] = useState<any[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    if (!project) return;
    try {
      const res = await api<any>(`/agents/${agent.id}/conversations`, { projectId: project.id });
      setConversations(res.conversations || []);
    } catch {
      setConversations([]);
    }
  }, [agent.id, project]);

  const loadMessages = useCallback(
    async (cid: string) => {
      if (!project) return;
      const res = await api<any>(`/agents/conversations/${cid}/messages`, { projectId: project.id });
      setMessages(res.messages || []);
    },
    [project],
  );

  useEffect(() => {
    setConversationId(null);
    setMessages([]);
    void loadConversations();
  }, [agent.id, loadConversations]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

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
    setConversationId(null);
    setMessages([]);
    setError(null);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    setInput("");
    setMessages((m) => [...m, { id: `local-${Date.now()}`, role: "user", content: text, created_at: new Date().toISOString() }]);
    try {
      const res = await api<any>(`/agents/${agent.id}/chat`, {
        projectId: project!.id,
        body: { message: text, conversation_id: conversationId },
      });
      setConversationId(res.conversation_id);
      await Promise.all([loadMessages(res.conversation_id), loadConversations()]);
      onTask();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card
        title="Conversations"
        subtitle={`${conversations.length} saved thread(s)`}
        actions={
          <button type="button" className="btn btn-ghost !px-3 !py-1 text-xs" onClick={startNew}>
            + New chat
          </button>
        }
      >
        {conversations.length === 0 ? (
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
          {messages.length === 0 && <Empty>Ask about BOQ quantities, variations, WIR evidence, claims or contracts.</Empty>}
          <ul className="space-y-4">
            {messages.map((m) => (
              <li key={m.id} className={m.role === "user" ? "text-right" : ""}>
                <div
                  className={`inline-block max-w-[85%] rounded-xl px-4 py-2.5 text-left text-sm ${
                    m.role === "user" ? "bg-arctic-deep text-white" : "border border-line bg-white"
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.content}</p>
                  {m.role === "assistant" && m.structured?.mode && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge tone={String(m.structured.mode).includes("agentic") || String(m.structured.mode).includes("generative") ? "arctic" : "neutral"}>
                        {String(m.structured.mode)}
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
                              {tc.tool}
                            </Badge>
                            <span>{tc.summary}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {m.role === "assistant" && Array.isArray(m.structured?.actions_created) && m.structured.actions_created.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-line/60 pt-2">
                      {m.structured.actions_created.map((act: any, idx: number) => (
                        <p key={idx} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <Badge tone={act.type === "approval_request" ? "warn" : "arctic"}>
                            {act.type.replace(/_/g, " ")}
                          </Badge>
                          <span className="text-ink">{act.label}</span>
                          {act.type === "approval_request" && (
                            <Link href="/approvals" className="font-medium text-arctic-deep hover:underline">
                              Review approval →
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
