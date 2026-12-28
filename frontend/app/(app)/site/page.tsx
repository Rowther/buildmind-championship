"use client";

import { useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { api } from "@/lib/api";
import { Badge, Card, Empty, ErrorNote, Spinner, StatusBadge, Table, day, money, num, when } from "@/components/ui";

const TABS = ["WIR", "MIR", "Claims", "Drawings"] as const;
type Tab = (typeof TABS)[number];

export default function SitePage() {
  const [tab, setTab] = useState<Tab>("WIR");
  const { project } = useProject();
  if (!project) return <PageHeader title="Site Records" subtitle="Select a project first." />;

  return (
    <>
      <PageHeader
        title="Site records"
        subtitle="Work inspection, material inspection, claims and drawings — the evidence layer the payment engine trusts."
      />
      <div className="mb-5 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`btn ${tab === t ? "btn-primary" : "btn-ghost"}`}>
            {t}
          </button>
        ))}
      </div>
      {tab === "WIR" && <WirPanel projectId={project.id} />}
      {tab === "MIR" && <MirPanel projectId={project.id} />}
      {tab === "Claims" && <ClaimsPanel projectId={project.id} />}
      {tab === "Drawings" && <DrawingsPanel projectId={project.id} />}
    </>
  );
}

function Field({ label, value, onChange, required }: { label: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input className="input" value={value} onChange={(e) => onChange(e.target.value)} required={required} />
    </div>
  );
}

function BoqSelect({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: any[] }) {
  return (
    <div>
      <label className="label">BOQ item</label>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— none —</option>
        {items.map((b) => (
          <option key={b.id} value={b.id}>
            {b.item_code} · {b.description}
          </option>
        ))}
      </select>
    </div>
  );
}

