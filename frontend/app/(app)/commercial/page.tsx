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
  const { project } = useProject();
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
    <div className="grid gap-6 lg:grid-cols-3">
      <Card title="Raise variation" className="lg:col-span-1">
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

      <Card
        title="Variations"
        subtitle={data ? `Potential ${money(data.totals.potential)} · Approved ${money(data.totals.approved)}` : ""}
        className="lg:col-span-2"
      >
        {error && <ErrorNote>{error}</ErrorNote>}
        {loading && !data && <Spinner />}
        {data && variations.length === 0 && <Empty>No variations recorded.</Empty>}
        {variations.length > 0 && (
          <Table head={["Number", "Title", "Status", "Proposed", "Approved", ""]}>
            {variations.map((v) => (
              <tr key={v.id} className="border-b border-line/70">
                <td className="px-3 py-2 font-medium">{v.variation_number}</td>
                <td className="px-3 py-2">{v.title}</td>
                <td className="px-3 py-2"><StatusBadge value={v.status} /></td>
                <td className="px-3 py-2 tabular-nums">{money(v.proposed_cost)}</td>
                <td className="px-3 py-2 tabular-nums">{money(v.approved_cost)}</td>
                <td className="px-3 py-2">
                  {["approved", "submitted"].includes(v.status) && (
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
  const { data, error, loading, reload } = useApi<any>("/payments", undefined, { deps: [projectId] });
  const { data: boq } = useApi<any>("/boq", undefined, { deps: [projectId] });
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [retention, setRetention] = useState("5");
  const [vat, setVat] = useState("5");
  const [preview, setPreview] = useState<any>(null);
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
                          printCertificate(detail.certificate, detail.lines || []);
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
    </div>
  );
}

function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function printCertificate(cert: any, lines: any[]) {
  const win = window.open("", "_blank", "width=960,height=720");
  if (!win) return;
  const rowsHtml = lines
    .map(
      (l) => `<tr>
        <td>${esc(l.description)}</td>
        <td>${esc(l.unit)}</td>
        <td style="text-align:right">${esc(l.revised_quantity)}</td>
        <td style="text-align:right">${esc(l.previous_quantity)}</td>
        <td style="text-align:right">${esc(l.wir_supported_quantity)}</td>
        <td style="text-align:right">${esc(l.eligible_quantity)}</td>
        <td style="text-align:right">${esc(l.rate)}</td>
        <td style="text-align:right">${esc(l.amount)}</td>
      </tr>`,
    )
    .join("");
  win.document.write(`<!doctype html><html><head><title>${esc(cert.certificate_number)}</title>
    <style>
      body{font-family:Arial,sans-serif;padding:32px;color:#111;font-size:12px}
      h1{font-size:20px;margin:0 0 4px}
      table{width:100%;border-collapse:collapse;margin-top:16px}
      th,td{border:1px solid #ccc;padding:6px 8px;text-align:left}
      th{background:#f3f4f6}
      .summary{margin-top:16px;width:320px;margin-left:auto}
      .sigs{display:flex;justify-content:space-between;margin-top:48px;gap:24px}
      .sig{flex:1;border-top:1px solid #333;padding-top:6px;font-size:11px;color:#555}
    </style></head><body>
    <h1>Interim Payment Certificate — ${esc(cert.certificate_number)}</h1>
    <p>Status: <strong>${esc(cert.status)}</strong></p>
    <table><thead><tr><th>Description</th><th>Unit</th><th>Revised</th><th>Prev</th><th>WIR</th><th>Eligible</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${rowsHtml}</tbody></table>
    <table class="summary">
      <tr><td>Gross Amount</td><td style="text-align:right">${esc(cert.gross_amount)}</td></tr>
      <tr><td>Retention (${esc(cert.retention_percent)}%)</td><td style="text-align:right">${esc(cert.retention_amount)}</td></tr>
      <tr><td>Advance Recovery</td><td style="text-align:right">${esc(cert.advance_recovery)}</td></tr>
      <tr><td>Other Deductions</td><td style="text-align:right">${esc(cert.other_deductions)}</td></tr>
      <tr><td>VAT (${esc(cert.vat_percent)}%)</td><td style="text-align:right">${esc(cert.vat_amount)}</td></tr>
      <tr><th>Net Payable</th><th style="text-align:right">${esc(cert.net_payable)}</th></tr>
    </table>
    <div class="sigs">
      <div class="sig">Prepared by (Quantity Surveyor)</div>
      <div class="sig">Reviewed by (Project Manager)</div>
      <div class="sig">Certified by (Client / Consultant)</div>
    </div>
    <script>window.onload=()=>window.print();</script>
    </body></html>`);
  win.document.close();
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
