"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { get, post } from "@/components/api";
import { AppShell } from "@/components/AppShell";
import { useApi } from "@/components/hooks";
import { Card, ErrorBox, Field, InfoBox, StageBadge, fmtDate } from "@/components/ui";
import { fmtINR, rupeesToPaise } from "@/lib/calc";
import { PAY_MODES } from "@/lib/config";

function Account({ patientId }: { patientId: number }) {
  const router = useRouter();
  const { data: p } = useApi<any>(`/api/patients/${patientId}`);
  const { data: acc, reload } = useApi<any>(`/api/patients/${patientId}/account`);
  const [amt, setAmt] = useState("");
  const [payType, setPayType] = useState("CASH");
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!p || !acc) return null;
  const todayVisit = p.visits[0];
  return (
    <div className="space-y-4">
      <div className="card flex items-center gap-6 px-4 py-3">
        <div>
          <div className="text-base font-semibold">
            {p.patient.firstName} {p.patient.lastName}
          </div>
          <div className="text-xs text-muted">
            {p.patient.uhid} · {p.patient.age} y · {p.patient.mobile}
          </div>
        </div>
        {todayVisit && (
          <div className="text-sm">
            Latest visit {fmtDate(todayVisit.visitDate)} <StageBadge stage={todayVisit.stage} />
          </div>
        )}
        <div className="ml-auto text-sm">
          Advance available: <b data-testid="advance-available">{fmtINR(acc.availablePaise)}</b>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Card title="Advance receipt">
          <form
            className="flex items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setErr(null);
              setMsg(null);
              const r = Number(amt);
              if (!(r > 0)) return setErr("Enter an amount");
              try {
                const res = await post("/api/advance-receipts", { patientId, amountPaise: rupeesToPaise(r), payType });
                setMsg(`Receipt ${res.receipt.number} · ${fmtINR(res.receipt.amountPaise)}`);
                setAmt("");
                reload();
              } catch (e) {
                setErr((e as Error).message);
              }
            }}
          >
            <Field label="Amount (₹)" className="flex-1">
              <input className="input" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ""))} />
            </Field>
            <Field label="Pay type">
              <select className="input w-28" value={payType} onChange={(e) => setPayType(e.target.value)}>
                {PAY_MODES.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <button className="btn-primary">Take advance</button>
          </form>
          <div className="mt-2 space-y-2">
            <ErrorBox error={err} />
            {msg && <InfoBox tone="success">{msg}</InfoBox>}
          </div>
          <table className="tbl mt-3">
            <thead>
              <tr>
                <th>Receipt</th>
                <th>Type</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Available</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {acc.receipts.map((r: any) => (
                <tr key={r.id}>
                  <td className="font-medium">{r.number}</td>
                  <td>{r.payType}</td>
                  <td className="text-right">{fmtINR(r.amountPaise)}</td>
                  <td className="text-right">{fmtINR(r.availablePaise)}</td>
                  <td className="text-xs">{r.status.replace("_", " ")}</td>
                </tr>
              ))}
              {!acc.receipts.length && (
                <tr>
                  <td colSpan={5} className="text-muted">
                    No advances
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
        <Card
          title="Bills"
          right={
            <button
              className="btn-primary h-8"
              onClick={async () => {
                const r = await post("/api/bills", { patientId, visitId: todayVisit?.id ?? null });
                router.push(`/billing/bills/${r.bill.id}`);
              }}
            >
              + New bill
            </button>
          }
        >
          <table className="tbl">
            <thead>
              <tr>
                <th>Number</th>
                <th>Status</th>
                <th className="text-right">Net</th>
                <th className="text-right">Payable</th>
              </tr>
            </thead>
            <tbody>
              {acc.bills.map((b: any) => (
                <tr key={b.id}>
                  <td>
                    <Link className="font-medium text-primary hover:underline" href={`/billing/bills/${b.id}`}>
                      {b.number ?? `Draft #${b.id}`}
                    </Link>
                  </td>
                  <td>{b.status === "SAVED" ? <span className="chip bg-green-50 text-success">Saved</span> : <span className="chip bg-slate-100">Draft</span>}</td>
                  <td className="text-right">{fmtINR(b.netPaise)}</td>
                  <td className="text-right">{fmtINR(b.payablePaise)}</td>
                </tr>
              ))}
              {!acc.bills.length && (
                <tr>
                  <td colSpan={4} className="text-muted">
                    No bills yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}

function Billing() {
  const sp = useSearchParams();
  const router = useRouter();
  const patientId = sp.get("patient") ? Number(sp.get("patient")) : null;
  const { data: wl } = useApi<any>("/api/billing/worklist", { poll: 5000 });
  const [q, setQ] = useState("");
  const [res, setRes] = useState<any[]>([]);
  useEffect(() => {
    if (!q.trim()) return setRes([]);
    const c = new AbortController();
    const t = setTimeout(() => get(`/api/patients?q=${encodeURIComponent(q)}`, c.signal).then((r) => setRes(r.patients)).catch(() => {}), 250);
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [q]);
  const pick = (id: number) => router.push(`/billing?patient=${id}`);
  return (
    <div className="grid grid-cols-[300px_1fr] gap-4">
      <div className="space-y-4">
        <Card title="Find patient">
          <input className="input" placeholder="UHID, name or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="mt-2 divide-y divide-line text-sm">
            {res.map((p) => (
              <li key={p.id}>
                <button className="w-full px-1 py-1.5 text-left hover:bg-primary-soft" onClick={() => pick(p.id)}>
                  {p.firstName} {p.lastName} <span className="text-xs text-muted">{p.uhid}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Today at billing">
          <ul className="divide-y divide-line text-sm">
            {wl?.visits.map((v: any) => (
              <li key={v.visitId}>
                <button className={`flex w-full items-center justify-between px-1 py-1.5 text-left hover:bg-primary-soft ${patientId === v.patientId ? "bg-primary-soft" : ""}`} onClick={() => pick(v.patientId)}>
                  <span>
                    {v.name} <span className="text-xs text-muted">{v.uhid}</span>
                  </span>
                  <StageBadge stage={v.stage} />
                </button>
              </li>
            ))}
            {!wl?.visits.length && <li className="py-1 text-muted">Nobody yet</li>}
          </ul>
        </Card>
      </div>
      <div>{patientId ? <Account key={patientId} patientId={patientId} /> : <div className="card p-8 text-center text-sm text-muted">Pick a patient</div>}</div>
    </div>
  );
}

export default function Page() {
  return (
    <AppShell wide>
      <Suspense>
        <Billing />
      </Suspense>
    </AppShell>
  );
}