function WirPanel({ projectId }: { projectId: string }) {
  const { hasCap } = useProject();
  const canCreateWir = hasCap("wir.create");
  const { data, error, loading, reload } = useApi<any>("/wir", undefined, { deps: [projectId] });
  const { data: boq } = useApi<any>("/boq", undefined, { deps: [projectId] });
  const [form, setForm] = useState({ wir_number: "", activity: "", unit: "m2", submitted_quantity: "", approved_quantity: "", boq_item_id: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/wir", {
        projectId,
        body: {
          ...form,
          inspected_quantity: form.submitted_quantity,
          status: "approved",
        },
      });
      setForm({ wir_number: "", activity: "", unit: "m2", submitted_quantity: "", approved_quantity: "", boq_item_id: "" });
      await reload();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  const rows: any[] = data?.wirs || [];
  return (
    <div className={canCreateWir ? "grid gap-6 lg:grid-cols-3" : "grid gap-6"}>
      {canCreateWir && (
      <Card title="Raise WIR" className="lg:col-span-1">
        <form onSubmit={create} className="space-y-3">
          <Field label="WIR number" value={form.wir_number} onChange={(v) => setForm({ ...form, wir_number: v })} required />
          <Field label="Activity" value={form.activity} onChange={(v) => setForm({ ...form, activity: v })} required />
          <BoqSelect value={form.boq_item_id} onChange={(v) => setForm({ ...form, boq_item_id: v })} items={boq?.items || []} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Unit" value={form.unit} onChange={(v) => setForm({ ...form, unit: v })} />
            <Field label="Quantity" value={form.submitted_quantity} onChange={(v) => setForm({ ...form, submitted_quantity: v })} required />
          </div>
          {msg && <ErrorNote>{msg}</ErrorNote>}
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Saving…" : "Record inspection"}</button>
        </form>
      </Card>
      )}
      <Card title="Work inspection requests" className={canCreateWir ? "lg:col-span-2" : ""}>
        {error && <ErrorNote>{error}</ErrorNote>}
        {loading && !data && <Spinner />}
        {data && rows.length === 0 && <Empty>No WIRs recorded.</Empty>}
        {rows.length > 0 && (
          <Table head={["Number", "Activity", "Status", "Submitted", "Approved", "Date"]}>
            {rows.map((w) => (
              <tr key={w.id} className="border-b border-line/70">
                <td className="px-3 py-2 font-medium">{w.wir_number}</td>
                <td className="px-3 py-2">{w.activity}</td>
                <td className="px-3 py-2"><StatusBadge value={w.status} /></td>
                <td className="px-3 py-2 tabular-nums">{num(w.submitted_quantity)}</td>
                <td className="px-3 py-2 tabular-nums">{num(w.approved_quantity)}</td>
                <td className="px-3 py-2 text-muted">{day(w.inspection_date || w.created_at)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}

function MirPanel({ projectId }: { projectId: string }) {
  const { data, error, loading, reload } = useApi<any>("/mir", undefined, { deps: [projectId] });
  const [form, setForm] = useState({ mir_number: "", material_name: "", supplier: "", delivered_quantity: "", unit: "no" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/mir", { projectId, body: { ...form, status: "approved" } });
      setForm({ mir_number: "", material_name: "", supplier: "", delivered_quantity: "", unit: "no" });
      await reload();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  const rows: any[] = data?.mirs || [];
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card title="Raise MIR" className="lg:col-span-1">
        <form onSubmit={create} className="space-y-3">
          <Field label="MIR number" value={form.mir_number} onChange={(v) => setForm({ ...form, mir_number: v })} required />
          <Field label="Material" value={form.material_name} onChange={(v) => setForm({ ...form, material_name: v })} required />
          <Field label="Supplier" value={form.supplier} onChange={(v) => setForm({ ...form, supplier: v })} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Unit" value={form.unit} onChange={(v) => setForm({ ...form, unit: v })} />
            <Field label="Delivered" value={form.delivered_quantity} onChange={(v) => setForm({ ...form, delivered_quantity: v })} required />
          </div>
          {msg && <ErrorNote>{msg}</ErrorNote>}
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Saving…" : "Record inspection"}</button>
        </form>
      </Card>
      <Card title="Material inspection requests" className="lg:col-span-2">
        {error && <ErrorNote>{error}</ErrorNote>}
        {loading && !data && <Spinner />}
        {data && rows.length === 0 && <Empty>No MIRs recorded.</Empty>}
        {rows.length > 0 && (
          <Table head={["Number", "Material", "Supplier", "Status", "Delivered", "Unit"]}>
            {rows.map((m) => (
              <tr key={m.id} className="border-b border-line/70">
                <td className="px-3 py-2 font-medium">{m.mir_number}</td>
                <td className="px-3 py-2">{m.material_name}</td>
                <td className="px-3 py-2 text-muted">{m.supplier || "—"}</td>
                <td className="px-3 py-2"><StatusBadge value={m.status} /></td>
                <td className="px-3 py-2 tabular-nums">{num(m.delivered_quantity)}</td>
                <td className="px-3 py-2 text-muted">{m.unit || "—"}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}

function ClaimsPanel({ projectId }: { projectId: string }) {
  const { data, error, loading, reload } = useApi<any>("/claims", undefined, { deps: [projectId] });
  const [form, setForm] = useState({ claim_number: "", title: "", claim_type: "cost", claimed_amount: "", claimed_days: "", notice_deadline: "", grounds: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/claims", { projectId, body: { ...form, status: "notified" } });
      setForm({ claim_number: "", title: "", claim_type: "cost", claimed_amount: "", claimed_days: "", notice_deadline: "", grounds: "" });
      await reload();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  const rows: any[] = data?.claims || [];
  return (
    <div className="space-y-6">
      <Card title="Notify a claim" subtitle="Notice deadlines are tracked">
        <form onSubmit={create} className="space-y-3">
          <Field label="Claim number" value={form.claim_number} onChange={(v) => setForm({ ...form, claim_number: v })} required />
          <Field label="Title" value={form.title} onChange={(v) => setForm({ ...form, title: v })} required />
          <Field label="Notice deadline" value={form.notice_deadline} onChange={(v) => setForm({ ...form, notice_deadline: v })} />
          <div className="grid grid-cols-2 items-end gap-3">
            <Field label="Claimed amount" value={form.claimed_amount} onChange={(v) => setForm({ ...form, claimed_amount: v })} />
            <Field label="Claimed days" value={form.claimed_days} onChange={(v) => setForm({ ...form, claimed_days: v })} />
          </div>
          {msg && <ErrorNote>{msg}</ErrorNote>}
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Submitting…" : "Create claim"}</button>
        </form>
      </Card>
      <Card title="Claims register">
        {error && <ErrorNote>{error}</ErrorNote>}
        {loading && !data && <Spinner />}
        {data && rows.length === 0 && <Empty>No claims recorded.</Empty>}
        {rows.length > 0 && (
          <Table head={["Number", "Title", "Type", "Status", "Claimed", "Approved", "Notice"]}>
            {rows.map((c) => (
              <tr key={c.id} className="border-b border-line/70">
                <td className="whitespace-nowrap px-3 py-2 font-medium">{c.claim_number}</td>
                <td className="px-3 py-2">{c.title}</td>
                <td className="whitespace-nowrap px-3 py-2 capitalize text-muted">{String(c.claim_type || "").replace(/_/g, " ")}</td>
                <td className="px-3 py-2"><StatusBadge value={c.status} /></td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{money(c.claimed_amount)}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{money(c.approved_amount)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-muted">{day(c.notice_deadline)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}

function DrawingsPanel({ projectId }: { projectId: string }) {
  const { data, error, loading, reload } = useApi<any>("/drawings", undefined, { deps: [projectId] });
  const [form, setForm] = useState({ drawing_number: "", title: "", revision: "", discipline: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/drawings", { projectId, body: form });
      setForm({ drawing_number: "", title: "", revision: "", discipline: "" });
      await reload();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  const rows: any[] = data?.drawings || [];
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card title="Register drawing revision" className="lg:col-span-1">
        <form onSubmit={create} className="space-y-3">
          <Field label="Drawing number" value={form.drawing_number} onChange={(v) => setForm({ ...form, drawing_number: v })} required />
          <Field label="Title" value={form.title} onChange={(v) => setForm({ ...form, title: v })} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Revision" value={form.revision} onChange={(v) => setForm({ ...form, revision: v })} required />
            <Field label="Discipline" value={form.discipline} onChange={(v) => setForm({ ...form, discipline: v })} />
          </div>
          {msg && <ErrorNote>{msg}</ErrorNote>}
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Saving…" : "Register"}</button>
        </form>
      </Card>
      <Card title="Drawing register" className="lg:col-span-2">
        {error && <ErrorNote>{error}</ErrorNote>}
        {loading && !data && <Spinner />}
        {data && rows.length === 0 && <Empty>No drawings registered.</Empty>}
        {rows.length > 0 && (
          <Table head={["Number", "Title", "Rev", "Discipline", "Status", "Superseded"]}>
            {rows.map((d) => (
              <tr key={d.id} className="border-b border-line/70">
                <td className="px-3 py-2 font-medium">{d.drawing_number}</td>
                <td className="px-3 py-2">{d.title || "—"}</td>
                <td className="px-3 py-2">{d.revision}</td>
                <td className="px-3 py-2 text-muted">{d.discipline || "—"}</td>
                <td className="px-3 py-2"><StatusBadge value={d.approval_status} /></td>
                <td className="px-3 py-2">{d.superseded_by_id ? <Badge tone="neutral">yes</Badge> : "—"}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
