"use client";
import { useState } from "react";
import { post, put } from "@/components/api";
import { AppShell } from "@/components/AppShell";
import { useApi } from "@/components/hooks";
import { Card, ErrorBox, Field, InfoBox, Loading } from "@/components/ui";
import { fmtINR, rupeesToPaise } from "@/lib/calc";
import { BED_CATEGORIES, BED_LABEL } from "@/lib/config";

const blank = { id: 0, code: "", name: "", department: "", category: "", type: "ALL", eyeRelated: false, rateEditable: false, active: true, maxDiscountPct: "0", rates: {} as Record<string, string> };

function Services() {
  const { data, reload } = useApi<any>("/api/admin/services");
  const { data: grid, reload: reloadGrid } = useApi<any>("/api/admin/rates");
  const [f, setF] = useState<typeof blank>(blank);
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  if (!data || !grid) return <Loading />;
  const editing = f.id > 0;
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));
  const depts = [...new Set<string>(data.services.map((s: any) => s.department))];
  const list = data.services.filter((s: any) => !q || `${s.code} ${s.name} ${s.department} ${s.category}`.toLowerCase().includes(q.toLowerCase()));

  function edit(s: any) {
    const g = grid.rows.find((r: any) => r.serviceId === s.id);
    setF({
      id: s.id,
      code: s.code,
      name: s.name,
      department: s.department,
      category: s.category,
      type: s.type,
      eyeRelated: s.eyeRelated,
      rateEditable: s.rateEditable,
      active: s.active,
      maxDiscountPct: String(s.maxDiscountPctBp / 100),
      rates: Object.fromEntries(Object.entries(g?.rates ?? {}).map(([k, v]) => [k, String((v as number) / 100)])),
    });
    setErr(null);
    setOk(null);
  }

  async function save() {
    setErr(null);
    setOk(null);
    const rates = Object.fromEntries(Object.entries(f.rates).filter(([, v]) => v !== "").map(([k, v]) => [k, rupeesToPaise(Number(v))]));
    const body = {
      code: f.code,
      name: f.name,
      department: f.department,
      category: f.category,
      type: f.type,
      eyeRelated: f.eyeRelated,
      rateEditable: f.rateEditable,
      active: f.active,
      maxDiscountPctBp: Math.round(Number(f.maxDiscountPct || 0) * 100),
      rates,
    };
    try {
      const r = editing ? await put(`/api/admin/services/${f.id}`, body) : await post("/api/admin/services", body);
      setOk(`${editing ? "Updated" : "Created"} ${r.service.code} · ${r.service.name}`);
      setF(blank);
      reload();
      reloadGrid();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="grid grid-cols-[1fr_420px] gap-4">
      <Card title={`Service master · ${data.services.length}`} right={<input className="input h-8 w-56" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Department</th>
              <th>Category</th>
              <th>Type</th>
              <th>Eye</th>
              <th className="text-right">General</th>
              <th>Active</th>
            </tr>
          </thead>
          <tbody>
            {list.map((s: any) => {
              const g = grid.rows.find((r: any) => r.serviceId === s.id);
              return (
                <tr key={s.id} className={`cursor-pointer hover:bg-primary-soft/50 ${f.id === s.id ? "bg-primary-soft" : ""}`} onClick={() => edit(s)}>
                  <td className="font-medium">{s.code}</td>
                  <td>{s.name}</td>
                  <td className="text-muted">{s.department}</td>
                  <td className="text-muted">{s.category}</td>
                  <td className="text-xs">{s.type}</td>
                  <td>{s.eyeRelated ? "Yes" : "—"}</td>
                  <td className="text-right">{g?.rates.GENERAL != null ? fmtINR(g.rates.GENERAL) : "—"}</td>
                  <td>{s.active ? "✓" : <span className="text-muted">off</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <div className="sticky top-16 self-start">
        <Card title={editing ? `Edit ${f.code}` : "New service"} right={editing && <button className="text-xs font-normal text-primary" onClick={() => setF(blank)}>+ New</button>}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Code (unique)">
              <input className="input" value={f.code} onChange={(e) => set("code", e.target.value)} />
            </Field>
            <Field label="Type">
              <select className="input" value={f.type} onChange={(e) => set("type", e.target.value)}>
                <option value="OPD">OPD</option>
                <option value="IPD">IPD</option>
                <option value="ALL">All</option>
              </select>
            </Field>
            <Field label="Name (unique)" className="col-span-2">
              <input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} />
            </Field>
            <Field label={editing ? "Department (locked after save)" : "Department"}>
              <input className="input" list="depts" value={f.department} disabled={editing} onChange={(e) => set("department", e.target.value)} />
              <datalist id="depts">{depts.map((d) => <option key={d} value={d} />)}</datalist>
            </Field>
            <Field label="Category">
              <input className="input" value={f.category} onChange={(e) => set("category", e.target.value)} />
            </Field>
            <div className="col-span-2 flex flex-wrap gap-4 text-sm">
              {(
                [
                  ["eyeRelated", "Eye-related"],
                  ["rateEditable", "Rate editable"],
                  ["active", "Active"],
                ] as const
              ).map(([k, l]) => (
                <label key={k} className="flex items-center gap-1.5">
                  <input type="checkbox" className="h-4 w-4" checked={f[k] as boolean} onChange={(e) => set(k, e.target.checked)} /> {l}
                </label>
              ))}
            </div>
            <div className="col-span-2">
              <span className="label">Rate per bed category (₹) · writes straight to the rate list</span>
              <div className="grid grid-cols-4 gap-2">
                {BED_CATEGORIES.map((b) => (
                  <label key={b} className="text-xs">
                    {BED_LABEL[b]}
                    <input className="input mt-0.5 text-right" inputMode="decimal" value={f.rates[b] ?? ""} onChange={(e) => set("rates", { ...f.rates, [b]: e.target.value.replace(/[^\d.]/g, "") })} />
                  </label>
                ))}
              </div>
            </div>
            <Field label="Max discount %">
              <input className="input" inputMode="decimal" value={f.maxDiscountPct} onChange={(e) => set("maxDiscountPct", e.target.value.replace(/[^\d.]/g, ""))} />
            </Field>
          </div>
          <div className="mt-4 space-y-2">
            <ErrorBox error={err} />
            {ok && <InfoBox tone="success">{ok}</InfoBox>}
            <button className="btn-primary" onClick={save}>
              {editing ? "Save changes" : "Create service"}
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <AppShell wide>
      <Services />
    </AppShell>
  );
}
