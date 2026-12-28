"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useProject } from "@/lib/project";
import { api, getToken } from "@/lib/api";
import type { Notification } from "@/lib/types";
import { Badge, ErrorNote, Spinner } from "./ui";
import { GuidedTutorial, triggerReplayTutorial } from "./GuidedTutorial";

const NAV: { href: string; label: string; group: string; cap?: string }[] = [
  { href: "/dashboard", label: "Dashboard", group: "Overview" },
  { href: "/office", label: "Agents Office", group: "Overview" },
  { href: "/timeline", label: "Project Timeline", group: "Overview" },
  { href: "/commercial", label: "Commercial", group: "Control" },
  { href: "/site", label: "Site Records", group: "Control" },
  { href: "/approvals", label: "Approvals", group: "Control" },
  { href: "/documents", label: "Documents & Brain", group: "Knowledge" },
  { href: "/agents", label: "Agents", group: "Knowledge" },
  { href: "/supervisor", label: "Supervisor Console", group: "Knowledge", cap: "supervisor.console" },
  { href: "/notifications", label: "Notifications", group: "Governance" },
  { href: "/audit", label: "Audit Trail", group: "Governance", cap: "audit.view" },
  { href: "/settings", label: "Settings", group: "Governance" },
  { href: "/tutorial", label: "Tutorial", group: "Help" },
];

