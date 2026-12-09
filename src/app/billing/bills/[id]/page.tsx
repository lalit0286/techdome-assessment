"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useMemo, useState } from "react";
import { del, get, post, put } from "@/components/api";
import { AppShell } from "@/components/AppShell";
import { TypeAhead } from "@/components/TypeAhead";
import { Card, ErrorBox, EyeSelect, EyeTag, InfoBox, Loading, fmtDate } from "@/components/ui";
import { autoAdjust, fmtINR, lineNet, rupeesToPaise, validatePayments } from "@/lib/calc";
import { BED_CATEGORIES, BED_LABEL, PAY_MODES } from "@/lib/config";

interface Line {
  id?: number;
  kind: "SERVICE" | "ORDER" | "PACKAGE";
  serviceId?: number | null;
  sourceOrderId?: number | null;
  bookingId?: number | null;
  name: string;
  eye: string | null;
  ratePaise: number;
  qty: number;
  discountPct: string;
  maxDiscountBp: number;
  eyeRelated?: boolean;
}
interface Pay {
  mode: string;
  amount: string;
  reference: string;
}

function toLines(ls: any[]): Line[] {
  return ls.map((l) => ({
    id: l.id,
    kind: l.kind,
    serviceId: l.serviceId,
    sourceOrderId: l.sourceOrderId,
    bookingId: l.bookingId,
    name: l.name,
    eye: l.eye,
    ratePaise: l.ratePaise,
    qty: l.qty,
    discountPct: String(l.discountBp / 100),
    maxDiscountBp: l.maxDiscountBp,
  }));
}
const bp = (pct: string) => Math.round(Number(pct || 0) * 100);

