"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/AppShell";
import { useApi } from "@/lib/hooks";
import { useProject } from "@/lib/project";
import { API_BASE, api } from "@/lib/api";
import { Badge, Card, Empty, ErrorNote, Spinner, StatusBadge, Table, when } from "@/components/ui";

const CATEGORY_LABELS: Record<string, string> = {
  "": "Auto-detect",
  boq: "BOQ",
  specification: "Specification",
  drawing: "Drawing",
  wir: "WIR",
  mir: "MIR",
  variation: "Variation",
  claim: "Claim",
  payment: "Payment",
  contract: "Contract",
  correspondence: "Correspondence",
  photo: "Photo",
  other: "Other",
};

const CATEGORIES = Object.keys(CATEGORY_LABELS);

export default function DocumentsPage() {
  const { project, hasCap } = useProject();
  const canUpload = hasCap("documents.upload");
  const params = useSearchParams();
  const { data, error, loading, reload } = useApi<any>("/documents", undefined, { deps: [project?.id] });
  const { data: stats, reload: reloadStats } = useApi<any>("/documents/brain/stats", undefined, { deps: [project?.id] });

  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<any[] | null>(null);
  const [searching, setSearching] = useState(false);

  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [highlightPage, setHighlightPage] = useState<number | null>(null);

  useEffect(() => {
    const docParam = params.get("doc");
    const pageParam = params.get("page");
    if (docParam) {
      setSelectedDocId(docParam);
      setHighlightPage(pageParam ? Number(pageParam) : null);
    }
  }, [params]);

  const docs: any[] = data?.documents || [];
  const hasPending = docs.some((d) => ["pending", "processing"].includes(d.status));

  useEffect(() => {
    if (!project || !hasPending) return;
    const timer = window.setInterval(() => {
      void reload();
      void reloadStats();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [project, hasPending, reload, reloadStats]);

  const openViewer = useCallback((docId: string, page?: number | null) => {
    setSelectedDocId(docId);
    setHighlightPage(page ?? null);
  }, []);

  if (!project) return <PageHeader title="Documents & Brain" subtitle="Select a project first." />;

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setMsg(null);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (category) fd.append("category", category);
      const res = await api<any>("/documents", { method: "POST", formData: fd, projectId: project!.id });
      if (res.duplicate_of) setNotice(`Uploaded, but flagged as a duplicate of an existing document (${res.duplicate_of}).`);
      else setNotice("Uploaded. Ingestion jobs queued — extraction, classification and brain indexing will run automatically.");
      setFile(null);
      await Promise.all([reload(), reloadStats()]);
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setSearching(true);
    setMsg(null);
    try {
      const res = await api<any>("/documents/search", { projectId: project!.id, query: { q: query } });
      setHits(res.results || res.hits || []);
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setSearching(false);
    }
  }

  async function downloadDoc(docId: string) {
    setActionId(docId);
    setMsg(null);
    try {
      const res = await api<{ token: string }>(`/documents/${docId}/download-link`, {
        method: "POST",
        projectId: project!.id,
      });
      window.open(`${API_BASE}/documents/download/${res.token}`, "_blank", "noopener,noreferrer");
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setActionId(null);
    }
  }

  async function reprocessDoc(docId: string) {
    setActionId(docId);
    setMsg(null);
    setNotice(null);
    try {
      await api(`/documents/${docId}/reprocess`, { method: "POST", projectId: project!.id });
      setNotice("Reprocessing queued — status will refresh automatically.");
      await Promise.all([reload(), reloadStats()]);
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setActionId(null);
    }
  }

  const engineLabel = stats?.embedding_engine
    ? String(stats.embedding_engine).startsWith("remote:")
      ? "Semantic + Keyword"
      : "Keyword + Trigram"
    : "—";
  const modelLabel = stats?.ai_provider_configured ? "AI Assistant Active" : "Extractive Mode";

  return (
    <>
      <PageHeader
        title="Documents & project brain"
        subtitle="Upload project knowledge, then search across the isolated brain with citations back to source."
        actions={
          hasPending ? <Badge tone="arctic">Auto-refreshing…</Badge> : undefined
        }
      />

      <div className="mb-6 grid gap-4 lg:grid-cols-4">
        <StatBox label="Chunks indexed" value={stats?.chunks ?? "—"} />
        <StatBox label="Failed jobs" value={stats?.failed_processing_jobs ?? "—"} tone={(stats?.failed_processing_jobs || 0) > 0 ? "warn" : "default"} />
        <StatBox label="Embedding engine" value={engineLabel} compact />
        <StatBox label="AI model" value={modelLabel} compact />
      </div>

      <div className={canUpload ? "grid gap-6 lg:grid-cols-3" : "grid gap-6"}>
        {canUpload && (
        <Card title="Upload" subtitle="PDF, DOCX, XLSX, images and text up to the configured limit">
          <form onSubmit={upload} className="space-y-3">
            <div>
              <label className="label">File</label>
              <input
                type="file"
                className="input"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                accept=".pdf,.docx,.xlsx,.txt,.csv,.md,.png,.jpg,.jpeg,.gif,.webp,.dwg,.dxf,.ifc"
              />
            </div>
            <div>
              <label className="label">Category (optional)</label>
              <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c] || c}
                  </option>
                ))}
              </select>
            </div>
            {msg && <ErrorNote>{msg}</ErrorNote>}
            {notice && <p className="rounded-lg border border-line bg-ivory px-3 py-2 text-xs text-muted">{notice}</p>}
            <button className="btn btn-primary w-full" disabled={busy || !file}>
              {busy ? "Uploading…" : "Upload document"}
            </button>
          </form>
        </Card>
        )}

        <Card title="Brain search" subtitle="Hybrid keyword + trigram + vector ranking" className={canUpload ? "lg:col-span-2" : ""}>
          <form onSubmit={search} className="mb-4 flex gap-2">
            <input
              className="input"
              placeholder="e.g. variation additional quantity, retention, concrete grade"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button className="btn btn-olive" disabled={searching || !query}>
              {searching ? "Searching…" : "Search"}
            </button>
          </form>

          {hits === null && <Empty>Ask a question to see cited passages from project documents.</Empty>}
          {hits !== null && hits.length === 0 && <Empty>No matching evidence found for that query. Try a document keyword, clause number, or code (e.g. retention, C-201, FIDIC 20.2.1).</Empty>}
          {hits && hits.length > 0 && (
            <ul className="space-y-3">
              {hits.map((h, i) => (
                <li key={h.chunk_id || i} className="rounded-lg border border-line px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      className="text-left text-sm font-medium text-arctic-deep hover:underline"
                      onClick={() => openViewer(h.document_id, h.page_number)}
                    >
                      {h.filename || h.document_id}
                    </button>
                    <div className="flex items-center gap-1.5">
                      {h.security_flagged && <Badge tone="danger">Quarantined</Badge>}
                      {h.page_number && <Badge tone="arctic">Page {h.page_number}</Badge>}
                    </div>
                  </div>
                  {h.security_flagged ? (
                    <p className="mt-1.5 rounded-md border border-[#b84b4b]/40 bg-[#fdf0f0] px-2.5 py-1.5 text-xs font-medium text-[#8f2f2f]">
                      Security quarantine: This document contains an embedded prompt-injection instruction. Raw text is hidden from preview to keep reviewers safe.
                    </p>
                  ) : (
                    <p className="mt-1 text-sm text-muted">{h.excerpt || h.snippet}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-6">
        <Card title="Documents" subtitle={loading && !data ? "Loading documents…" : `${docs.length} document(s)`}>
          {error && <ErrorNote>{error}</ErrorNote>}
          {loading && !data && <Spinner />}
          {data && docs.length === 0 && <Empty>No documents uploaded yet.</Empty>}
          {docs.length > 0 && (
            <Table head={["Filename", "Category", "Status", "Version", "Size", "Uploaded", "Actions"]}>
              {docs.map((d) => (
                <tr key={d.id} className="border-b border-line/70">
                  <td className="px-3 py-2 font-medium">
                    <button
                      type="button"
                      className="text-left hover:text-arctic-deep hover:underline"
                      onClick={() => openViewer(d.id)}
                    >
                      {d.filename}
                    </button>
                    {d.meta?.duplicate_of && (
                      <span className="ml-2"><Badge tone="warn">duplicate</Badge></span>
                    )}
                    {Array.isArray(d.meta?.security_flags) && d.meta.security_flags.length > 0 && (
                      <span className="ml-2" title={d.meta.security_flags[d.meta.security_flags.length - 1]?.explanation || "AI flagged security anomaly"}>
                        <Badge tone="danger">security alert</Badge>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-muted">{CATEGORY_LABELS[d.category] || d.category}</td>
                  <td className="px-3 py-2"><StatusBadge value={d.status} /></td>
                  <td className="px-3 py-2">v{d.current_version}</td>
                  <td className="px-3 py-2 tabular-nums">{formatBytes(d.size_bytes)}</td>
                  <td className="px-3 py-2 text-muted">{when(d.created_at)}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        className="btn btn-ghost !px-2.5 !py-1 text-xs"
                        onClick={() => openViewer(d.id)}
                      >
                        View
                      </button>
                      {Array.isArray(d.meta?.security_flags) && d.meta.security_flags.length > 0 ? (
                        <span
                          className="inline-flex items-center rounded-md border border-[#b84b4b]/40 bg-[#fdf0f0] px-2 py-1 text-[11px] font-medium text-[#8f2f2f]"
                          title="Download disabled — document is quarantined due to embedded prompt injection."
                        >
                          Download blocked
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost !px-2.5 !py-1 text-xs"
                          disabled={actionId === d.id}
                          onClick={() => downloadDoc(d.id)}
                        >
                          Download
                        </button>
                      )}
                      {canUpload && (
                        <button
                          type="button"
                          className="btn btn-ghost !px-2.5 !py-1 text-xs"
                          disabled={actionId === d.id}
                          onClick={() => reprocessDoc(d.id)}
                        >
                          Reprocess
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      {selectedDocId && (
        <div className="mt-6">
          <DocumentViewer
            documentId={selectedDocId}
            projectId={project.id}
            highlightPage={highlightPage}
            onClose={() => setSelectedDocId(null)}
            onDownload={() => downloadDoc(selectedDocId)}
            onReprocess={() => reprocessDoc(selectedDocId)}
          />
        </div>
      )}
    </>
  );
}

function DocumentViewer({
  documentId,
  projectId,
  highlightPage,
  onClose,
  onDownload,
  onReprocess,
}: {
  documentId: string;
  projectId: string;
  highlightPage: number | null;
  onClose: () => void;
  onDownload: () => void;
  onReprocess: () => void;
}) {
  const [detail, setDetail] = useState<any>(null);
  const [pagesData, setPagesData] = useState<any>(null);
  const [tab, setTab] = useState<"pages" | "tables" | "entities" | "versions">("pages");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      api<any>(`/documents/${documentId}`, { projectId }),
      api<any>(`/documents/${documentId}/pages`, { projectId }),
    ])
      .then(([d, p]) => {
        if (!active) return;
        setDetail(d);
        setPagesData(p);
      })
      .catch((err) => active && setError(err.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [documentId, projectId]);

  const doc = detail?.document;
  const isQuarantined = Boolean(
    pagesData?.quarantined ||
    (Array.isArray(doc?.meta?.security_flags) && doc.meta.security_flags.length > 0)
  );
  const pages: any[] = isQuarantined ? [] : pagesData?.pages || [];
  const tables: any[] = isQuarantined ? [] : pagesData?.tables || [];
  const entities: any[] = isQuarantined ? [] : detail?.entities || [];
  const versions: any[] = detail?.versions || [];

  return (
    <Card
      title={doc ? doc.filename : "Document viewer"}
      subtitle={doc ? `${doc.category} · v${doc.current_version} · ${doc.page_count} page(s) · ${isQuarantined ? "Quarantined" : doc.status}` : undefined}
      actions={
        <div className="flex flex-wrap gap-2">
          {!isQuarantined && (
            <button type="button" className="btn btn-ghost !px-3 !py-1 text-xs" onClick={onDownload}>Download</button>
          )}
          <button type="button" className="btn btn-ghost !px-3 !py-1 text-xs" onClick={onClose}>Close</button>
        </div>
      }
    >
      {error && <ErrorNote>{error}</ErrorNote>}
      {loading && <Spinner />}
      {!loading && doc && isQuarantined && (
        <div className="rounded-xl border border-[#b84b4b] bg-[#fdf0f0] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="danger">Quarantined</Badge>
            <span className="text-sm font-semibold text-[#8f2f2f]">{doc.filename}</span>
          </div>
          <p className="mt-2 text-sm text-[#6f2020]">
            {pagesData?.quarantine_reason || "This document contains an embedded prompt-injection instruction and has been quarantined. Raw extracted text is hidden from preview and withheld server-side to protect reviewers and AI agents."}
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-[#b84b4b]/25 pt-3 text-xs text-[#6f2020] sm:grid-cols-4">
            <div><dt className="font-semibold">Status</dt><dd>Quarantined</dd></div>
            <div><dt className="font-semibold">Version</dt><dd>v{doc.current_version}</dd></div>
            <div><dt className="font-semibold">Size</dt><dd>{formatBytes(doc.size_bytes)}</dd></div>
            <div><dt className="font-semibold">Uploaded</dt><dd>{when(doc.created_at)}</dd></div>
          </dl>
        </div>
      )}
      {!loading && doc && !isQuarantined && (
        <>
          {doc.capability_notes && (
            <p className="mb-4 rounded-lg border border-line bg-ivory px-3 py-2 text-xs text-muted">
              {doc.capability_notes}
            </p>
          )}
          <div className="mb-4 flex flex-wrap gap-2">
            {(["pages", "tables", "entities", "versions"] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`btn !px-3 !py-1 text-xs capitalize ${tab === t ? "btn-primary" : "btn-ghost"}`}
                onClick={() => setTab(t)}
              >
                {t} ({t === "pages" ? pages.length : t === "tables" ? tables.length : t === "entities" ? entities.length : versions.length})
              </button>
            ))}
          </div>

          {tab === "pages" && (
            pages.length === 0 ? (
              <Empty>No extracted text pages for this document.</Empty>
            ) : (
              <div className="scroll-thin max-h-[28rem] space-y-3 overflow-y-auto pr-1">
                {pages.map((p) => (
                  <div
                    key={p.page_number}
                    className={`rounded-lg border p-3 ${
                      highlightPage === p.page_number ? "border-arctic-deep bg-arctic/15" : "border-line"
                    }`}
                  >
                    <p className="mb-1 text-xs font-semibold text-arctic-deep">Page {p.page_number}</p>
                    <pre className="whitespace-pre-wrap font-sans text-xs text-ink">{p.text || "(empty page)"}</pre>
                  </div>
                ))}
              </div>
            )
          )}

          {tab === "tables" && (
            tables.length === 0 ? (
              <Empty>No extracted tables.</Empty>
            ) : (
              <div className="space-y-4">
                {tables.slice(0, 10).map((t, idx) => (
                  <div key={idx} className="overflow-x-auto rounded-lg border border-line p-2">
                    <p className="mb-1 text-xs font-semibold text-muted">
                      Table {t.table_index + 1}{t.page_number ? ` · page ${t.page_number}` : ""}
                    </p>
                    <Table head={(t.headers || []).map((h: string, i: number) => h || `Col ${i + 1}`)}>
                      {(t.rows || []).slice(0, 30).map((row: string[], ri: number) => (
                        <tr key={ri} className="border-b border-line/60">
                          {row.map((cell, ci) => (
                            <td key={ci} className="px-2 py-1 text-xs">{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </Table>
                  </div>
                ))}
              </div>
            )
          )}

          {tab === "entities" && (
            entities.length === 0 ? (
              <Empty>No extracted references/entities.</Empty>
            ) : (
              <div className="flex flex-wrap gap-2">
                {entities.slice(0, 120).map((e, i) => (
                  <span key={i} className="rounded-lg border border-line bg-ivory px-2.5 py-1 text-xs">
                    <span className="font-medium text-arctic-deep">{e.entity_type}</span>: {e.value}
                    {e.page_number ? ` (p${e.page_number})` : ""}
                  </span>
                ))}
              </div>
            )
          )}

          {tab === "versions" && (
            <Table head={["Version", "Size", "SHA-256", "Note", "Uploaded"]}>
              {versions.map((v) => (
                <tr key={v.id} className="border-b border-line/70">
                  <td className="px-3 py-2 font-medium">v{v.version_number}</td>
                  <td className="px-3 py-2 tabular-nums">{formatBytes(v.size_bytes)}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-muted">{String(v.sha256).slice(0, 12)}…</td>
                  <td className="px-3 py-2 text-muted">{v.note || "—"}</td>
                  <td className="px-3 py-2 text-muted">{when(v.created_at)}</td>
                </tr>
              ))}
            </Table>
          )}
        </>
      )}
    </Card>
  );
}

function StatBox({ label, value, tone = "default", compact = false }: { label: string; value: React.ReactNode; tone?: "default" | "warn"; compact?: boolean }) {
  return (
    <div className="card px-4 py-3.5">
      <p className="label mb-1">{label}</p>
      <p className={`${compact ? "truncate text-sm font-semibold" : "text-2xl font-semibold tabular-nums"} ${tone === "warn" ? "text-[#a3542f]" : ""}`}>
        {value}
      </p>
    </div>
  );
}

function formatBytes(n?: number) {
  if (!n) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
