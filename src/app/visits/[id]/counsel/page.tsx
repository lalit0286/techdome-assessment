"use client";
import { use, useEffect, useMemo, useState } from "react";
import { ApiError, get, post } from "@/components/api";
import { AppShell, useUser } from "@/components/AppShell";
import { useApi } from "@/components/hooks";
import { SaveStatusProvider } from "@/components/save-status";
import { Card, ErrorBox, EyeSelect, EyeTag, InfoBox, Loading, fmtDate } from "@/components/ui";
import { VisitFrame } from "@/components/VisitFrame";
import { fmtINR, isWorkingDay } from "@/lib/calc";
import { BED_CATEGORIES, BED_LABEL } from "@/lib/config";

const REQUIRED: [string, string][] = [
  ["surgeonId", "Surgeon"],
  ["surgeryDate", "Surgery date"],
  ["theatre", "Theatre"],
  ["slot", "Slot"],
  ["operationType", "Operation type"],
  ["anaesthesia", "Anaesthesia"],
  ["eye", "Eye"],
  ["bedCategory", "Bed category"],
  ["payor", "Payor"],
];

function Booking({ id }: { id: string }) {
  const user = useUser();
  const { data: visit, reload: reloadVisit } = useApi<any>(`/api/visits/${id}`);
  const { data: ctx, reload, error } = useApi<any>(`/api/visits/${id}/booking`);
  const { data: lk } = useApi<any>("/api/lookups");
  const [f, setF] = useState<any>(null);
  const [est, setEst] = useState<any>(null);
  const [taken, setTaken] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ctx || f) return;
    const b = ctx.booking;
    setF({
      surgeonId: b?.surgeonId ?? ctx.defaults.surgeonId,
      surgeryDate: b?.surgeryDate ?? ctx.defaults.surgeryDate,
      theatre: b?.theatre ?? "",
      slot: b?.slot ?? "",
      operationType: b?.operationType ?? ctx.defaults.operationType,
      anaesthesia: b?.anaesthesia ?? "",
      eye: b?.eye ?? ctx.defaults.eye,
      bedCategory: b?.bedCategory ?? ctx.defaults.bedCategory,
      payor: b?.payor ?? ctx.defaults.payor,
      discountPct: b ? String(b.discountBp / 100) : "0",
      followUpDate: b?.followUpDate ?? "",
      reason: "",
      version: b?.version,
    });
  }, [ctx, f]);

  // live estimate: re-priced whenever bed category or discount changes
  useEffect(() => {
    if (!f || !ctx) return;
    const c = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await post("/api/estimate", { packageId: ctx.advice.packageId, bedCategory: f.bedCategory, discountBp: Math.round(Number(f.discountPct || 0) * 100) });
        setEst(r);
      } catch (e) {
        setEst({ error: (e as Error).message });
      }
    }, 200);
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [f?.bedCategory, f?.discountPct, ctx]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!f?.surgeryDate) return;
    const c = new AbortController();
    get(`/api/ot?date=${f.surgeryDate}`, c.signal)
      .then((r) => setTaken(r.taken))
      .catch(() => {});
    return () => c.abort();
  }, [f?.surgeryDate]);

  const clientMissing = useMemo(() => (f ? REQUIRED.filter(([k]) => !f[k]).map(([, l]) => l) : []), [f]);
  if (!visit || !ctx || !lk || !f) return error ? <ErrorBox error={error} /> : <Loading />;

  const ro = user?.role !== "COUNSELOR" || ctx.billed;
  const today = ctx.options.today;
  const pastDate = f.surgeryDate && f.surgeryDate < today;
  const nonWorking = f.surgeryDate && !pastDate && !isWorkingDay(f.surgeryDate, lk.holidays);
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const takenHere = (slot: string) => taken.some((t) => t.theatre === f.theatre && t.slot === slot && t.visitId !== Number(id));

  async function act(action: string) {
    setErr(null);
    setOk(null);
    setMissing([]);
    setBusy(true);
    try {
      const r = await post(`/api/visits/${id}/booking`, {
        action,
        surgeonId: f.surgeonId ? Number(f.surgeonId) : null,
        surgeryDate: f.surgeryDate || null,
        theatre: f.theatre || null,
        slot: f.slot || null,
        operationType: f.operationType || null,
        anaesthesia: f.anaesthesia || null,
        eye: f.eye || null,
        bedCategory: f.bedCategory || null,
        payor: f.payor || null,
        discountBp: Math.round(Number(f.discountPct || 0) * 100),
        followUpDate: f.followUpDate || null,
        reason: f.reason || null,
        version: f.version,
      });
      setF((x: any) => ({ ...x, version: r.booking.version }));
      setOk(
        r.booking.status === "CONFIRMED"
          ? `Confirmed: ${r.booking.theatre} · ${fmtDate(r.booking.surgeryDate)} · ${r.booking.slot}. Patient moved to billing.`
          : `Saved as ${r.booking.status.toLowerCase()}.`,
      );
      reload();
      reloadVisit();
    } catch (e) {
      if (e instanceof ApiError && e.data.missing) setMissing(e.data.missing);
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const a = ctx.advice;
  return (
    <VisitFrame data={visit} current="COUNSELOR">
      {ctx.booking && (
        <InfoBox tone={ctx.booking.status === "CONFIRMED" ? "success" : "info"}>
          Current booking: <b>{ctx.booking.status}</b>
          {ctx.booking.status === "CONFIRMED" && ` · ${ctx.booking.theatre} ${fmtDate(ctx.booking.surgeryDate)} ${ctx.booking.slot}`}
          {ctx.booking.reason && ` · reason: ${ctx.booking.reason}`}
          {ctx.billed && " · package billed, booking locked"}
        </InfoBox>
      )}
      <div className="grid grid-cols-[1fr_360px] gap-4">
        <div className="space-y-4">
          <Card title="From the doctor" right={<span className="text-xs font-normal text-muted">read-only</span>}>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <span className="label">Advised surgery</span>
                {a.packageName} <EyeTag eye={a.eye} />
              </div>
              <div>
                <span className="label">Priority</span>
                <span className={a.priority === "URGENT" ? "font-semibold text-allergy" : ""}>{a.priority === "URGENT" ? "Urgent" : "Routine"}</span>
              </div>
              <div>
                <span className="label">Diagnosis</span>
                {ctx.diagnoses.map((d: any) => `${d.name}${d.eye ? ` (${d.eye})` : ""}`).join(", ") || "—"}
              </div>
              <div>
                <span className="label">Advised by</span>
                {a.advisedByName}
              </div>
              {a.note && (
                <div className="col-span-2">
                  <span className="label">Note</span>
                  {a.note}
                </div>
              )}
            </div>
          </Card>
          <Card title="Surgery booking">
            <fieldset disabled={ro} className="grid grid-cols-3 gap-3">
              <label>
                <span className="label">Surgeon *</span>
                <select className="input" value={f.surgeonId ?? ""} onChange={(e) => set("surgeonId", e.target.value)}>
                  <option value="">—</option>
                  {lk.doctors.map((d: any) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">Surgery date * (Mon–Sat)</span>
                <input className={`input ${pastDate || nonWorking ? "input-flag" : ""}`} type="date" min={today} value={f.surgeryDate ?? ""} onChange={(e) => set("surgeryDate", e.target.value)} />
                {pastDate && <span className="text-xs text-allergy">Past dates are not allowed</span>}
                {nonWorking && <span className="text-xs text-warn">Not a working day</span>}
              </label>
              <label>
                <span className="label">Theatre *</span>
                <select className="input" value={f.theatre} onChange={(e) => set("theatre", e.target.value)}>
                  <option value="">—</option>
                  {ctx.options.theatres.map((t: string) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <div className="col-span-3">
                <span className="label">Slot *</span>
                <div className="flex flex-wrap gap-1">
                  {ctx.options.slots.map((s: string) => {
                    const busySlot = f.theatre && takenHere(s);
                    return (
                      <button
                        type="button"
                        key={s}
                        disabled={!!busySlot || ro}
                        onClick={() => set("slot", s)}
                        className={`btn h-9 border ${f.slot === s ? "border-primary bg-primary text-white" : busySlot ? "border-line bg-slate-100 text-muted line-through" : "border-line bg-white"}`}
                        title={busySlot ? "Booked" : undefined}
                      >
                        {s}
                      </button>
                    );
                  })}
                </div>
              </div>
              <label>
                <span className="label">Operation type *</span>
                <select className="input" value={f.operationType} onChange={(e) => set("operationType", e.target.value)}>
                  <option value="">—</option>
                  {ctx.options.operationTypes.map((t: string) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">Anaesthesia *</span>
                <select className="input" value={f.anaesthesia} onChange={(e) => set("anaesthesia", e.target.value)}>
                  <option value="">—</option>
                  {ctx.options.anaesthesia.map((t: string) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <div>
                <span className="label">Eye *</span>
                <EyeSelect value={f.eye} onChange={(v) => set("eye", v)} disabled={ro} />
              </div>
              <label>
                <span className="label">Bed category *</span>
                <select className="input" value={f.bedCategory} onChange={(e) => set("bedCategory", e.target.value)}>
                  {BED_CATEGORIES.map((b) => (
                    <option key={b} value={b}>
                      {BED_LABEL[b]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">Payor *</span>
                <select className="input" value={f.payor} onChange={(e) => set("payor", e.target.value)}>
                  <option value="">—</option>
                  {ctx.options.payors.map((t: string) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">Discount %</span>
                <input className={`input ${est?.needsApproval ? "input-flag" : ""}`} inputMode="decimal" value={f.discountPct} onChange={(e) => set("discountPct", e.target.value.replace(/[^\d.]/g, ""))} />
              </label>
            </fieldset>
            {!ro && (
              <div className="mt-4 space-y-3 border-t border-line pt-3">
                <div className="flex flex-wrap items-center gap-3">
                  <button className="btn-success" disabled={busy || est?.needsApproval || pastDate} onClick={() => act("CONFIRM")} data-testid="confirm">
                    Confirm booking
                  </button>
                  {(missing.length > 0 || clientMissing.length > 0) && (
                    <span className="text-sm text-allergy" data-testid="missing">
                      Missing: {(missing.length ? missing : clientMissing).join(", ")}
                    </span>
                  )}
                  {est?.needsApproval && <span className="text-sm font-medium text-warn">{est.message}</span>}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex items-end gap-2">
                    <label className="flex-1">
                      <span className="label">Follow-up date (for Pending)</span>
                      <input className="input" type="date" min={today} value={f.followUpDate} onChange={(e) => set("followUpDate", e.target.value)} />
                    </label>
                    <button className="btn-ghost" disabled={busy} onClick={() => act("PENDING")}>
                      Save as pending
                    </button>
                  </div>
                  <div className="flex items-end gap-2">
                    <label className="flex-1">
                      <span className="label">Reason (for Postpone / Cancel)</span>
                      <input className="input" value={f.reason} onChange={(e) => set("reason", e.target.value)} />
                    </label>
                    <button className="btn-ghost" disabled={busy} onClick={() => act("POSTPONE")}>
                      Postpone
                    </button>
                    <button className="btn-ghost text-allergy" disabled={busy} onClick={() => act("CANCEL")}>
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
            )}
            <div className="mt-3 space-y-2">
              <ErrorBox error={err} />
              {ok && <InfoBox tone="success">{ok}</InfoBox>}
            </div>
          </Card>
        </div>
        <div className="sticky top-44 self-start">
          <Card title="Live estimate">
            {est?.error ? (
              <ErrorBox error={est.error} />
            ) : est ? (
              <div className="space-y-3 text-sm">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th className="text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        {est.packageName} · <EyeTag eye={f.eye} />
                        <div className="text-xs text-muted">{BED_LABEL[f.bedCategory]}</div>
                      </td>
                      <td className="text-right">{fmtINR(est.ratePaise)}</td>
                    </tr>
                    <tr>
                      <td>
                        Discount {est.discountBp / 100}% <span className="text-xs text-muted">(max {est.maxDiscountBp / 100}%)</span>
                      </td>
                      <td className="text-right">− {fmtINR(est.discountPaise)}</td>
                    </tr>
                    <tr className="font-semibold">
                      <td>Net estimate</td>
                      <td className="text-right" data-testid="estimate-net">
                        {fmtINR(est.netPaise)}
                      </td>
                    </tr>
                  </tbody>
                </table>
                {est.needsApproval && <div className="rounded-md bg-warn-bg p-2 text-xs font-medium text-warn">Needs approval — can&apos;t confirm</div>}
                <div>
                  <span className="label">By bed category</span>
                  <ul className="grid grid-cols-2 gap-1 text-xs">
                    {BED_CATEGORIES.map((b) => (
                      <li key={b} className={`rounded border px-2 py-1 ${b === f.bedCategory ? "border-primary bg-primary-soft" : "border-line"}`}>
                        {BED_LABEL[b]}: {est.byBed[b] != null ? fmtINR(est.byBed[b]) : "—"}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <Loading />
            )}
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
        <Booking id={id} />
      </SaveStatusProvider>
    </AppShell>
  );
}
