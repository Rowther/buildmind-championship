"use client";

export function Card({
  children,
  className = "",
  title,
  subtitle,
  actions,
}: {
  children?: React.ReactNode;
  className?: string;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            {title && <h2 className="text-sm font-semibold text-ink">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "default" | "olive" | "arctic" | "warn";
}) {
  const tones: Record<string, string> = {
    default: "text-ink",
    olive: "text-olive",
    arctic: "text-arctic-deep",
    warn: "text-[#a3542f]",
  };
  return (
    <div className="card px-4 py-3.5">
      <p className="label mb-1">{label}</p>
      <p className={`text-2xl font-semibold tabular-nums ${tones[tone]}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

const badgeTones: Record<string, string> = {
  neutral: "bg-ivory text-muted border-line",
  arctic: "bg-arctic/40 text-arctic-deep border-arctic",
  olive: "bg-olive/15 text-olive-dark border-olive/40",
  warn: "bg-[#f6e3d6] text-[#8a4426] border-[#e8c6b1]",
  danger: "bg-[#f7dcdc] text-[#8f2f2f] border-[#e8b6b6]",
  solid: "bg-arctic-deep text-white border-arctic-deep",
};

export function Badge({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: keyof typeof badgeTones;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${badgeTones[tone]}`}
    >
      {children}
    </span>
  );
}

const statusTone: Record<string, keyof typeof badgeTones> = {
  approved: "olive",
  certified: "olive",
  implemented: "olive",
  processed: "olive",
  indexed: "olive",
  succeeded: "olive",
  done: "olive",
  submitted: "arctic",
  under_review: "arctic",
  processing: "arctic",
  running: "arctic",
  queued: "neutral",
  pending: "neutral",
  draft: "neutral",
  proposed: "neutral",
  rejected: "danger",
  failed: "danger",
  changes_requested: "warn",
  partially_supported: "warn",
  waiting_approval: "warn",
  flagged: "warn",
};

export function StatusBadge({ value }: { value?: string | null }) {
  if (!value) return null;
  const tone = statusTone[value] || "neutral";
  return <Badge tone={tone}>{value.replace(/_/g, " ")}</Badge>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
      {children}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted">
      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line border-t-arctic-deep" />
      {label || "Loading…"}
    </div>
  );
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[#e8b6b6] bg-[#f7dcdc] px-4 py-3 text-sm text-[#8f2f2f]">
      {children}
    </div>
  );
}

export function Table({
  head,
  children,
}: {
  head: React.ReactNode[];
  children: React.ReactNode;
}) {
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-left">
            {head.map((h, i) => (
              <th
                key={i}
                className="whitespace-nowrap px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function money(value?: string | number | null, currency = "AED") {
  if (value === undefined || value === null || value === "") return "—";
  const n = Number(value);
  if (Number.isNaN(n)) return String(value);
  return `${currency} ${n.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function num(value?: string | number | null, digits = 3) {
  if (value === undefined || value === null || value === "") return "—";
  const n = Number(value);
  if (Number.isNaN(n)) return String(value);
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
}

export function when(value?: string | null) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function day(value?: string | null) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "2-digit" });
}
