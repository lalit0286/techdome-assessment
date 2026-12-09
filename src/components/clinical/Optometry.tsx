"use client";
import { useRef, useState } from "react";
import { correctedIop, fmtRx, nearRx, outOfRange, startDateFromDuration } from "@/lib/calc";
import { COMPLAINT_SITES, DISTANCE_VALUES, FAMILY_RELATIONS, IOP_METHODS, NEAR_VALUES, SAVE_DEBOUNCE_MS, VISION_KIND_LABEL, VISION_KINDS } from "@/lib/config";
import { del, post, put } from "../api";
import { useUser } from "../AppShell";
import { useSaver } from "../save-status";
import { TypeAhead } from "../TypeAhead";
import { Card, ErrorBox, EyeSelect, EyeTag, fmtDate } from "../ui";
import type { VisitData } from "../VisitFrame";

type Reload = () => Promise<void> | void;
const canAdd = (role: string | undefined, kind: string) =>
  ({ complaints: ["OPTOMETRIST", "DOCTOR", "ADMIN"], history: ["OPTOMETRIST", "DOCTOR", "ADMIN"] } as Record<string, string[]>)[kind]?.includes(role ?? "");

// ---------------------------------------------------------------- complaints
export function ComplaintsCard({ data, reload, readOnly }: { data: VisitData; reload: Reload; readOnly: boolean }) {
  const user = useUser();
  const { run } = useSaver();
  const [picked, setPicked] = useState<any>(null);
  const [dv, setDv] = useState("");
  const [du, setDu] = useState("D");
  const [site, setSite] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const durRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLInputElement>(null);
  const today = data.visit.visitDate;

  async function add() {
    setErr(null);
    if (!picked) return;
    if (dv === "" || Number(dv) < 0) return setErr("Enter a duration");
    if (picked.eyeRelated && !site) return setErr(`${picked.name} is eye-related: pick a site`);
    const ok = await run(async () => {
      try {
        await post(`/api/visits/${data.visit.id}/complaints`, { complaintId: picked.id, durationValue: Number(dv), durationUnit: du, site: picked.eyeRelated ? site : null });
        return true;
      } catch (e) {
        setErr((e as Error).message);
        throw e;
      }
    });
    if (ok) {
      setPicked(null);
      setDv("");
      setSite(null);
      await reload();
      taRef.current?.focus();
    }
  }

  return (
    <Card id="complaints" title="Complaints">
      {!readOnly && (
        <div className="mb-3 space-y-2">
          <div className="flex flex-wrap items-end gap-2" onKeyDown={(e) => e.key === "Enter" && picked && (e.preventDefault(), add())}>
            <div className="min-w-64 flex-1">
              <span className="label">Complaint</span>
              {picked ? (
                <div className="flex h-9 items-center justify-between rounded-md border border-primary bg-primary-soft px-2.5 text-sm">
                  {picked.name}
                  <button type="button" className="text-muted" onClick={() => setPicked(null)} aria-label="Clear">
                    ×
                  </button>
                </div>
              ) : (
                <TypeAhead
                  inputRef={taRef}
                  endpoint="/api/masters/complaints"
                  placeholder="Type a complaint…"
                  render={(i: any) => (
                    <span className="flex justify-between">
                      {i.name}
                      {!i.eyeRelated && <span className="text-xs text-muted">no eye</span>}
                    </span>
                  )}
                  onPick={(i) => {
                    setPicked(i);
                    setTimeout(() => durRef.current?.focus(), 0);
                  }}
                  onAddNew={
                    canAdd(user?.role, "complaints")
                      ? async (name) => (await post(`/api/masters/complaints`, { name, eyeRelated: true })).item
                      : undefined
                  }
                />
              )}
            </div>
            <div>
              <span className="label">Duration</span>
              <div className="flex gap-1">
                <input ref={durRef} className="input w-16" inputMode="numeric" value={dv} onChange={(e) => setDv(e.target.value.replace(/\D/g, ""))} aria-label="Duration" />
                <select className="input w-16" value={du} onChange={(e) => setDu(e.target.value)} aria-label="Unit">
                  {["D", "W", "M", "Y"].map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              </div>
            </div>
            {(!picked || picked.eyeRelated) && (
              <div>
                <span className="label">Site</span>
                <EyeSelect value={site} onChange={setSite} options={[...COMPLAINT_SITES]} disabled={!picked} />
              </div>
            )}
            <button className="btn-primary" disabled={!picked} onClick={add} type="button">
              Add
            </button>
          </div>
          {picked && dv !== "" && (
            <div className="text-xs text-muted">Since {fmtDate(startDateFromDuration(today, Number(dv), du as any))}</div>
          )}
          <ErrorBox error={err} />
        </div>
      )}
      <ul className="divide-y divide-line">
        {data.complaints.map((c: any) => (
          <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
            <span className="flex-1 font-medium">{c.name}</span>
            <span className="text-muted">
              {c.durationValue} {c.durationUnit} · since {fmtDate(c.startDate)}
            </span>
            <EyeTag eye={c.site} />
            {!readOnly && (
              <button
                className="text-xs text-allergy hover:underline"
                onClick={async () => {
                  await run(() => del(`/api/visits/${data.visit.id}/complaints/${c.id}`));
                  reload();
                }}
              >
                Remove
              </button>
            )}
          </li>
        ))}
        {!data.complaints.length && <li className="py-2 text-sm text-muted">No complaints yet</li>}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------- history & allergy
export function HistoryCard({ data, reload, readOnly }: { data: VisitData; reload: Reload; readOnly: boolean }) {
  const user = useUser();
  const { run } = useSaver();
  const [relation, setRelation] = useState(FAMILY_RELATIONS[0]);
  const [err, setErr] = useState<string | null>(null);
  const pid = data.patient.id;
  const hist = data.patient.history;
  const allergies = data.patient.allergies;

  async function addHist(type: string, name: string) {
    setErr(null);
    await run(async () => {
      try {
        await post(`/api/patients/${pid}/history`, { type, name, relation: type === "FAMILY" ? relation : null });
      } catch (e) {
        setErr((e as Error).message);
        throw e;
      }
    });
    reload();
  }
  async function addAllergy(body: any) {
    setErr(null);
    await run(async () => {
      try {
        await post(`/api/patients/${pid}/allergies`, body);
      } catch (e) {
        setErr((e as Error).message);
        throw e;
      }
    });
    reload();
  }

  const groups: [string, string][] = [
    ["OCULAR", "Ocular history"],
    ["SYSTEMIC", "Systemic history"],
    ["FAMILY", "Family history"],
  ];
  return (
    <Card id="history" title="History & allergy" right={<span className="text-xs font-normal text-muted">Belongs to the patient · shows on every visit</span>}>
      <div className="grid grid-cols-2 gap-4">
        {groups.map(([type, label]) => (
          <div key={type}>
            <span className="label">{label}</span>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {hist
                .filter((h: any) => h.type === type)
                .map((h: any) => (
                  <span key={h.id} className="chip bg-primary-soft text-primary-dark">
                    {h.name}
                    {h.relation && ` (${h.relation})`}
                    {!readOnly && (
                      <button
                        aria-label={`Remove ${h.name}`}
                        onClick={async () => {
                          await run(() => del(`/api/patients/${pid}/history/${h.id}`));
                          reload();
                        }}
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
            </div>
            {!readOnly && (
              <div className="flex gap-1">
                {type === "FAMILY" && (
                  <select className="input w-32" value={relation} onChange={(e) => setRelation(e.target.value)} aria-label="Relation">
                    {FAMILY_RELATIONS.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                )}
                <TypeAhead
                  className="flex-1"
                  endpoint={`/api/masters/history?type=${type}`}
                  placeholder={`Add ${label.toLowerCase()}…`}
                  onPick={(i: any) => addHist(type, i.name)}
                  onAddNew={canAdd(user?.role, "history") ? async (name) => (await post(`/api/masters/history`, { name, type })).item : undefined}
                />
              </div>
            )}
          </div>
        ))}
        <div>
          <span className="label">Drug allergy (by salt)</span>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {allergies.map((a: any) => (
              <span key={a.id} className={`chip ${a.nkda ? "bg-green-50 text-success" : "bg-allergy-bg font-semibold text-allergy"}`}>
                {a.nkda ? "NKDA" : `⚠ ${a.salt}`}
                {!readOnly && (
                  <button
                    aria-label="Remove allergy"
                    onClick={async () => {
                      await run(() => del(`/api/patients/${pid}/allergies/${a.id}`));
                      reload();
                    }}
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
          {!readOnly && (
            <div className="flex gap-1">
              <TypeAhead
                className="flex-1"
                endpoint="/api/masters/salts"
                placeholder="Type a salt, e.g. Moxifloxacin"
                label={(s: any) => String(s)}
                itemKey={(s: any) => String(s)}
                onPick={(s: any) => addAllergy({ salt: String(s) })}
                onAddNew={async (salt) => {
                  await addAllergy({ salt });
                }}
              />
              <button className="btn-ghost" disabled={allergies.some((a: any) => !a.nkda)} onClick={() => addAllergy({ nkda: true })} title="No known drug allergy">
                NKDA
              </button>
            </div>
          )}
        </div>
      </div>
      <ErrorBox error={err} />
    </Card>
  );
}

// ---------------------------------------------------------------- vision
export function VisionCard({ data, readOnly }: { data: VisitData; readOnly: boolean }) {
  const { run } = useSaver();
  const init: Record<string, string> = {};
  for (const r of data.vision) {
    init[`${r.kind}.${r.eye}.distance`] = r.distance ?? "";
    init[`${r.kind}.${r.eye}.near`] = r.near ?? "";
  }
  const [vals, setVals] = useState(init);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  function change(kind: string, eye: string, field: "distance" | "near", v: string) {
    const k = `${kind}.${eye}.${field}`;
    setVals((x) => ({ ...x, [k]: v }));
    clearTimeout(timers.current[k]);
    timers.current[k] = setTimeout(() => {
      run(() => put(`/api/visits/${data.visit.id}/vision`, { kind, eye, [field]: v }));
    }, SAVE_DEBOUNCE_MS);
  }
  const cell = (kind: string, eye: string, field: "distance" | "near") => (
    <input
      className="input h-8 w-20 text-center"
      list={field === "distance" ? "dist-values" : "near-values"}
      value={vals[`${kind}.${eye}.${field}`] ?? ""}
      onChange={(e) => change(kind, eye, field, e.target.value.toUpperCase())}
      disabled={readOnly}
      aria-label={`${VISION_KIND_LABEL[kind]} ${eye} ${field}`}
    />
  );
  return (
    <Card id="vision" title="Vision">
      <datalist id="dist-values">{DISTANCE_VALUES.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="near-values">{NEAR_VALUES.map((v) => <option key={v} value={v} />)}</datalist>
      <table className="tbl w-auto">
        <thead>
          <tr>
            <th></th>
            <th className="text-re">RE distance</th>
            <th className="text-re">RE near</th>
            <th className="text-le">LE distance</th>
            <th className="text-le">LE near</th>
          </tr>
        </thead>
        <tbody>
          {VISION_KINDS.map((k) => (
            <tr key={k}>
              <td className="font-medium">{VISION_KIND_LABEL[k]}</td>
              <td>{cell(k, "RE", "distance")}</td>
              <td>{cell(k, "RE", "near")}</td>
              <td>{cell(k, "LE", "distance")}</td>
              <td>{cell(k, "LE", "near")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

// ---------------------------------------------------------------- glass Rx
const RX_FIELDS = ["Sph", "Cyl", "Axis", "Add"] as const;
type RxState = Record<string, string>;

export function GlassRxCard({ data, readOnly }: { data: VisitData; readOnly: boolean }) {
  const { run } = useSaver();
  const g = data.glassRx;
  const init: RxState = {};
  for (const e of ["re", "le"] as const) {
    for (const f of RX_FIELDS) {
      const v = g?.[e]?.[f.toLowerCase()];
      init[`${e}${f}`] = v == null ? "" : f === "Axis" ? String(v) : Number(v).toFixed(2);
    }
    const ov = g && g[e].near && !g[e].near.auto ? g[e].near.sph : null;
    init[`${e}NearSphOverride`] = ov == null ? "" : Number(ov).toFixed(2);
  }
  const [vals, setVals] = useState<RxState>(init);
  const [err, setErr] = useState<string | null>(null);
  const version = useRef<number | undefined>(g?.version);
  const pending = useRef<Record<string, number | null>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function flush() {
    const body = { ...pending.current, version: version.current };
    pending.current = {};
    run(async () => {
      try {
        const r = await put(`/api/visits/${data.visit.id}/glass-rx`, body);
        version.current = r.glassRx.version;
        setErr(null);
      } catch (e) {
        setErr((e as Error).message);
        throw e;
      }
    });
  }
  function change(k: string, raw: string) {
    setVals((x) => ({ ...x, [k]: raw }));
    const n = raw.trim() === "" ? null : Number(raw);
    if (n != null && Number.isNaN(n)) return;
    if (n != null && !k.endsWith("Axis") && Math.round(n * 100) % 25 !== 0) {
      setErr("Lens powers go in 0.25 D steps");
      return;
    }
    pending.current[k] = n;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DEBOUNCE_MS);
  }
  const num = (k: string) => (vals[k] === "" || vals[k] == null ? null : Number(vals[k]));
  const range: Record<string, "sph" | "cyl" | "axis" | "add"> = { Sph: "sph", Cyl: "cyl", Axis: "axis", Add: "add" };

  function onKey(e: React.KeyboardEvent<HTMLInputElement>, k: string) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const step = k.endsWith("Axis") ? 1 : 0.25;
    const cur = num(k) ?? 0;
    const next = e.key === "ArrowUp" ? cur + step : cur - step;
    change(k, k.endsWith("Axis") ? String(Math.round(next)) : next.toFixed(2));
  }

  return (
    <Card id="glass-rx" title="Refraction · Glass Rx" right={<span className="text-xs font-normal text-muted">0.25 D steps · ↑/↓ to step · out-of-range is flagged, not blocked</span>}>
      <table className="tbl w-auto">
        <thead>
          <tr>
            <th>Eye</th>
            {RX_FIELDS.map((f) => (
              <th key={f}>{f}</th>
            ))}
            <th>Near (Sph)</th>
            <th>Near Rx</th>
          </tr>
        </thead>
        <tbody>
          {(["re", "le"] as const).map((e) => {
            const auto = nearRx({ sph: num(`${e}Sph`), cyl: num(`${e}Cyl`), axis: num(`${e}Axis`), add: num(`${e}Add`) });
            const ov = num(`${e}NearSphOverride`);
            const nearSph = ov ?? auto?.sph ?? null;
            return (
              <tr key={e}>
                <td className={`font-semibold ${e === "re" ? "text-re" : "text-le"}`}>{e.toUpperCase()}</td>
                {RX_FIELDS.map((f) => {
                  const k = `${e}${f}`;
                  const flag = outOfRange(range[f], num(k));
                  return (
                    <td key={f}>
                      <input
                        className={`input h-8 w-20 text-right ${flag ? "input-flag" : ""}`}
                        inputMode="decimal"
                        value={vals[k]}
                        onChange={(ev) => change(k, ev.target.value)}
                        onKeyDown={(ev) => onKey(ev, k)}
                        onBlur={() => {
                          const n = num(k);
                          if (n != null && !Number.isNaN(n) && !f.includes("Axis")) setVals((x) => ({ ...x, [k]: n.toFixed(2) }));
                        }}
                        disabled={readOnly}
                        aria-label={`${e.toUpperCase()} ${f}`}
                        title={flag ? "Out of the usual range — saved, please double-check" : undefined}
                      />
                    </td>
                  );
                })}
                <td>
                  <div className="flex items-center gap-1">
                    <input
                      className={`input h-8 w-20 text-right ${ov == null ? "auto border-accent" : ""}`}
                      inputMode="decimal"
                      value={ov == null ? (auto ? auto.sph.toFixed(2) : "") : vals[`${e}NearSphOverride`]}
                      onChange={(ev) => change(`${e}NearSphOverride`, ev.target.value)}
                      onKeyDown={(ev) => onKey(ev, `${e}NearSphOverride`)}
                      disabled={readOnly}
                      aria-label={`${e.toUpperCase()} near sph`}
                    />
                    {ov == null ? (
                      <span className="chip auto">AUTO</span>
                    ) : (
                      !readOnly && (
                        <button className="text-xs text-primary hover:underline" onClick={() => change(`${e}NearSphOverride`, "")}>
                          reset
                        </button>
                      )
                    )}
                  </div>
                </td>
                <td className="whitespace-nowrap font-medium" data-testid={`${e}-near`}>
                  {nearSph != null ? fmtRx(nearSph, num(`${e}Cyl`), num(`${e}Axis`)) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ErrorBox error={err} />
    </Card>
  );
}

// ---------------------------------------------------------------- IOP
function nowHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function IopRow({ row, visitId, readOnly, onChanged }: { row: any; visitId: number; readOnly: boolean; onChanged: Reload }) {
  const { run } = useSaver();
  const [v, setV] = useState({
    takenAt: row.takenAt,
    method: row.method,
    reIop: row.reIop ?? "",
    reCct: row.reCct ?? "",
    leIop: row.leIop ?? "",
    leCct: row.leCct ?? "",
  });
  const version = useRef(row.version);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const n = (x: any) => (x === "" || x == null ? null : Number(x));
  function change(k: string, val: string) {
    const next = { ...v, [k]: val };
    setV(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      run(async () => {
        const r = await put(`/api/visits/${visitId}/iop/${row.id}`, {
          takenAt: next.takenAt,
          method: next.method,
          reIop: n(next.reIop),
          leIop: n(next.leIop),
          reCct: n(next.reCct),
          leCct: n(next.leCct),
          version: version.current,
        });
        version.current = r.iop.version;
      });
    }, SAVE_DEBOUNCE_MS);
  }
  const corr = (iop: any, cct: any) => (n(iop) != null && n(cct) != null ? correctedIop(n(iop)!, n(cct)!).toFixed(1) : "—");
  const inp = (k: keyof typeof v, w = "w-16", flag?: "iop" | "cct") => (
    <input
      className={`input h-8 ${w} text-right ${flag && outOfRange(flag, n(v[k])) ? "input-flag" : ""}`}
      inputMode="decimal"
      value={v[k]}
      onChange={(e) => change(k, e.target.value)}
      disabled={readOnly}
      aria-label={k}
    />
  );
  return (
    <tr>
      <td>
        <input className="input h-8 w-20" value={v.takenAt} onChange={(e) => change("takenAt", e.target.value)} disabled={readOnly} aria-label="time" />
      </td>
      <td>
        <select className="input h-8 w-24" value={v.method} onChange={(e) => change("method", e.target.value)} disabled={readOnly} aria-label="method">
          {IOP_METHODS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </td>
      <td>{inp("reIop", "w-16", "iop")}</td>
      <td>{inp("reCct", "w-20", "cct")}</td>
      <td>
        <span className="chip auto" data-testid="re-corrected">{corr(v.reIop, v.reCct)}</span>
      </td>
      <td>{inp("leIop", "w-16", "iop")}</td>
      <td>{inp("leCct", "w-20", "cct")}</td>
      <td>
        <span className="chip auto" data-testid="le-corrected">{corr(v.leIop, v.leCct)}</span>
      </td>
      <td>
        {!readOnly && (
          <button
            className="text-xs text-allergy hover:underline"
            onClick={async () => {
              await run(() => del(`/api/visits/${visitId}/iop/${row.id}`));
              onChanged();
            }}
          >
            Remove
          </button>
        )}
      </td>
    </tr>
  );
}

export function IopCard({ data, reload, readOnly }: { data: VisitData; reload: Reload; readOnly: boolean }) {
  const { run } = useSaver();
  return (
    <Card
      id="iop"
      title="IOP"
      right={
        !readOnly && (
          <button
            className="btn-ghost h-8"
            onClick={async () => {
              await run(() => post(`/api/visits/${data.visit.id}/iop`, { takenAt: nowHHMM(), method: "NCT" }));
              reload();
            }}
          >
            + Add reading
          </button>
        )
      }
    >
      <table className="tbl w-auto">
        <thead>
          <tr>
            <th>Time</th>
            <th>Method</th>
            <th className="text-re">RE IOP</th>
            <th className="text-re">RE CCT µm</th>
            <th className="text-re">RE corrected</th>
            <th className="text-le">LE IOP</th>
            <th className="text-le">LE CCT µm</th>
            <th className="text-le">LE corrected</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {data.iop.map((r: any) => (
            <IopRow key={r.id} row={r} visitId={data.visit.id} readOnly={readOnly} onChanged={reload} />
          ))}
          {!data.iop.length && (
            <tr>
              <td colSpan={9} className="text-sm text-muted">
                No readings. Corrected IOP = IOP + (545 − CCT) × 0.05
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Card>
  );
}
