"use client";
import { useEffect, useState } from "react";

export function Card({ title, right, children, className = "", id }: { title?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`card scroll-mt-28 ${className}`}>
      {title != null && (
        <div className="card-h">
          <span>{title}</span>
          {right}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function EyeTag({ eye }: { eye?: string | null }) {
  if (!eye) return null;
  const cls = eye.startsWith("RE") ? "bg-blue-50 text-re border-re/30" : eye.startsWith("LE") ? "bg-amber-50 text-le border-le/30" : "bg-slate-100 text-ink border-line";
  return <span className={`chip border ${cls}`}>{eye}</span>;
}

export function EyeSelect({ value, onChange, options = ["RE", "LE", "BE"], disabled, id, required }: { value: string | null | undefined; onChange: (v: string | null) => void; options?: string[]; disabled?: boolean; id?: string; required?: boolean }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="Eye" id={id}>
      {options.map((o) => {
        const on = value === o;
        const color = o.startsWith("RE") ? "border-re text-re" : o.startsWith("LE") ? "border-le text-le" : "border-ink text-ink";
        return (
          <button
            type="button"
            key={o}
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(on && !required ? null : o)}
            className={`h-9 min-w-10 rounded-md border px-2 text-xs font-semibold ${on ? `${color} bg-white ring-2 ring-current/20` : "border-line bg-white text-muted"} disabled:opacity-50`}
          >
            {o}
          </button>
        );
      })}
    </div>
  );
}

export function Field({ label, children, error, className = "" }: { label: string; children: React.ReactNode; error?: string | null; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {error && <span className="mt-1 block text-xs text-allergy">{error}</span>}
    </label>
  );
}

export function ErrorBox({ error }: { error?: string | null }) {
  if (!error) return null;
  return <div className="rounded-md border border-allergy/30 bg-allergy-bg px-3 py-2 text-sm text-allergy" role="alert">{error}</div>;
}
export function InfoBox({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "success" | "warn" }) {
  const cls = tone === "success" ? "border-success/30 bg-green-50 text-success" : tone === "warn" ? "border-warn/30 bg-warn-bg text-warn" : "border-primary/20 bg-primary-soft text-primary-dark";
  return <div className={`rounded-md border px-3 py-2 text-sm ${cls}`}>{children}</div>;
}

export function Toast({ message, onDone }: { message: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDone, 3500);
    return () => clearTimeout(t);
  }, [message, onDone]);
  if (!message) return null;
  return <div className="fixed bottom-4 right-4 z-50 rounded-md bg-ink px-4 py-2.5 text-sm text-white shadow-lg" role="status">{message}</div>;
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  return { toast: setMsg, node: <Toast message={msg} onDone={() => setMsg(null)} /> };
}

export function Loading() {
  return <div className="p-8 text-center text-sm text-muted">Loading…</div>;
}

export function StageBadge({ stage }: { stage: string }) {
  const map: Record<string, string> = {
    OPTOM: "bg-sky-100 text-sky-800",
    DOCTOR: "bg-indigo-100 text-indigo-800",
    COUNSELOR: "bg-violet-100 text-violet-800",
    BILLING: "bg-amber-100 text-amber-800",
    DONE: "bg-green-100 text-green-800",
  };
  const label: Record<string, string> = { OPTOM: "Optometrist", DOCTOR: "Doctor", COUNSELOR: "Counselor", BILLING: "Billing", DONE: "Done" };
  return <span className={`chip ${map[stage] ?? "bg-slate-100"}`}>{label[stage] ?? stage}</span>;
}

export const fmtDate = (iso?: string | null) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}-${m}-${y}`;
};
export const fmtTime = (iso?: string | Date | null) =>
  iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false }) : "";
