"use client";

import { useState } from "react";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { api, downloadFile } from "@/lib/api";
import { Badge, Card, Empty, ErrorNote, Spinner, StatusBadge, Table, money, num } from "@/components/ui";

const TABS = ["BOQ", "Variations", "Payments"] as const;
type Tab = (typeof TABS)[number];

export default function CommercialPage() {
  const [tab, setTab] = useState<Tab>("BOQ");
  const { project } = useProject();

  if (!project) return <PageHeader title="Commercial" subtitle="Select a project first." />;

  return (
    <>
      <PageHeader
        title="Commercial control"
        subtitle="Bill of quantities, variation orders and payment certification with deterministic audit flags."
      />
      <div className="mb-5 flex gap-2">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`btn ${tab === t ? "btn-primary" : "btn-ghost"}`}>
            {t}
          </button>
        ))}
      </div>
      {tab === "BOQ" && <BoqPanel projectId={project.id} />}
      {tab === "Variations" && <VariationsPanel projectId={project.id} />}
      {tab === "Payments" && <PaymentsPanel projectId={project.id} />}
    </>
  );
}

function BoqPanel({ projectId }: { projectId: string }) {
  const { project, hasCap } = useProject();
  const canCreateBoq = hasCap("boq.create");
  const { data, error, loading, reload } = useApi<any>("/boq", undefined, { deps: [projectId] });
  const [form, setForm] = useState({ item_code: "", description: "", unit: "m2", original_quantity: "", rate: "", discipline: "" });
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/boq", { projectId, body: form });
      setForm({ ...form, item_code: "", description: "", original_quantity: "", rate: "" });
      await reload();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function importBoq(e: React.FormEvent) {
    e.preventDefault();
    if (!importFile) return;
    setBusy(true);
    setMsg(null);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append("file", importFile);
      const res = await api<any>("/boq/import", { method: "POST", formData: fd, projectId });
      setImportResult(
        `Imported ${res.created} item(s), skipped ${res.skipped} duplicate(s)` +
          (res.errors?.length ? `, ${res.errors.length} row error(s)` : "") +
          ".",
      );
      setImportFile(null);
      await reload();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function exportBoq(fmt: "xlsx" | "csv") {
    setBusy(true);
    setMsg(null);
    try {
      const code = project?.code || "project";
      await downloadFile("/boq/export", `${code}_BOQ.${fmt}`, { projectId, query: { format: fmt } });
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  const items: any[] = data?.items || [];

  return (
    <div className="space-y-6">
      {canCreateBoq && (
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Add BOQ item" subtitle="Original scope baseline">
          <form onSubmit={create} className="space-y-3">
            <Field label="Item code" value={form.item_code} onChange={(v) => setForm({ ...form, item_code: v })} required />
            <Field label="Description" value={form.description} onChange={(v) => setForm({ ...form, description: v })} required />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Unit" value={form.unit} onChange={(v) => setForm({ ...form, unit: v })} required />
              <Field label="Discipline" value={form.discipline} onChange={(v) => setForm({ ...form, discipline: v })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Quantity" value={form.original_quantity} onChange={(v) => setForm({ ...form, original_quantity: v })} required />
              <Field label="Rate" value={form.rate} onChange={(v) => setForm({ ...form, rate: v })} required />
            </div>
            {msg && <ErrorNote>{msg}</ErrorNote>}
            <button className="btn btn-primary w-full" disabled={busy}>
              {busy ? "Saving…" : "Add item"}
            </button>
          </form>
        </Card>

        <Card title="Bulk import" subtitle="Upload .xlsx or .csv (columns: item_code, description, unit, quantity, rate)">
          <form onSubmit={importBoq} className="space-y-3">
            <input
              type="file"
              className="input"
              accept=".csv,.xlsx,.xlsm"
              onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
            />
            {importResult && <p className="rounded-lg border border-line bg-ivory px-3 py-2 text-xs text-muted">{importResult}</p>}
            <button className="btn btn-olive w-full" disabled={busy || !importFile}>
              {busy ? "Importing…" : "Import BOQ file"}
            </button>
          </form>
        </Card>
      </div>
      )}

      <Card
        title="Bill of quantities"
        subtitle={data ? `Revised total ${money(data.totals.revised_amount)} · ${data.totals.count} items` : ""}
        actions={
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost !px-3 !py-1 text-xs" disabled={busy} onClick={() => exportBoq("xlsx")}>
              Export XLSX
            </button>
            <button type="button" className="btn btn-ghost !px-3 !py-1 text-xs" disabled={busy} onClick={() => exportBoq("csv")}>
              Export CSV
            </button>
          </div>
        }
      >
        {error && <ErrorNote>{error}</ErrorNote>}
        {loading && !data && <Spinner />}
        {data && items.length === 0 && <Empty>No BOQ items yet.</Empty>}
        {items.length > 0 && (
          <Table head={["Code", "Description", "Unit", "Original", "Revised", "Rate", "Amount", ""]}>
            {items.map((it) => (
              <tr key={it.id} className="border-b border-line/70">
                <td className="whitespace-nowrap px-3 py-2 font-medium">{it.item_code}</td>
                <td className="px-3 py-2">{it.description}</td>
                <td className="whitespace-nowrap px-3 py-2 text-muted">{it.unit}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{num(it.original_quantity)}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{num(it.revised_quantity ?? it.original_quantity)}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{money(it.rate)}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{money(it.revised_amount ?? it.amount)}</td>
                <td className="px-3 py-2">
                  {it.pending_adjustments > 0 && <Badge tone="warn">{it.pending_adjustments} pending</Badge>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}

function VariationsPanel({ projectId }: { projectId: string }) {
  const { hasCap } = useProject();
  const canCreateVar = hasCap("variations.create");
  const { data, error, loading, reload } = useApi<any>("/variations", undefined, { deps: [projectId] });
  const { data: boq } = useApi<any>("/boq", undefined, { deps: [projectId] });
  const [form, setForm] = useState({ title: "", proposed_cost: "", approved_cost: "", quantity_delta: "", boq_item_id: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/variations", {
        projectId,
        body: {
          title: form.title,
          proposed_cost: form.proposed_cost || "0",
          approved_cost: form.approved_cost || "0",
          items: form.boq_item_id
            ? [{ boq_item_id: form.boq_item_id, description: form.title, quantity_delta: form.quantity_delta || "0", rate: "0", cost_impact: form.approved_cost || "0" }]
            : [],
        },
      });
      setForm({ title: "", proposed_cost: "", approved_cost: "", quantity_delta: "", boq_item_id: "" });
      await reload();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function implement(id: string) {
    setBusy(true);
    try {
      await api(`/variations/${id}/implement`, { method: "POST", projectId });
      await reload();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  const variations: any[] = data?.variations || [];
  const boqItems: any[] = boq?.items || [];

  return (
    <div className="space-y-6">
      {canCreateVar && (
      <Card title="Raise variation">
        <form onSubmit={create} className="space-y-3">
          <Field label="Title" value={form.title} onChange={(v) => setForm({ ...form, title: v })} required />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Proposed cost" value={form.proposed_cost} onChange={(v) => setForm({ ...form, proposed_cost: v })} />
            <Field label="Approved cost" value={form.approved_cost} onChange={(v) => setForm({ ...form, approved_cost: v })} />
          </div>
          <div>
            <label className="label">Link to BOQ item</label>
            <select className="input" value={form.boq_item_id} onChange={(e) => setForm({ ...form, boq_item_id: e.target.value })}>
              <option value="">— none —</option>
              {boqItems.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.item_code} · {b.description}
                </option>
              ))}
            </select>
          </div>
          <Field label="Quantity delta" value={form.quantity_delta} onChange={(v) => setForm({ ...form, quantity_delta: v })} />
          {msg && <ErrorNote>{msg}</ErrorNote>}
          <button className="btn btn-primary w-full" disabled={busy}>
            {busy ? "Submitting…" : "Create variation"}
          </button>
        </form>
      </Card>
      )}

      <Card
        title="Variations"
        subtitle={data ? `Potential ${money(data.totals.potential)} · Approved ${money(data.totals.approved)}` : ""}
      >
        {error && <ErrorNote>{error}</ErrorNote>}
        {loading && !data && <Spinner />}
        {data && variations.length === 0 && <Empty>No variations recorded.</Empty>}
        {variations.length > 0 && (
          <Table head={["Number", "Title", "Status", "Proposed", "Approved", ""]}>
            {variations.map((v) => (
              <tr key={v.id} className="border-b border-line/70">
                <td className="whitespace-nowrap px-3 py-2 font-medium">{v.variation_number}</td>
                <td className="min-w-[14rem] px-3 py-2">{v.title}</td>
                <td className="whitespace-nowrap px-3 py-2"><StatusBadge value={v.status} /></td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{money(v.proposed_cost)}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{money(v.approved_cost)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {v.status === "approved" && (
                    <button className="btn btn-ghost !px-3 !py-1 text-xs" disabled={busy} onClick={() => implement(v.id)}>
                      Implement
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}

function PaymentsPanel({ projectId }: { projectId: string }) {
  const { hasCap } = useProject();
  const canCreatePay = hasCap("payments.create");
  const { data, error, loading, reload } = useApi<any>("/payments", undefined, { deps: [projectId] });
  const { data: boq } = useApi<any>("/boq", undefined, { deps: [projectId] });
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [retention, setRetention] = useState("5");
  const [vat, setVat] = useState("5");
  const [preview, setPreview] = useState<any>(null);
  const [printCert, setPrintCert] = useState<{ cert: any; lines: any[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const boqItems: any[] = boq?.items || [];
  const certificates: any[] = data?.certificates || [];

  async function compute(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await api<any>("/payments/compute", {
        projectId,
        body: { claimed: [{ boq_item_id: itemId, quantity }], retention_percent: retention, vat_percent: vat },
      });
      setPreview(res);
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function certify() {
    setBusy(true);
    setMsg(null);
    try {
      await api("/payments", {
        projectId,
        body: { claimed: [{ boq_item_id: itemId, quantity }], retention_percent: retention, vat_percent: vat },
      });
      setPreview(null);
      await reload();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {canCreatePay && (
      <Card title="Interim payment" subtitle="Reconciles claims against WIR evidence and revised quantities">
        <form onSubmit={compute} className="space-y-3">
          <div>
            <label className="label">BOQ item</label>
            <select className="input" value={itemId} onChange={(e) => setItemId(e.target.value)} required>
              <option value="">— select —</option>
              {boqItems.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.item_code} · {b.description}
                </option>
              ))}
            </select>
          </div>
          <Field label="Claimed quantity" value={quantity} onChange={setQuantity} required />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Retention %" value={retention} onChange={setRetention} />
            <Field label="VAT %" value={vat} onChange={setVat} />
          </div>
          {msg && <ErrorNote>{msg}</ErrorNote>}
          <div className="flex gap-2">
            <button className="btn btn-ghost flex-1" disabled={busy}>
              Preview
            </button>
            <button type="button" className="btn btn-primary flex-1" disabled={busy || !preview} onClick={certify}>
              Certify
            </button>
          </div>
        </form>

        {preview && (
          <div className="mt-4 rounded-lg border border-line bg-ivory p-3 text-sm">
            <div className="flex justify-between"><span className="text-muted">Gross</span><span className="tabular-nums">{money(preview.gross_amount ?? preview.computation?.gross_amount)}</span></div>
            <div className="flex justify-between"><span className="text-muted">Retention</span><span className="tabular-nums">{money(preview.retention_amount ?? preview.computation?.retention_amount)}</span></div>
            <div className="flex justify-between"><span className="text-muted">VAT</span><span className="tabular-nums">{money(preview.vat_amount ?? preview.computation?.vat_amount)}</span></div>
            <div className="mt-1 flex justify-between font-semibold"><span>Net payable</span><span className="tabular-nums">{money(preview.net_payable ?? preview.computation?.net_payable)}</span></div>
            {(preview.flags || []).length > 0 && (
              <ul className="mt-3 space-y-1">
                {(preview.flags || []).map((f: any, i: number) => (
                  <li key={i} className="text-xs text-[#8a4426]">{f.code}: {f.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>
      )}

      <Card title="Payment certificates">
        {error && <ErrorNote>{error}</ErrorNote>}
        {loading && !data && <Spinner />}
        {data && certificates.length === 0 && <Empty>No certificates yet.</Empty>}
        {certificates.length > 0 && (
          <Table head={["Number", "Status", "Gross", "Retention", "VAT", "Net payable", "Flags", "Export"]}>
            {certificates.map((c) => (
              <tr key={c.id} className="border-b border-line/70">
                <td className="px-3 py-2 font-medium">{c.certificate_number}</td>
                <td className="px-3 py-2"><StatusBadge value={c.status} /></td>
                <td className="px-3 py-2 tabular-nums">{money(c.gross_amount)}</td>
                <td className="px-3 py-2 tabular-nums">{money(c.retention_amount)}</td>
                <td className="px-3 py-2 tabular-nums">{money(c.vat_amount)}</td>
                <td className="px-3 py-2 tabular-nums">{money(c.net_payable)}</td>
                <td className="px-3 py-2">{(c.flags || []).length > 0 ? <Badge tone="warn">{(c.flags || []).length}</Badge> : "—"}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      className="btn btn-ghost !px-2 !py-1 text-xs"
                      disabled={busy}
                      onClick={() => downloadFile(`/payments/${c.id}/export`, `${c.certificate_number}.xlsx`, { projectId, query: { format: "xlsx" } }).catch((e) => setMsg(e.message))}
                    >
                      XLSX
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost !px-2 !py-1 text-xs"
                      disabled={busy}
                      onClick={() => downloadFile(`/payments/${c.id}/export`, `${c.certificate_number}.csv`, { projectId, query: { format: "csv" } }).catch((e) => setMsg(e.message))}
                    >
                      CSV
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost !px-2 !py-1 text-xs"
                      disabled={busy}
                      onClick={async () => {
                        try {
                          const detail = await api<any>(`/payments/${c.id}`, { projectId });
                          setPrintCert({ cert: detail.certificate, lines: detail.lines || [] });
                        } catch (e: any) {
                          setMsg(e.message);
                        }
                      }}
                    >
                      PDF
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {printCert && (
        <CertificatePrintModal cert={printCert.cert} lines={printCert.lines} onClose={() => setPrintCert(null)} />
      )}
    </div>
  );
}

function CertificatePrintModal({ cert, lines, onClose }: { cert: any; lines: any[]; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1e2a31]/40 p-4 backdrop-blur-xs">
      <div className="card max-h-[88vh] w-full max-w-4xl overflow-y-auto p-6 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
          <div>
            <p className="label mb-1">Interim Payment Certificate</p>
            <h3 className="text-lg font-semibold text-ink">{cert.certificate_number}</h3>
            <div className="mt-1"><StatusBadge value={cert.status} /></div>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary text-xs" onClick={() => window.print()}>
              Print / Save PDF
            </button>
            <button type="button" className="btn btn-ghost text-xs" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-line bg-ivory text-left text-muted">
                <th className="px-2.5 py-2">Description</th>
                <th className="px-2.5 py-2">Unit</th>
                <th className="px-2.5 py-2 text-right">Revised</th>
                <th className="px-2.5 py-2 text-right">Prev</th>
                <th className="px-2.5 py-2 text-right">WIR</th>
                <th className="px-2.5 py-2 text-right">Eligible</th>
                <th className="px-2.5 py-2 text-right">Rate</th>
                <th className="px-2.5 py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="border-b border-line/60">
                  <td className="px-2.5 py-2">{l.description}</td>
                  <td className="px-2.5 py-2">{l.unit}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{l.revised_quantity}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{l.previous_quantity}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{l.wir_supported_quantity}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{l.eligible_quantity}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{money(l.rate)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums font-medium">{money(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 ml-auto w-full max-w-xs space-y-1.5 rounded-lg border border-line bg-ivory/60 p-3 text-xs">
          <div className="flex justify-between"><span className="text-muted">Gross Amount</span><span className="tabular-nums">{money(cert.gross_amount)}</span></div>
          <div className="flex justify-between"><span className="text-muted">Retention ({cert.retention_percent}%)</span><span className="tabular-nums">{money(cert.retention_amount)}</span></div>
          <div className="flex justify-between"><span className="text-muted">Advance Recovery</span><span className="tabular-nums">{money(cert.advance_recovery)}</span></div>
          <div className="flex justify-between"><span className="text-muted">Other Deductions</span><span className="tabular-nums">{money(cert.other_deductions)}</span></div>
          <div className="flex justify-between"><span className="text-muted">VAT ({cert.vat_percent}%)</span><span className="tabular-nums">{money(cert.vat_amount)}</span></div>
          <div className="mt-1 flex justify-between border-t border-line pt-1.5 text-sm font-semibold">
            <span>Net Payable</span>
            <span className="tabular-nums">{money(cert.net_payable)}</span>
          </div>
        </div>

        <div className="mt-8 grid gap-6 sm:grid-cols-3">
          <div className="border-t border-ink/40 pt-2 text-[11px] text-muted">Prepared by (Quantity Surveyor)</div>
          <div className="border-t border-ink/40 pt-2 text-[11px] text-muted">Reviewed by (Project Manager)</div>
          <div className="border-t border-ink/40 pt-2 text-[11px] text-muted">Certified by (Client / Consultant)</div>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <input className="input" value={value} onChange={(e) => onChange(e.target.value)} required={required} />
    </div>
  );
}
