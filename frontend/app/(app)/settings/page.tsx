"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import { Badge, Card, Empty, ErrorNote, Table, when } from "@/components/ui";

function formatRoleLabel(label?: string | null): string {
  if (!label) return "";
  return label
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bQs\b/g, "QS")
    .replace(/\bBoq\b/g, "BOQ")
    .replace(/\bWir\b/g, "WIR")
    .replace(/\bMir\b/g, "MIR");
}

function formatNumDisplay(v: any): string {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

export default function SettingsPage() {
  const { project, reload, selectProject, hasCap, accessReady } = useProject();
  const { user, organizations } = useAuth();
  const canManageProject = Boolean(user?.is_platform_admin || hasCap("project.manage"));
  const canManageTeam = Boolean(user?.is_platform_admin || hasCap("team.manage"));
  const canConfigApprovals = Boolean(user?.is_platform_admin || hasCap("approvals.configure"));
  const canCreateProject = Boolean(user?.is_platform_admin || hasCap("project.create"));
  const orgId = project?.organization_id || organizations[0]?.id;
  const { data: memberData, loading: membersLoading, reload: reloadMembers } = useApi<any>(
    project ? `/projects/${project.id}/members` : null,
    undefined,
    { deps: [project?.id] },
  );
  const { data: orgMemberData } = useApi<any>(
    orgId && canManageTeam ? `/orgs/${orgId}/members` : null,
    undefined,
    { projectScoped: false, deps: [orgId, canManageTeam] },
  );
  const { data: roleData } = useApi<any>(project ? `/projects/${project.id}/roles` : null, undefined, {
    deps: [project?.id],
  });
  const { data: chainData, reload: reloadChains } = useApi<any>(
    canConfigApprovals ? "/approvals/chains/config" : null,
    undefined,
    { deps: [project?.id, canConfigApprovals] },
  );

  const [form, setForm] = useState<any>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (project) {
      setForm({
        name: project.name,
        description: project.description || "",
        status: project.status,
        contract_value: project.contract_value ?? "",
        currency: project.currency,
        start_date: project.start_date ?? "",
        end_date: project.end_date ?? "",
        client_name: project.client_name ?? "",
        contractor_name: project.contractor_name ?? "",
        consultant_name: project.consultant_name ?? "",
        location: project.location ?? "",
        contract_type: project.contract_type ?? "",
        retention_percent: formatNumDisplay(project.retention_percent),
        vat_percent: formatNumDisplay(project.vat_percent),
      });
    }
  }, [project]);

  if (!project) return <PageHeader title="Settings" subtitle="Select a project first." />;

  const members: any[] = memberData?.members || memberData || [];
  const orgMembers: any[] = Array.isArray(orgMemberData) ? orgMemberData : [];
  const roles: any[] = roleData?.roles || [];
  const chains: any[] = chainData?.chains || [];

  function set(key: string, value: string) {
    setForm((f: any) => ({ ...f, [key]: value }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const body: any = { ...form };
      for (const k of Object.keys(body)) {
        if (body[k] === "") body[k] = null;
      }
      body.name = form.name;
      await api(`/projects/${project!.id}`, { method: "PATCH", body });
      await reload();
      setNotice("Project settings saved.");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title="Settings" subtitle="Project profile, commercial defaults and team access." />

      {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
      {notice && (
        <p className="mb-4 rounded-lg border border-line bg-ivory px-3 py-2 text-sm">{notice}</p>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <form onSubmit={save} className="xl:col-span-2">
          <Card
            title="Project profile"
            subtitle={canManageProject ? "Visible across the workspace" : "Read-only view — contact an owner or admin to edit project settings"}
            actions={!canManageProject && accessReady ? <Badge tone="neutral">Read-only</Badge> : undefined}
          >
            <fieldset disabled={!canManageProject} className="grid gap-4 sm:grid-cols-2 disabled:opacity-80">
              <Field label="Project name">
                <input className="input" value={form.name || ""} onChange={(e) => set("name", e.target.value)} required />
              </Field>
              <Field label="Status">
                <select className="input" value={form.status || ""} onChange={(e) => set("status", e.target.value)}>
                  {["planning", "active", "on_hold", "completed", "cancelled"].map((s) => (
                    <option key={s} value={s}>{s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}</option>
                  ))}
                </select>
              </Field>
              <Field label="Contract value (overall project)">
                <input className="input" type="number" step="0.01" value={form.contract_value ?? ""} onChange={(e) => set("contract_value", e.target.value)} />
                <p className="mt-1 text-[11px] text-muted">
                  {form.contract_value && !Number.isNaN(Number(form.contract_value))
                    ? `Formatted: ${form.currency || "AED"} ${Number(form.contract_value).toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · `
                    : ""}
                  Active BOQ package items are tracked separately on Dashboard &amp; Commercial.
                </p>
              </Field>
              <Field label="Currency">
                <input className="input" value={form.currency || ""} onChange={(e) => set("currency", e.target.value)} maxLength={3} />
              </Field>
              <Field label="Start date">
                <input className="input" type="date" value={form.start_date || ""} onChange={(e) => set("start_date", e.target.value)} />
              </Field>
              <Field label="End date">
                <input className="input" type="date" value={form.end_date || ""} onChange={(e) => set("end_date", e.target.value)} />
              </Field>
              <Field label="Client">
                <input className="input" value={form.client_name || ""} onChange={(e) => set("client_name", e.target.value)} />
              </Field>
              <Field label="Contractor">
                <input className="input" value={form.contractor_name || ""} onChange={(e) => set("contractor_name", e.target.value)} />
              </Field>
              <Field label="Consultant">
                <input className="input" value={form.consultant_name || ""} onChange={(e) => set("consultant_name", e.target.value)} />
              </Field>
              <Field label="Location">
                <input className="input" value={form.location || ""} onChange={(e) => set("location", e.target.value)} />
              </Field>
              <Field label="Retention %">
                <input className="input" type="number" step="0.01" value={form.retention_percent ?? ""} onChange={(e) => set("retention_percent", e.target.value)} />
              </Field>
              <Field label="VAT %">
                <input className="input" type="number" step="0.01" value={form.vat_percent ?? ""} onChange={(e) => set("vat_percent", e.target.value)} />
              </Field>
              <div className="sm:col-span-2">
                <label className="label">Description</label>
                <textarea className="input min-h-20" value={form.description || ""} onChange={(e) => set("description", e.target.value)} />
              </div>
            </fieldset>
            {canManageProject && (
              <div className="mt-4">
                <button className="btn btn-primary" disabled={saving}>
                  {saving ? "Saving…" : "Save changes"}
                </button>
              </div>
            )}
          </Card>
        </form>

        <div className="space-y-6">
          <Card title="Account">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Name</dt>
                <dd className="font-medium">{user?.full_name || "—"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Email</dt>
                <dd className="font-medium">{user?.email || "—"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Organizations</dt>
                <dd className="text-right">{organizations.map((o) => o.name).join(", ") || "—"}</dd>
              </div>
            </dl>
            <ChangePassword />
          </Card>

          {canManageTeam && (
            <Card title="Invite to organization" subtitle="Admin only — assigns org role and optional project role">
              <InviteForm organizationId={orgId} projectId={project.id} roles={roles} />
            </Card>
          )}

          {canCreateProject && (
            <Card title="Create project" subtitle="Add a new isolated project workspace">
              <CreateProjectForm
                organizationId={orgId}
                onCreated={async (id) => {
                  await reload();
                  selectProject(id);
                  setNotice("New project created and selected.");
                }}
              />
            </Card>
          )}
        </div>
      </div>

      <div className="mt-6">
        <TeamManager
          projectId={project.id}
          members={members}
          membersLoading={membersLoading && !memberData}
          orgMembers={orgMembers}
          roles={roles}
          currentUserId={user?.id}
          canManageTeam={canManageTeam}
          onChanged={reloadMembers}
        />
      </div>

      {canConfigApprovals && chains.length > 0 && (
        <div className="mt-6">
          <ApprovalChainsEditor projectId={project.id} chains={chains} roles={roles} onSaved={reloadChains} />
        </div>
      )}

      {roles.length > 0 && (
        <div className="mt-6">
          <Card title="Available project roles" subtitle="Effective permissions are the union of organization and project roles">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {roles.map((r: any) => (
                <div key={r.key} className="rounded-lg border border-line px-3 py-2.5">
                  <p className="text-sm font-medium">{formatRoleLabel(r.label || r.key)}</p>
                  {r.description && <p className="mt-0.5 text-xs text-muted">{r.description}</p>}
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
    </div>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/auth/password/change", { method: "POST", body: { current_password: current, new_password: next } });
      setMsg("Password changed.");
      setCurrent("");
      setNext("");
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-2 border-t border-line pt-4">
      <p className="label">Change password</p>
      <input className="input" type="password" placeholder="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      <input className="input" type="password" placeholder="New password (min 10 chars)" value={next} onChange={(e) => setNext(e.target.value)} required minLength={10} />
      <button className="btn btn-ghost w-full" disabled={busy}>{busy ? "Updating…" : "Update password"}</button>
      {msg && <p className="text-xs text-muted">{msg}</p>}
    </form>
  );
}

function InviteForm({ organizationId, projectId, roles }: { organizationId?: string; projectId?: string; roles: any[] }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [projectRole, setProjectRole] = useState("quantity_surveyor");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; link?: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!organizationId) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await api<any>(`/orgs/${organizationId}/invitations`, {
        method: "POST",
        body: {
          email,
          role,
          project_id: projectRole ? projectId : null,
          project_role: projectRole || null,
        },
      });
      const token = res.invite_token || res.token;
      const link = token && typeof window !== "undefined" ? `${window.location.origin}/register?invite=${encodeURIComponent(token)}` : undefined;
      setResult({ text: token ? `Invite created. Token: ${token}` : "Invitation created.", link });
      setEmail("");
    } catch (err: any) {
      setResult({ text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <input className="input" type="email" placeholder="colleague@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="member">Org role: member</option>
        <option value="admin">Org role: admin</option>
      </select>
      <select className="input" value={projectRole} onChange={(e) => setProjectRole(e.target.value)}>
        <option value="">No initial project role</option>
        {(roles.length > 0 ? roles : [{ key: "project_manager" }, { key: "quantity_surveyor" }, { key: "site_engineer" }, { key: "viewer" }]).map((r: any) => (
          <option key={r.key} value={r.key}>Project role: {r.name || r.key.replace(/_/g, " ")}</option>
        ))}
      </select>
      <button className="btn btn-olive w-full" disabled={busy || !organizationId}>
        {busy ? "Creating…" : "Create invite"}
      </button>
      {result && (
        <div className="break-all rounded-lg border border-line bg-ivory px-2 py-1.5 text-[11px] text-muted">
          <p>{result.text}</p>
          {result.link && (
            <button
              type="button"
              className="mt-1 font-medium text-arctic-deep underline"
              onClick={() => void navigator.clipboard?.writeText(result.link!)}
            >
              Copy invite link
            </button>
          )}
        </div>
      )}
    </form>
  );
}

function CreateProjectForm({ organizationId, onCreated }: { organizationId?: string; onCreated: (id: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [currency, setCurrency] = useState("AED");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!organizationId) return;
    setBusy(true);
    setMsg(null);
    try {
      const created = await api<any>("/projects", {
        method: "POST",
        body: { organization_id: organizationId, name, code: code.toUpperCase(), currency },
      });
      setName("");
      setCode("");
      await onCreated(created.id);
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <input className="input" placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} required />
      <div className="grid grid-cols-2 gap-2">
        <input className="input" placeholder="Code (e.g. DXB-02)" value={code} onChange={(e) => setCode(e.target.value)} required minLength={2} />
        <input className="input" placeholder="AED" value={currency} onChange={(e) => setCurrency(e.target.value)} maxLength={3} />
      </div>
      <button className="btn btn-primary w-full" disabled={busy || !organizationId}>
        {busy ? "Creating…" : "Create project"}
      </button>
      {msg && <p className="text-xs text-[#8f2f2f]">{msg}</p>}
    </form>
  );
}

function TeamManager({
  projectId,
  members,
  membersLoading,
  orgMembers,
  roles,
  currentUserId,
  canManageTeam,
  onChanged,
}: {
  projectId: string;
  members: any[];
  membersLoading?: boolean;
  orgMembers: any[];
  roles: any[];
  currentUserId?: string;
  canManageTeam: boolean;
  onChanged: () => Promise<void>;
}) {
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState("quantity_surveyor");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const memberIds = new Set(members.map((m) => m.user_id));
  const addable = orgMembers.filter((m) => !memberIds.has(m.user_id));
  const roleOptions = roles.length > 0 ? roles : [{ key: "project_manager", name: "Project Manager" }, { key: "quantity_surveyor", name: "Quantity Surveyor" }, { key: "site_engineer", name: "Site Engineer" }, { key: "viewer", name: "Viewer" }];

  async function addMember(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return;
    setBusy(true);
    setMsg(null);
    try {
      await api(`/projects/${projectId}/members`, { method: "POST", body: { user_id: userId, role } });
      setUserId("");
      await onChanged();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(memberUserId: string, nextRole: string) {
    setBusy(true);
    setMsg(null);
    try {
      await api(`/projects/${projectId}/members/${memberUserId}`, {
        method: "PATCH",
        body: { user_id: memberUserId, role: nextRole },
      });
      await onChanged();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(memberUserId: string) {
    setBusy(true);
    setMsg(null);
    try {
      await api(`/projects/${projectId}/members/${memberUserId}`, { method: "DELETE" });
      await onChanged();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Project team"
      subtitle={membersLoading ? "Loading team…" : `${members.length} member(s)`}
      actions={!canManageTeam ? <Badge tone="neutral">Read-only</Badge> : undefined}
    >
      {msg && <div className="mb-3"><ErrorNote>{msg}</ErrorNote></div>}

      {canManageTeam && addable.length > 0 && (
        <form onSubmit={addMember} className="mb-4 flex flex-wrap gap-2">
          <select className="input min-w-48 flex-1" value={userId} onChange={(e) => setUserId(e.target.value)} required>
            <option value="">Add org member…</option>
            {addable.map((m) => (
              <option key={m.user_id} value={m.user_id}>{m.full_name} ({m.email})</option>
            ))}
          </select>
          <select className="input w-48" value={role} onChange={(e) => setRole(e.target.value)}>
            {roleOptions.map((r) => (
              <option key={r.key} value={r.key}>{r.name || r.key.replace(/_/g, " ")}</option>
            ))}
          </select>
          <button className="btn btn-olive" disabled={busy || !userId}>Add</button>
        </form>
      )}

      {membersLoading ? (
        <div className="h-16 animate-pulse rounded-lg bg-ivory/80" />
      ) : members.length === 0 ? (
        <Empty>No project members.</Empty>
      ) : (
        <Table head={canManageTeam ? ["Name", "Email", "Role", "Joined", ""] : ["Name", "Email", "Role", "Joined"]}>
          {members.map((m: any) => (
            <tr key={m.user_id} className="border-b border-line/70">
              <td className="px-3 py-2 font-medium">{m.full_name}</td>
              <td className="px-3 py-2 text-muted">{m.email}</td>
              <td className="px-3 py-2">
                {canManageTeam ? (
                  <select
                    className="input !py-1 text-xs"
                    value={m.role}
                    disabled={busy}
                    onChange={(e) => changeRole(m.user_id, e.target.value)}
                  >
                    {roleOptions.map((r) => (
                      <option key={r.key} value={r.key}>{formatRoleLabel(r.name || r.label || r.key)}</option>
                    ))}
                  </select>
                ) : (
                  <Badge tone="neutral">{formatRoleLabel(m.role)}</Badge>
                )}
              </td>
              <td className="px-3 py-2 text-muted">{when(m.created_at)}</td>
              {canManageTeam && (
                <td className="px-3 py-2 text-right">
                  {m.user_id !== currentUserId && (
                    <button
                      type="button"
                      className="btn btn-ghost !px-2.5 !py-1 text-xs !text-[#8f2f2f]"
                      disabled={busy}
                      onClick={() => removeMember(m.user_id)}
                    >
                      Remove
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

function ApprovalChainsEditor({
  projectId,
  chains,
  roles,
  onSaved,
}: {
  projectId: string;
  chains: any[];
  roles: any[];
  onSaved: () => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState(chains[0]?.id || "");
  const [steps, setSteps] = useState<{ name: string; role_required: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const chain = chains.find((c) => c.id === selectedId) || chains[0];
    if (chain) {
      setSelectedId(chain.id);
      setSteps((chain.steps || []).map((s: any) => ({ name: s.name, role_required: s.role_required })));
    }
  }, [selectedId, chains]);

  const roleOptions = roles.length > 0 ? roles : [{ key: "quantity_surveyor", name: "Quantity Surveyor" }, { key: "project_manager", name: "Project Manager" }, { key: "commercial_director", name: "Commercial Director" }];

  async function saveChain() {
    if (!selectedId || steps.length === 0) return;
    setBusy(true);
    setMsg(null);
    try {
      await api(`/approvals/chains/${selectedId}/steps`, {
        method: "PUT",
        projectId,
        body: { steps },
      });
      setMsg("Approval chain saved.");
      await onSaved();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Approval chain configuration" subtitle="Sequential review steps per request type">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select className="input max-w-sm" value={selectedId} onChange={(e) => { setSelectedId(e.target.value); setMsg(null); }}>
          {chains.map((c) => (
            <option key={c.id} value={c.id}>{c.name} ({c.request_type})</option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-ghost text-xs"
          onClick={() => setSteps((s) => [...s, { name: `Step ${s.length + 1}`, role_required: roleOptions[0]?.key || "project_manager" }])}
        >
          + Add step
        </button>
      </div>

      <div className="space-y-2">
        {steps.map((step, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <span className="w-6 text-xs font-semibold text-muted">{i + 1}.</span>
            <input
              className="input min-w-44 flex-1"
              value={step.name}
              onChange={(e) => setSteps((arr) => arr.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)))}
            />
            <select
              className="input w-48"
              value={step.role_required}
              onChange={(e) => setSteps((arr) => arr.map((x, idx) => (idx === i ? { ...x, role_required: e.target.value } : x)))}
            >
              {roleOptions.map((r) => (
                <option key={r.key} value={r.key}>{r.name || r.key.replace(/_/g, " ")}</option>
              ))}
            </select>
            {steps.length > 1 && (
              <button
                type="button"
                className="btn btn-ghost !px-2 !py-1 text-xs !text-[#8f2f2f]"
                onClick={() => setSteps((arr) => arr.filter((_, idx) => idx !== i))}
              >
                Remove
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={saveChain}>
          {busy ? "Saving…" : "Save chain"}
        </button>
        {msg && <span className="text-xs text-muted">{msg}</span>}
      </div>
    </Card>
  );
}