function BillEditor({ id }: { id: string }) {
  const router = useRouter();
  const [b, setB] = useState<any>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [pays, setPays] = useState<Pay[]>([]);
  const [bed, setBed] = useState("GENERAL");
  const [auto, setAuto] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [svc, setSvc] = useState<any>(null);
  const [svcEye, setSvcEye] = useState<string | null>(null);

  function apply(r: any) {
    setB(r);
    setLines(toLines(r.lines));
    setPays(r.payments.map((p: any) => ({ mode: p.mode, amount: String(p.amountPaise / 100), reference: p.reference ?? "" })));
    setBed(r.bill.bedCategory);
    setAuto(r.bill.autoAdjust);
    setDirty(false);
  }
  useEffect(() => {
    get(`/api/bills/${id}`).then(apply).catch((e) => setErr(e.message));
  }, [id]);

  const draft = b?.bill.status === "DRAFT";
  // Client mirror of the server rules, for instant feedback only.
  const calc = useMemo(() => {
    let gross = 0, disc = 0, net = 0, approval = false;
    for (const l of lines) {
      const r = lineNet({ ratePaise: l.ratePaise, qty: l.qty, discountBp: Math.min(bp(l.discountPct), 10000), maxDiscountBp: l.maxDiscountBp });
      gross += r.grossPaise;
      disc += r.discountPaise;
      net += r.netPaise;
      approval ||= r.needsApproval;
    }
    const avail = b?.advance.availablePaise ?? 0;
    const adj = draft ? autoAdjust(auto ? avail : 0, net) : { adjustedPaise: b?.bill.adjustedPaise ?? 0, payablePaise: b?.bill.payablePaise ?? 0, advanceLeftPaise: avail };
    const payRows = pays.filter((p) => p.amount !== "").map((p) => ({ mode: p.mode, amountPaise: rupeesToPaise(Number(p.amount)) }));
    const paid = payRows.reduce((a, p) => a + p.amountPaise, 0);
    const payErr = validatePayments(payRows, adj.payablePaise);
    return { gross, disc, net, approval, ...adj, paid, payErr };
  }, [lines, pays, auto, b, draft]);

  function body() {
    return {
      bedCategory: bed,
      autoAdjust: auto,
      lines: lines.map((l) => ({ kind: l.kind, serviceId: l.serviceId, sourceOrderId: l.sourceOrderId, bookingId: l.bookingId, eye: l.eye, qty: l.qty, discountBp: bp(l.discountPct) })),
      payments: pays.filter((p) => p.amount !== "" && Number(p.amount) > 0).map((p) => ({ mode: p.mode, amountPaise: rupeesToPaise(Number(p.amount)), reference: p.reference || null })),
    };
  }
  async function wrap(fn: () => Promise<void>) {
    setErr(null);
    setInfo(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const saveDraft = () => wrap(async () => apply(await put(`/api/bills/${id}`, body())));
  const flushThen = async (path: string) => {
    if (dirty) apply(await put(`/api/bills/${id}`, body()));
    const r = await post(path);
    apply(r);
    if (r.message) setInfo(r.message);
  };

  if (!b) return err ? <ErrorBox error={err} /> : <Loading />;
  const touch = () => setDirty(true);
  const p = b.patient;

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-6 px-4 py-3">
        <div>
          <div className="text-base font-semibold">
            {p.firstName} {p.lastName}
          </div>
          <div className="text-xs text-muted">
            {p.uhid} · Party: Patient
          </div>
        </div>
        <div className="text-sm">
          Bill: <b data-testid="bill-number">{b.bill.number ?? "Draft — no number yet"}</b>
          {b.bill.savedAt && <span className="text-muted"> · saved {fmtDate(b.bill.savedAt.slice(0, 10))}</span>}
        </div>
        <div className="text-sm text-muted">Doctor: {b.bill.doctorName ?? "—"}</div>
        <label className="ml-auto flex items-center gap-2 text-sm">
          Bed category / rate type
          <select
            className="input w-32"
            value={bed}
            disabled={!draft}
            onChange={(e) => {
              setBed(e.target.value);
              touch();
            }}
          >
            {BED_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {BED_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <Link href={`/billing?patient=${p.id}`} className="btn-ghost">
          ← Patient account
        </Link>
      </div>
      {!draft && <InfoBox tone="success">Saved bill {b.bill.number}. Lines and prices are frozen.</InfoBox>}
      {dirty && draft && <InfoBox tone="warn">Unsaved changes — prices are re-checked against today&apos;s rate list when you save the draft.</InfoBox>}

      <div className="grid grid-cols-[1fr_360px] gap-4">
        <div className="space-y-4">
          <Card
            title="Services"
            right={
              draft && (
                <div className="flex gap-2">
                  <button className="btn-ghost h-8" disabled={busy || !b.bill.visitId} onClick={() => wrap(() => flushThen(`/api/bills/${id}/get-investigations`))}>
                    Get Investigations
                  </button>
                  <button className="btn-ghost h-8" disabled={busy || !b.bill.visitId} onClick={() => wrap(() => flushThen(`/api/bills/${id}/package`))}>
                    Package
                  </button>
                </div>
              )
            }
          >
            {draft && (
              <div className="mb-3 flex items-center gap-2">
                <div className="flex-1">
                  {svc ? (
                    <div className="flex h-9 items-center justify-between rounded-md border border-primary bg-primary-soft px-2.5 text-sm">
                      {svc.name}
                      <button onClick={() => setSvc(null)} aria-label="Clear">
                        ×
                      </button>
                    </div>
                  ) : (
                    <TypeAhead endpoint="/api/masters/services" placeholder="Add services: name, code, category…" onPick={setSvc} render={(i: any) => <span className="flex justify-between">{i.name}<span className="text-xs text-muted">{i.code} · {i.category}</span></span>} />
                  )}
                </div>
                {svc?.eyeRelated && <EyeSelect value={svcEye} onChange={setSvcEye} />}
                <button
                  className="btn-primary"
                  disabled={!svc || (svc.eyeRelated && !svcEye)}
                  onClick={async () => {
                    if (lines.some((l) => l.serviceId === svc.id)) return setErr(`${svc.name} is already on this bill`);
                    // price comes from the server when the draft is saved; add, then save so the user sees the rate
                    const next: Line[] = [...lines, { kind: "SERVICE", serviceId: svc.id, name: svc.name, eye: svc.eyeRelated ? svcEye : null, ratePaise: 0, qty: 1, discountPct: "0", maxDiscountBp: svc.maxDiscountPctBp }];
                    setSvc(null);
                    setSvcEye(null);
                    await wrap(async () => apply(await put(`/api/bills/${id}`, { ...body(), lines: next.map((l) => ({ kind: l.kind, serviceId: l.serviceId, sourceOrderId: l.sourceOrderId, bookingId: l.bookingId, eye: l.eye, qty: l.qty, discountBp: bp(l.discountPct) })) })));
                  }}
                >
                  Add
                </button>
              </div>
            )}
            <table className="tbl">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Eye</th>
                  <th className="text-right">Rate</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Disc %</th>
                  <th className="text-right">Net</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const r = lineNet({ ratePaise: l.ratePaise, qty: l.qty, discountBp: Math.min(bp(l.discountPct), 10000), maxDiscountBp: l.maxDiscountBp });
                  return (
                    <tr key={`${l.kind}-${l.serviceId ?? l.bookingId}-${i}`} className={r.needsApproval ? "bg-warn-bg" : ""}>
                      <td>
                        <div className="font-medium">{l.name}</div>
                        <div className="text-xs text-muted">{l.kind === "ORDER" ? "Doctor's order" : l.kind === "PACKAGE" ? "Surgery package" : "Service"}</div>
                      </td>
                      <td>
                        <EyeTag eye={l.eye} />
                      </td>
                      <td className="text-right">{fmtINR(l.ratePaise)}</td>
                      <td className="text-right">
                        <input
                          className="input h-8 w-14 text-right"
                          disabled={!draft || l.kind === "PACKAGE"}
                          value={l.qty}
                          onChange={(e) => {
                            const v = Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1);
                            setLines((x) => x.map((y, j) => (j === i ? { ...y, qty: v } : y)));
                            touch();
                          }}
                          aria-label="Quantity"
                        />
                      </td>
                      <td className="text-right">
                        <input
                          className={`input h-8 w-16 text-right ${r.needsApproval ? "input-flag" : ""}`}
                          disabled={!draft}
                          value={l.discountPct}
                          onChange={(e) => {
                            setLines((x) => x.map((y, j) => (j === i ? { ...y, discountPct: e.target.value.replace(/[^\d.]/g, "") } : y)));
                            touch();
                          }}
                          title={`Max ${l.maxDiscountBp / 100}%`}
                          aria-label="Discount percent"
                        />
                        {r.needsApproval && <div className="text-[11px] text-warn">max {l.maxDiscountBp / 100}% · needs approval</div>}
                      </td>
                      <td className="text-right font-medium">{fmtINR(r.netPaise)}</td>
                      <td className="text-right">
                        {draft && (
                          <button
                            className="text-xs text-allergy hover:underline"
                            onClick={() => {
                              setLines((x) => x.filter((_, j) => j !== i));
                              touch();
                            }}
                          >
                            Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!lines.length && (
                  <tr>
                    <td colSpan={7} className="text-muted">
                      No lines yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>

          <Card
            title="Pay type details"
            right={
              draft && (
                <button
                  className="btn-ghost h-8"
                  onClick={() => {
                    const rest = Math.max(0, calc.payablePaise - calc.paid);
                    setPays((x) => [...x, { mode: x.some((p) => p.mode === "CASH") ? "UPI" : "CASH", amount: rest ? String(rest / 100) : "", reference: "" }]);
                    touch();
                  }}
                >
                  + Add row
                </button>
              )
            }
          >
            <table className="tbl">
              <thead>
                <tr>
                  <th>Mode</th>
                  <th className="text-right">Amount (₹)</th>
                  <th>Reference</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {pays.map((p, i) => (
                  <tr key={i}>
                    <td>
                      <select
                        className="input h-8 w-28"
                        disabled={!draft}
                        value={p.mode}
                        onChange={(e) => {
                          setPays((x) => x.map((y, j) => (j === i ? { ...y, mode: e.target.value } : y)));
                          touch();
                        }}
                      >
                        {PAY_MODES.map((m) => (
                          <option key={m} value={m} disabled={m === "CARD" && pays.some((q, k) => k !== i && q.mode === "CARD")}>
                            {m === "CARD" ? "CARD / POS" : m}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="text-right">
                      <input
                        className="input h-8 w-28 text-right"
                        disabled={!draft}
                        value={p.amount}
                        inputMode="decimal"
                        onChange={(e) => {
                          setPays((x) => x.map((y, j) => (j === i ? { ...y, amount: e.target.value.replace(/[^\d.]/g, "") } : y)));
                          touch();
                        }}
                        aria-label="Amount"
                      />
                    </td>
                    <td>
                      <input
                        className="input h-8"
                        disabled={!draft}
                        value={p.reference}
                        onChange={(e) => {
                          setPays((x) => x.map((y, j) => (j === i ? { ...y, reference: e.target.value } : y)));
                          touch();
                        }}
                        aria-label="Reference"
                      />
                    </td>
                    <td className="text-right">
                      {draft && (
                        <button
                          className="text-xs text-allergy hover:underline"
                          onClick={() => {
                            setPays((x) => x.filter((_, j) => j !== i));
                            touch();
                          }}
                        >
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!pays.length && (
                  <tr>
                    <td colSpan={4} className="text-muted">
                      No payment rows {calc.payablePaise === 0 ? "(nothing payable)" : ""}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>
        </div>

        <div className="sticky top-16 self-start">
          <Card title="Payment">
            <dl className="space-y-1.5 text-sm">
              <Row k="Gross" v={fmtINR(calc.gross)} />
              <Row k="Discount" v={`− ${fmtINR(calc.disc)}`} />
              <Row k="Net bill" v={fmtINR(calc.net)} strong testid="net" />
              <div className="my-2 border-t border-line" />
              <Row k="Deposited amount" v={fmtINR(b.advance.depositedPaise)} />
              <Row k="Advance available" v={fmtINR(b.advance.availablePaise)} />
              <label className="flex items-center gap-2 py-1">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  disabled={!draft}
                  checked={auto}
                  onChange={(e) => {
                    setAuto(e.target.checked);
                    touch();
                  }}
                />
                Auto adjust advance
              </label>
              <Row k="Adjusted" v={`− ${fmtINR(calc.adjustedPaise)}`} testid="adjusted" />
              <Row k="Payable" v={fmtINR(calc.payablePaise)} strong testid="payable" />
              {draft && <Row k="Advance left after" v={fmtINR(calc.advanceLeftPaise)} testid="advance-left" />}
              <div className="my-2 border-t border-line" />
              <Row k="Payments entered" v={fmtINR(calc.paid)} />
            </dl>
            {draft && (
              <div className="mt-3 space-y-2">
                {calc.approval && <div className="rounded-md bg-warn-bg p-2 text-xs font-medium text-warn">A discount is above its limit: this bill stays a draft pending approval.</div>}
                {calc.payErr && lines.length > 0 && <div className="text-xs text-allergy">{calc.payErr}</div>}
                <div className="flex gap-2">
                  <button className="btn-ghost flex-1" disabled={busy} onClick={saveDraft}>
                    Save draft
                  </button>
                  <button
                    className="btn-success flex-1"
                    disabled={busy || calc.approval || !lines.length || !!calc.payErr}
                    data-testid="save-bill"
                    onClick={() =>
                      wrap(async () => {
                        apply(await put(`/api/bills/${id}`, body()));
                        const r = await post(`/api/bills/${id}/save`);
                        apply(r);
                        setInfo(`Saved as ${r.bill.number}`);
                      })
                    }
                  >
                    Save bill
                  </button>
                </div>
                <button
                  className="w-full text-xs text-allergy hover:underline"
                  onClick={() =>
                    wrap(async () => {
                      await del(`/api/bills/${id}`);
                      router.push(`/billing?patient=${p.id}`);
                    })
                  }
                >
                  Discard draft
                </button>
              </div>
            )}
            {b.adjustments.length > 0 && (
              <div className="mt-3 text-xs text-muted">Adjusted from: {b.adjustments.map((a: any) => `${a.receiptNumber} (${fmtINR(a.amountPaise)})`).join(", ")}</div>
            )}
          </Card>
          <div className="mt-3 space-y-2">
            <ErrorBox error={err} />
            {info && <InfoBox>{info}</InfoBox>}
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ k, v, strong, testid }: { k: string; v: string; strong?: boolean; testid?: string }) {
  return (
    <div className={`flex justify-between ${strong ? "font-semibold" : ""}`}>
      <dt className={strong ? "" : "text-muted"}>{k}</dt>
      <dd data-testid={testid}>{v}</dd>
    </div>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AppShell wide>
      <BillEditor id={id} />
    </AppShell>
  );
}
