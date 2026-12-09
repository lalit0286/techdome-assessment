"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useRef, useState } from "react";
import { del, patch, post, put } from "@/components/api";
import { AppShell, useUser } from "@/components/AppShell";
import { useApi } from "@/components/hooks";
import { SaveStatusProvider, useSaver } from "@/components/save-status";
import { TypeAhead } from "@/components/TypeAhead";
import { Card, ErrorBox, EyeSelect, EyeTag, InfoBox, Loading, fmtDate } from "@/components/ui";
import { VisitFrame, type VisitData } from "@/components/VisitFrame";
import { fmtINR, reviewDate } from "@/lib/calc";

type Reload = () => Promise<void> | void;

function Snapshot({ data }: { data: VisitData }) {
  const g = data.glassRx;
  return (
    <Card title="Optometry snapshot" right={<span className="text-xs font-normal text-muted">read-only</span>}>
      <dl className="space-y-3 text-sm">
        <div>
          <dt className="label">Complaints</dt>
          <dd>
            {data.complaints.map((c: any) => (
              <div key={c.id}>
                {c.name} · {c.durationValue}
                {c.durationUnit} <EyeTag eye={c.site} />
              </div>
            ))}
            {!data.complaints.length && <span className="text-muted">—</span>}
          </dd>
        </div>
        <div>
          <dt className="label">History</dt>
          <dd>{data.patient.history.map((h: any) => `${h.name}${h.relation ? ` (${h.relation})` : ""}`).join(", ") || <span className="text-muted">—</span>}</dd>
        </div>
        <div>
          <dt className="label">Vision (BCVA)</dt>
          <dd>
            {["RE", "LE"].map((e) => {
              const r = data.vision.find((v: any) => v.kind === "BCVA" && v.eye === e);
              return (
                <span key={e} className={`mr-3 ${e === "RE" ? "text-re" : "text-le"}`}>
                  {e} {r?.distance ?? "—"} {r?.near ?? ""}
                </span>
              );
            })}
          </dd>
        </div>
        <div>
          <dt className="label">Glass Rx</dt>
          <dd>
            {g ? (
              <>
                <div className="text-re">RE {g.re.distText || "—"} · Near {g.re.nearText || "—"}</div>
                <div className="text-le">LE {g.le.distText || "—"} · Near {g.le.nearText || "—"}</div>
              </>
            ) : (
              <span className="text-muted">—</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="label">IOP (corrected)</dt>
          <dd>
            {data.iop.map((r: any) => (
              <div key={r.id}>
                {r.takenAt} {r.method}: <span className="text-re">RE {r.reIop ?? "—"} → {r.reCorrected?.toFixed(1) ?? "—"}</span> ·{" "}
                <span className="text-le">LE {r.leIop ?? "—"} → {r.leCorrected?.toFixed(1) ?? "—"}</span>
              </div>
            ))}
            {!data.iop.length && <span className="text-muted">—</span>}
          </dd>
        </div>
      </dl>
    </Card>
  );
}

/** A type-ahead + eye on one row. Enter adds. Eye shown only when the picked item is eye-related. */
function PickWithEye({
  endpoint,
  placeholder,
  onAdd,
  render,
  onAddNew,
  disabled,
}: {
  endpoint: string;
  placeholder: string;
  onAdd: (item: any, eye: string | null) => Promise<boolean>;
  render?: (i: any) => React.ReactNode;
  onAddNew?: (t: string) => Promise<any>;
  disabled?: boolean;
}) {
  const [picked, setPicked] = useState<any>(null);
  const [eye, setEye] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  async function go(item = picked, e = eye) {
    if (!item) return;
    const ok = await onAdd(item, item.eyeRelated ? e : null);
    if (ok) {
      setPicked(null);
      setEye(null);
      setTimeout(() => ref.current?.focus(), 0);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2" onKeyDown={(e) => e.key === "Enter" && picked && (e.preventDefault(), go())}>
      <div className="min-w-72 flex-1">
        {picked ? (
          <div className="flex h-9 items-center justify-between rounded-md border border-primary bg-primary-soft px-2.5 text-sm" tabIndex={0}>
            {picked.name}
            <button type="button" className="text-muted" onClick={() => setPicked(null)} aria-label="Clear">
              ×
            </button>
          </div>
        ) : (
          <TypeAhead inputRef={ref} endpoint={endpoint} placeholder={placeholder} render={render} onPick={setPicked} onAddNew={onAddNew} disabled={disabled} />
        )}
      </div>
      {picked?.eyeRelated !== false && <EyeSelect value={eye} onChange={setEye} disabled={!picked} />}
      <button className="btn-primary" disabled={!picked} onClick={() => go()} type="button">
        Add
      </button>
    </div>
  );
}

function useAct(reload: Reload) {
  const { run } = useSaver();
  const [err, setErr] = useState<string | null>(null);
  async function act(fn: () => Promise<unknown>) {
    setErr(null);
    const r = await run(async () => {
      try {
        await fn();
        return true;
      } catch (e) {
        setErr((e as Error).message);
        throw e;
      }
    });
    await reload();
    return !!r;
  }
  return { err, act, setErr };
}

function DiagnosisCard({ data, reload, ro }: { data: VisitData; reload: Reload; ro: boolean }) {
  const { err, act } = useAct(reload);
  const vid = data.visit.id;
  return (
    <Card id="diagnosis" title="Diagnosis">
      {!ro && (
        <PickWithEye
          endpoint="/api/masters/diagnoses"
          placeholder="Diagnosis name or ICD…"
          render={(i) => (
            <span className="flex justify-between">
              {i.name} <span className="text-xs text-muted">{i.icd}</span>
            </span>
          )}
          onAdd={(i, eye) => act(() => post(`/api/visits/${vid}/diagnoses`, { diagnosisId: i.id, eye }))}
        />
      )}
      <ErrorBox error={err} />
      <ul className="mt-2 divide-y divide-line">
        {data.diagnoses.map((d: any) => (
          <li key={d.id} className="flex items-center gap-2 py-1.5 text-sm">
            {d.primary && <span className="chip bg-primary text-white">Primary</span>}
            <span className="font-medium">{d.name}</span>
            <span className="text-xs text-muted">{d.icd}</span>
            <EyeTag eye={d.eye} />
            {!ro && (
              <button className="ml-auto text-xs text-allergy hover:underline" onClick={() => act(() => del(`/api/visits/${vid}/diagnoses/${d.id}`))}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function MedicineRow({ m, vid, ro, act }: { m: any; vid: number; ro: boolean; act: (fn: () => Promise<unknown>) => Promise<boolean> }) {
  const [reason, setReason] = useState("");
  const [overriding, setOverriding] = useState(false);
  return (
    <>
      <tr className={m.blocking ? "bg-allergy-bg" : ""} data-testid={m.blocking ? "clash-row" : undefined}>
        <td className={`font-medium ${m.blocking ? "text-allergy" : ""}`}>
          {m.name}
          <div className="text-xs font-normal text-muted">{m.salt}</div>
        </td>
        <td>
          <EyeTag eye={m.eye} />
        </td>
        <td className="text-muted">
          {m.dose} · {m.frequency} · {m.duration}
        </td>
        <td className="text-right">
          {m.clash && m.overrideReason && <span className="chip mr-2 bg-warn-bg text-warn" title={m.overrideReason}>Overridden</span>}
          {!ro && (
            <button className="text-xs text-allergy hover:underline" onClick={() => act(() => del(`/api/visits/${vid}/medicines/${m.id}`))}>
              {m.blocking ? "Replace" : "Remove"}
            </button>
          )}
          {!ro && m.blocking && (
            <button className="ml-3 text-xs text-primary hover:underline" onClick={() => setOverriding((x) => !x)}>
              Override
            </button>
          )}
        </td>
      </tr>
      {overriding && m.blocking && (
        <tr className="bg-allergy-bg">
          <td colSpan={4}>
            <div className="flex gap-2">
              <input className="input flex-1" placeholder="Reason for overriding the allergy (stored in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
              <button className="btn-danger" disabled={reason.trim().length < 5} onClick={() => act(() => patch(`/api/visits/${vid}/medicines/${m.id}`, { overrideReason: reason }))}>
                Override
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function MedicinesCard({ data, reload, ro }: { data: VisitData; reload: Reload; ro: boolean }) {
  const { err, act } = useAct(reload);
  const vid = data.visit.id;
  const blocking = data.medicines.filter((m: any) => m.blocking);
  return (
    <Card id="medicines" title="Medicines">
      {blocking.length > 0 && (
        <div className="mb-3 rounded-md border border-allergy bg-allergy-bg px-3 py-2 text-sm font-semibold text-allergy" role="alert" data-testid="allergy-banner">
          ⚠ Allergy clash: {blocking.map((m: any) => m.name).join(", ")} contains a salt this patient is allergic to. Replace it or override with a reason before signing.
        </div>
      )}
      {!ro && (
        <PickWithEye
          endpoint="/api/masters/medicines"
          placeholder="Medicine or salt…"
          render={(i) => (
            <span className="flex justify-between gap-2">
              {i.name} <span className="text-xs text-muted">{i.salt}</span>
            </span>
          )}
          onAdd={(i, eye) => act(() => post(`/api/visits/${vid}/medicines`, { medicineId: i.id, eye }))}
        />
      )}
      <ErrorBox error={err} />
      <table className="tbl mt-2">
        <tbody>
          {data.medicines.map((m: any) => (
            <MedicineRow key={m.id} m={m} vid={vid} ro={ro} act={act} />
          ))}
          {!data.medicines.length && (
            <tr>
              <td className="text-muted">No medicines</td>
            </tr>
          )}
        </tbody>
      </table>
    </Card>
  );
}

function InvestigationsCard({ data, reload, ro }: { data: VisitData; reload: Reload; ro: boolean }) {
  const { err, act } = useAct(reload);
  const vid = data.visit.id;
  return (
    <Card id="investigations" title="Investigations" right={<span className="text-xs font-normal text-muted">Become billable orders</span>}>
      {!ro && (
        <PickWithEye
          endpoint="/api/masters/services"
          placeholder="Add services: name, category or department…"
          render={(i) => (
            <span className="flex justify-between gap-2">
              {i.name}
              <span className="text-xs text-muted">
                {i.category} · {i.department}
              </span>
            </span>
          )}
          onAdd={(i, eye) => act(() => post(`/api/visits/${vid}/orders`, { serviceId: i.id, eye }))}
        />
      )}
      <ErrorBox error={err} />
      <ul className="mt-2 divide-y divide-line">
        {data.orders.map((o: any) => (
          <li key={o.id} className="flex items-center gap-2 py-1.5 text-sm">
            <span className="font-medium">{o.name}</span>
            <EyeTag eye={o.eye} />
            <span className={`chip ${o.billState === "BILLED" ? "bg-green-50 text-success" : "bg-slate-100 text-muted"}`}>{o.billState === "BILLED" ? "Billed" : o.billState === "ON_DRAFT" ? "On draft bill" : "Not billed"}</span>
            {!ro && (
              <button className="ml-auto text-xs text-allergy hover:underline" onClick={() => act(() => del(`/api/visits/${vid}/orders/${o.id}`))}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function SurgeryCard({ data, reload, ro, packages }: { data: VisitData; reload: Reload; ro: boolean; packages: any[] }) {
  const { err, act } = useAct(reload);
  const a = data.surgeryAdvice;
  const [f, setF] = useState({ packageId: a?.packageId ?? "", eye: a?.eye ?? null, priority: a?.priority ?? "ROUTINE", note: a?.note ?? "" });
  const vid = data.visit.id;
  return (
    <Card id="surgery" title="Surgery advised">
      <div className="grid grid-cols-[1fr_auto_auto] items-end gap-3">
        <label>
          <span className="label">Package</span>
          <select className="input" value={f.packageId} disabled={ro} onChange={(e) => setF({ ...f, packageId: Number(e.target.value) || "" })}>
            <option value="">No surgery</option>
            {packages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} (from {fmtINR(Math.min(...(Object.values(p.rates) as number[])))})
              </option>
            ))}
          </select>
        </label>
        <div>
          <span className="label">Eye</span>
          <EyeSelect value={f.eye} onChange={(eye) => setF({ ...f, eye })} disabled={ro} />
        </div>
        <div>
          <span className="label">Priority</span>
          <div className="flex gap-1">
            {["ROUTINE", "URGENT"].map((p) => (
              <button key={p} type="button" disabled={ro} onClick={() => setF({ ...f, priority: p })} className={`btn h-9 border ${f.priority === p ? "border-primary bg-primary-soft text-primary-dark" : "border-line bg-white"}`}>
                {p === "ROUTINE" ? "Routine" : "Urgent"}
              </button>
            ))}
          </div>
        </div>
        <label className="col-span-3">
          <span className="label">Note for the counselor</span>
          <input className="input" value={f.note} disabled={ro} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </label>
      </div>
      {!ro && (
        <div className="mt-3 flex gap-2">
          <button
            className="btn-primary"
            disabled={!f.packageId || !f.eye}
            onClick={() => act(() => put(`/api/visits/${vid}/surgery-advice`, { packageId: f.packageId, eye: f.eye, priority: f.priority, note: f.note || null }))}
          >
            {a ? "Update advice" : "Advise surgery"}
          </button>
          {a && (
            <button
              className="btn-ghost"
              onClick={async () => {
                if (await act(() => del(`/api/visits/${vid}/surgery-advice`))) setF({ packageId: "", eye: null, priority: "ROUTINE", note: "" });
              }}
            >
              Remove
            </button>
          )}
        </div>
      )}
      {a && (
        <div className="mt-2 text-sm text-success">
          Advised {a.packageName} · {a.eye} · {a.priority} — by {a.advisedByName}
        </div>
      )}
      <ErrorBox error={err} />
    </Card>
  );
}

function ReviewCard({ data, reload, ro, today }: { data: VisitData; reload: Reload; ro: boolean; today: string }) {
  const { act, err } = useAct(reload);
  const [n, setN] = useState(String(data.visit.reviewValue ?? 1));
  const [u, setU] = useState(data.visit.reviewUnit ?? "W");
  const preview = Number(n) >= 1 ? reviewDate(today, Number(n), u as any) : null;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (ro || !(Number(n) >= 1)) return;
    const t = setTimeout(() => act(() => put(`/api/visits/${data.visit.id}/review`, { value: Number(n), unit: u })), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, u]);
  return (
    <Card id="review" title="Review">
      <div className="flex items-center gap-2 text-sm">
        After
        <input className="input w-16" value={n} disabled={ro} onChange={(e) => setN(e.target.value.replace(/\D/g, ""))} aria-label="Review after" />
        <select className="input w-20" value={u} disabled={ro} onChange={(e) => setU(e.target.value)} aria-label="Review unit">
          <option value="D">Days</option>
          <option value="W">Weeks</option>
          <option value="M">Months</option>
          <option value="Y">Years</option>
        </select>
        <span className="font-medium">→ {fmtDate(data.visit.status === "SIGNED" ? data.visit.reviewDate : preview)}</span>
      </div>
      <ErrorBox error={err} />
    </Card>
  );
}

function Doctor({ id }: { id: string }) {
  const user = useUser();
  const router = useRouter();
  const { data, reload, error } = useApi<any>(`/api/visits/${id}`);
  const { data: lk } = useApi<any>("/api/lookups");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data || !lk) return error ? <ErrorBox error={error} /> : <Loading />;
  const signed = data.visit.status === "SIGNED";
  const ro = signed || user?.role !== "DOCTOR";
  const notYet = data.visit.stage === "OPTOM";
  return (
    <VisitFrame
      data={data}
      current="DOCTOR"
      sections={[
        ["diagnosis", "Diagnosis"],
        ["medicines", "Medicines"],
        ["investigations", "Investigations"],
        ["surgery", "Surgery advised"],
        ["review", "Review"],
        ["sign", "Sign & complete"],
      ]}
    >
      {signed && (
        <InfoBox>
          Signed by {data.visit.signedByName}. Clinical data is locked. ·{" "}
          <Link className="font-medium underline" href={`/print/rx/${id}`} target="_blank">
            Print Rx
          </Link>
        </InfoBox>
      )}
      {notYet && !signed && <InfoBox tone="warn">The optometrist hasn&apos;t sent this patient yet. You can prepare, but signing needs the hand-off.</InfoBox>}
      <div className="grid grid-cols-[340px_1fr] gap-4">
        <div className="sticky top-44 self-start">
          <Snapshot data={data} />
        </div>
        <div className="space-y-4">
          <DiagnosisCard data={data} reload={reload} ro={ro} />
          <MedicinesCard data={data} reload={reload} ro={ro} />
          <InvestigationsCard data={data} reload={reload} ro={ro} />
          <SurgeryCard key={`s${data.surgeryAdvice?.id ?? 0}`} data={data} reload={reload} ro={ro} packages={lk.packages} />
          <ReviewCard data={data} reload={reload} ro={ro} today={lk.today} />
          <Card id="sign" title="Sign & complete">
            {!signed ? (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  className="btn-success"
                  disabled={ro || busy || data.flags.blockingAllergy || notYet}
                  data-testid="sign-button"
                  onClick={async () => {
                    setErr(null);
                    setBusy(true);
                    try {
                      const r = await post(`/api/visits/${id}/sign`);
                      await reload();
                      if (r.visit.stage) router.refresh();
                    } catch (e) {
                      setErr((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Sign & complete
                </button>
                <span className="text-xs text-muted">
                  {data.flags.blockingAllergy
                    ? "Blocked: resolve the allergy clash first"
                    : `Locks the record and sends the patient to ${data.surgeryAdvice ? "the counselor" : "billing"}.`}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-3 text-sm">
                <span className="text-success">✓ Signed · patient sent to {data.surgeryAdvice ? "counselor" : "billing"}</span>
                <Link className="btn-ghost" href={`/print/rx/${id}`} target="_blank">
                  Print Rx
                </Link>
              </div>
            )}
            <ErrorBox error={err} />
          </Card>
        </div>
      </div>
    </VisitFrame>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AppShell wide>
      <SaveStatusProvider>
        <Doctor id={id} />
      </SaveStatusProvider>
    </AppShell>
  );
}