function formatSidebarRole(roles: string[], isPlatformAdmin: boolean): string {
  if (isPlatformAdmin) return "Owner · Admin";
  const map: Record<string, string> = {
    org_owner: "Owner",
    org_admin: "Admin",
    supervisor: "Supervisor",
    project_manager: "Project Manager",
    senior_qs: "Senior QS",
    qs: "Quantity Surveyor",
    consultant: "Consultant",
    resident_engineer: "Resident Engineer",
    site_engineer: "Site Engineer",
    document_controller: "Document Controller",
    contractor_rep: "Contractor Rep",
    read_only_auditor: "Auditor (Read-Only)",
  };
  for (const r of roles) {
    if (map[r]) return map[r];
  }
  return roles[0] ? roles[0].replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Team Member";
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, organizations, logout, ready } = useAuth();
  const { projects, project, selectProject, reload: reloadProjects, ready: projReady, accessReady, roles, hasCap } = useProject();
  const canCreateProject = Boolean(user?.is_platform_admin || hasCap("project.create"));
  const pathname = usePathname();
  const router = useRouter();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [liveStatus, setLiveStatus] = useState<{ active_count: number; active_agents: any[] }>({ active_count: 0, active_agents: [] });
  const [navOpen, setNavOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  // P0-1: Defeat browser bfcache so Back/Forward after logout never renders cached private pages
  useEffect(() => {
    const enforceAuth = () => {
      if (!getToken()) {
        window.location.replace("/login");
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted || !getToken()) enforceAuth();
    };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("popstate", enforceAuth);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("popstate", enforceAuth);
    };
  }, []);

  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!user || !project) {
      setLiveStatus({ active_count: 0, active_agents: [] });
      return;
    }
    let active = true;
    const loadNotes = () => {
      if (!active) return;
      api<{ notifications: Notification[] }>("/notifications", { projectId: project.id, query: { unread_only: true } })
        .then((r) => active && setNotifications(r.notifications || []))
        .catch(() => undefined);
    };
    const loadLive = () => {
      if (!active) return;
      api<{ active_count: number; active_agents: any[] }>("/agents/live-status", { projectId: project.id })
        .then((r) => active && setLiveStatus({ active_count: r.active_count || 0, active_agents: r.active_agents || [] }))
        .catch(() => undefined);
    };
    loadNotes();
    loadLive();
    const notesTimer = window.setInterval(loadNotes, 20000);
    const liveTimer = window.setInterval(loadLive, 3500);
    return () => {
      active = false;
      window.clearInterval(notesTimer);
      window.clearInterval(liveTimer);
    };
  }, [user, project, pathname]);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof NAV>();
    for (const item of NAV) {
      if (item.cap && !user?.is_platform_admin && !hasCap(item.cap)) continue;
      if (!map.has(item.group)) map.set(item.group, []);
      map.get(item.group)!.push(item);
    }
    return [...map.entries()];
  }, [hasCap, user?.is_platform_admin]);

  if (!ready || !projReady) {
    return (
      <main className="grid min-h-screen place-items-center">
        <Spinner />
      </main>
    );
  }
  if (!user || !getToken()) return null;

  return (
    <div className="flex min-h-screen">
      {navOpen && (
        <div
          className="fixed inset-0 z-20 bg-ink/35 backdrop-blur-[1px] lg:hidden"
          onClick={() => setNavOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        className={`fixed z-30 flex h-full w-64 flex-col border-r border-line bg-white transition-transform lg:static lg:translate-x-0 ${
          navOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <Link
            href="/dashboard"
            className="text-base font-semibold tracking-tight"
            onClick={() => setNavOpen(false)}
          >
            BuildMind
          </Link>
          <div className="lg:hidden">
            <button
              className="btn btn-ghost !px-2 !py-1 text-xs"
              onClick={() => setNavOpen(false)}
            >
              Close
            </button>
          </div>
        </div>

        <div className="border-b border-line px-4 py-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label className="label !mb-0" htmlFor="project">
              Active project
            </label>
            {canCreateProject && (
              <button
                type="button"
                onClick={() => setNewProjectOpen(true)}
                className="rounded-md bg-arctic/30 px-2 py-0.5 text-[11px] font-semibold text-arctic-deep transition-colors hover:bg-arctic/50"
              >
                + New
              </button>
            )}
          </div>
          {projects.length === 0 ? (
            <button
              type="button"
              onClick={() => setNewProjectOpen(true)}
              className="btn btn-primary mt-1 w-full text-xs"
            >
              + Create first project
            </button>
          ) : (
            <select
              id="project"
              className="input"
              value={project?.id ?? ""}
              onChange={(e) => selectProject(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.code}
                </option>
              ))}
            </select>
          )}
          {organizations[0] && (
            <p className="mt-2 text-[11px] text-muted">{organizations[0].name}</p>
          )}
        </div>

        <nav className="scroll-thin flex-1 overflow-y-auto px-3 py-3">
          {grouped.map(([group, items]) => (
            <div key={group} className="mb-4">
              <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted">
                {group}
              </p>
              {items.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setNavOpen(false)}
                    className={`mb-0.5 flex items-center justify-between rounded-lg px-2.5 py-2 text-sm transition-colors ${
                      active ? "bg-arctic/35 font-semibold text-arctic-deep" : "text-ink hover:bg-ivory"
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.href === "/notifications" && notifications.length > 0 && (
                      <Badge tone="solid">{notifications.length}</Badge>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="border-t border-line px-4 py-3">
          <Link
            href="/agents?tab=missions"
            onClick={() => setNavOpen(false)}
            className={`mb-2.5 flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
              liveStatus.active_count > 0
                ? "border-arctic bg-arctic/25 text-arctic-deep"
                : "border-line bg-ivory/70 text-muted hover:bg-ivory"
            }`}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                liveStatus.active_count > 0 ? "animate-pulse bg-[#2f6b8a]" : "bg-[#8b9a94]"
              }`}
            />
            <span className="truncate">
              {liveStatus.active_count > 0
                ? `${liveStatus.active_count} agent${liveStatus.active_count > 1 ? "s" : ""} working live`
                : "Autopilot standing by"}
            </span>
          </Link>
          <p className="truncate text-sm font-medium">{user.full_name}</p>
          <p className="truncate text-xs text-muted">{user.email}</p>
          <div className="mt-2">
            {accessReady || user.is_platform_admin ? (
              <Badge tone={user.is_platform_admin ? "arctic" : "neutral"}>
                {formatSidebarRole(roles, Boolean(user.is_platform_admin))}
              </Badge>
            ) : (
              <span className="inline-block h-5 w-24 animate-pulse rounded-full bg-ivory" />
            )}
          </div>
          <button
            type="button"
            className="btn btn-ghost mt-3 w-full text-xs"
            onClick={() => {
              const isOwnerLike = Boolean(user.is_platform_admin || hasCap("supervisor.console") || hasCap("project.manage"));
              triggerReplayTutorial(user.id, isOwnerLike ? "owner" : "qs");
              setNavOpen(false);
            }}
          >
            Replay tutorial
          </button>
          <button
            className="btn btn-ghost mt-2 w-full text-xs"
            onClick={() => {
              setLiveStatus({ active_count: 0, active_agents: [] });
              setNotifications([]);
              if (typeof window !== "undefined") {
                window.localStorage.removeItem("buildmind.projectId");
                window.localStorage.removeItem("buildmind.token");
                window.sessionStorage.clear();
              }
              void logout().finally(() => {
                // Hard full-page navigation clears Next.js router cache so Back never leaks Owner Settings!
                window.location.replace("/login");
              });
            }}
          >
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-line bg-white px-4 py-3 lg:hidden">
          <button className="btn btn-ghost !px-2 !py-1" onClick={() => setNavOpen(true)}>
            Menu
          </button>
          <span className="text-sm font-semibold">BuildMind</span>
        </header>
        <main className="scroll-thin min-w-0 flex-1 overflow-x-hidden p-4 lg:p-8">
          {liveStatus.active_count > 0 && (
            <Link
              href="/agents?tab=missions"
              className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-arctic bg-white px-4 py-2.5 text-xs shadow-sm transition-colors hover:bg-arctic/10"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-[#2f6b8a]" />
                <span className="shrink-0 font-semibold text-arctic-deep">
                  {liveStatus.active_count} AI agent{liveStatus.active_count > 1 ? "s" : ""} working
                </span>
                <span className="truncate text-muted">
                  {liveStatus.active_agents
                    .map((a) => `${a.is_temporary ? "[TEMP] " : ""}${a.name}: ${a.current_step}`)
                    .join("  ·  ")}
                </span>
              </div>
              <span className="shrink-0 font-medium text-arctic-deep">View live mission →</span>
            </Link>
          )}
          {children}
        </main>
      </div>

      <GuidedTutorial />

      {newProjectOpen && (
        <CreateProjectModal
          organizationId={organizations[0]?.id}
          onClose={() => setNewProjectOpen(false)}
          onCreated={async (id) => {
            await reloadProjects();
            selectProject(id);
            setNewProjectOpen(false);
          }}
        />
      )}
    </div>
  );
}

function CreateProjectModal({
  organizationId,
  onClose,
  onCreated,
}: {
  organizationId?: string;
  onClose: () => void;
  onCreated: (id: string) => Promise<void>;
}) {
  const [form, setForm] = useState({
    name: "",
    code: "",
    currency: "AED",
    contract_value: "",
    client_name: "",
    contractor_name: "",
    consultant_name: "",
    location: "",
    start_date: "",
    end_date: "",
    contract_type: "FIDIC Red Book",
    description: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!organizationId) {
      setError("No organization found for your account.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        organization_id: organizationId,
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        currency: form.currency.trim().toUpperCase() || "AED",
      };
      for (const k of ["client_name", "contractor_name", "consultant_name", "location", "contract_type", "description", "start_date", "end_date"] as const) {
        if (form[k].trim()) payload[k] = form[k].trim();
      }
      if (form.contract_value.trim()) payload.contract_value = form.contract_value.trim();
      const created = await api<{ id: string }>("/projects", { method: "POST", body: payload });
      await onCreated(created.id);
    } catch (err: any) {
      setError(err.message || "Could not create project");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]">
      <div className="card max-h-[92vh] w-full max-w-xl overflow-y-auto p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Create new project</h2>
            <p className="text-xs text-muted">Each project gets an isolated document brain, AI agent floor, and approval chains.</p>
          </div>
          <button type="button" className="btn btn-ghost !px-2.5 !py-1 text-xs" onClick={onClose}>
            Close
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="label">Project name *</label>
              <input className="input" required placeholder="e.g. Creekside Residences Tower B" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="label">Project code *</label>
              <input className="input uppercase" required minLength={2} placeholder="CRB-01" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label">Contract value</label>
              <input className="input" type="number" step="0.01" placeholder="125000000" value={form.contract_value} onChange={(e) => setForm({ ...form, contract_value: e.target.value })} />
            </div>
            <div>
              <label className="label">Currency</label>
              <input className="input uppercase" maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} />
            </div>
            <div>
              <label className="label">Contract form</label>
              <input className="input" value={form.contract_type} onChange={(e) => setForm({ ...form, contract_type: e.target.value })} />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label">Client</label>
              <input className="input" placeholder="Emaar / Aldar" value={form.client_name} onChange={(e) => setForm({ ...form, client_name: e.target.value })} />
            </div>
            <div>
              <label className="label">Contractor</label>
              <input className="input" placeholder="Main contractor" value={form.contractor_name} onChange={(e) => setForm({ ...form, contractor_name: e.target.value })} />
            </div>
            <div>
              <label className="label">Consultant</label>
              <input className="input" placeholder="Lead consultant" value={form.consultant_name} onChange={(e) => setForm({ ...form, consultant_name: e.target.value })} />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label">Location</label>
              <input className="input" placeholder="Dubai, UAE" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            </div>
            <div>
              <label className="label">Start date</label>
              <input className="input" type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
            </div>
            <div>
              <label className="label">Planned end</label>
              <input className="input" type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
            </div>
          </div>

          <div>
            <label className="label">Scope summary</label>
            <textarea className="input min-h-16" placeholder="Brief overview of the works and key deliverables…" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>

          {error && <ErrorNote>{error}</ErrorNote>}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Creating…" : "Create project"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}
