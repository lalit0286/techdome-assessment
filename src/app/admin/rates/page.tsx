"use client";
import { useEffect, useState } from "react";
import { put } from "@/components/api";
import { AppShell } from "@/components/AppShell";
import { useApi } from "@/components/hooks";
import { Card, ErrorBox, InfoBox, Loading } from "@/components/ui";
import { rupeesToPaise } from "@/lib/calc";
import { BED_CATEGORIES, BED_LABEL } from "@/lib/config";

type Row = { serviceId: number; code: string; name: string; department: string; active: boolean; max: string; rates: Record<string, string>; dirty?: boolean };

function Rates() {
  const { data, reload } = useApi<any>("/api/admin/rates");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  useEffect(() => {
    if (data)
      setRows(
        data.rows.map((r: any) => ({
          serviceId: r.serviceId,
          code: r.code,
          name: r.name,
          department: r.department,
          active: r.active,
          max: String(r.maxDiscountPctBp / 100),
          rates: Object.fromEntries(BED_CATEGORIES.map((b) => [b, r.rates[b] != null ? String(r.rates[b] / 100) : ""])),
        })),
      );
  }, [data]);
  if (!rows) return <Loading />;
  const dirty = rows.filter((r) => r.dirty);
  const edit = (i: number, patch: Partial<Row>) => setRows((x) => x!.map((r, j) => (j === i ? { ...r, ...patch, dirty: true } : r)));
  return (
    <Card
      title="Rate list · Main branch · all services"
      right={
        <div className="flex items-center gap-2">
          <span className="text-xs font-normal text-muted">{dirty.length} changed</span>
          <button className="btn-ghost h-8" onClick={() => reload()}>
            Load all services
          </button>
          <button
            className="btn-primary h-8"
            disabled={!dirty.length}
            onClick={async () => {
              setErr(null);
              setOk(null);
              try {
                await put("/api/admin/rates", {
                  rows: dirty.map((r) => ({
                    serviceId: r.serviceId,
                    maxDiscountPctBp: Math.round(Number(r.max || 0) * 100),
                    rates: Object.fromEntries(Object.entries(r.rates).filter(([, v]) => v !== "").map(([k, v]) => [k, rupeesToPaise(Number(v))])),
                  })),
                });
                setOk(`Saved ${dirty.length} row(s). New bills use the new prices at once; saved bills keep theirs.`);
                reload();
              } catch (e) {
                setErr((e as Error).message);
              }
            }}
          >
            Save changes
          </button>
        </div>
      }
    >
      <div className="mb-3 space-y-2">
        <ErrorBox error={err} />
        {ok && <InfoBox tone="success">{ok}</InfoBox>}
      </div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Code</th>
            <th>Service</th>
            <th>Department</th>
            {BED_CATEGORIES.map((b) => (
              <th key={b} className="text-right">
                {BED_LABEL[b]} ₹
              </th>
            ))}
            <th className="text-right">Max disc %</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.serviceId} className={r.dirty ? "bg-warn-bg/60" : r.active ? "" : "opacity-50"}>
              <td className="font-medium">{r.code}</td>
              <td>{r.name}</td>
              <td className="text-muted">{r.department}</td>
              {BED_CATEGORIES.map((b) => (
                <td key={b} className="text-right">
                  <input
                    className="input h-8 w-24 text-right"
                    inputMode="decimal"
                    value={r.rates[b]}
                    onChange={(e) => edit(i, { rates: { ...r.rates, [b]: e.target.value.replace(/[^\d.]/g, "") } })}
                    aria-label={`${r.name} ${BED_LABEL[b]}`}
                  />
                </td>
              ))}
              <td className="text-right">
                <input className="input h-8 w-16 text-right" inputMode="decimal" value={r.max} onChange={(e) => edit(i, { max: e.target.value.replace(/[^\d.]/g, "") })} aria-label={`${r.name} max discount`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

export default function Page() {
  return (
    <AppShell wide>
      <Rates />
    </AppShell>
  );
}
