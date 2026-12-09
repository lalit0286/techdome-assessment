"use client";
import { use, useState } from "react";
import { post, put } from "@/components/api";
import { AppShell } from "@/components/AppShell";
import { useApi } from "@/components/hooks";
import { Card, ErrorBox, InfoBox, Loading } from "@/components/ui";

function ItemRow({ kind, item, onSaved }: { kind: string; item: any; onSaved: () => void }) {
  const [f, setF] = useState(item);
  const [err, setErr] = useState<string | null>(null);
  const dirty = JSON.stringify(f) !== JSON.stringify(item);
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  async function save(next = f) {
    setErr(null);
    try {
      await put(`/api/admin/masters/${kind}/${item.id}`, {
        name: next.name,
        eyeRelated: next.eyeRelated,
        active: next.active,
        isDefault: next.isDefault,
        salt: next.salt,
        defaultDose: next.defaultDose,
        defaultFrequency: next.defaultFrequency,
        defaultDuration: next.defaultDuration,
      });
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <tr className={f.active ? "" : "opacity-50"}>
      <td>
        <input className="input h-8" value={f.name} onChange={(e) => set("name", e.target.value)} aria-label="Name" />
        {err && <div className="text-xs text-allergy">{err}</div>}
      </td>
      {kind === "medicines" && (
        <td>
          <input className="input h-8" value={f.salt} onChange={(e) => set("salt", e.target.value)} aria-label="Salt" />
        </td>
      )}
      <td className="text-center">
        <input type="checkbox" className="h-4 w-4" checked={f.eyeRelated} onChange={(e) => set("eyeRelated", e.target.checked)} aria-label="Eye-related" />
      </td>
      <td className="text-center">
        <input type="checkbox" className="h-4 w-4" checked={f.isDefault} onChange={(e) => set("isDefault", e.target.checked)} aria-label="Default" />
      </td>
      <td className="whitespace-nowrap text-right">
        {dirty && (
          <button className="btn-primary mr-2 h-8" onClick={() => save()}>
            Save
          </button>
        )}
        <button
          className="btn-ghost h-8"
          onClick={() => {
            const next = { ...f, active: !f.active };
            setF(next);
            save(next);
          }}
        >
          {f.active ? "Deactivate" : "Activate"}
        </button>
      </td>
    </tr>
  );
}

function Masters({ kind }: { kind: string }) {
  const { data, reload } = useApi<any>(`/api/admin/masters/${kind}`);
  const [name, setName] = useState("");
  const [salt, setSalt] = useState("");
  const [eye, setEye] = useState(true);
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  if (!data) return <Loading />;
  const title = kind === "complaints" ? "Complaint master" : "Medicine master";
  const list = data.items.filter((i: any) => !q || `${i.name} ${i.salt ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-4">
      <Card title={`Add to ${title.toLowerCase()}`}>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setErr(null);
            setOk(null);
            try {
              const r = await post(`/api/admin/masters/${kind}`, { name, eyeRelated: eye, ...(kind === "medicines" ? { salt } : {}) });
              setOk(`Added "${r.item.name}". Type-aheads show it at once (cache invalidated).`);
              setName("");
              setSalt("");
              reload();
            } catch (e) {
              setErr((e as Error).message);
            }
          }}
        >
          <label className="flex-1">
            <span className="label">Name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          {kind === "medicines" && (
            <label className="flex-1">
              <span className="label">Salt (e.g. Tobramycin + Dexamethasone)</span>
              <input className="input" value={salt} onChange={(e) => setSalt(e.target.value)} />
            </label>
          )}
          <label className="flex h-9 items-center gap-1.5 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={eye} onChange={(e) => setEye(e.target.checked)} /> Eye-related
          </label>
          <button className="btn-primary" disabled={!name.trim()}>
            Add
          </button>
        </form>
        <div className="mt-2 space-y-2">
          <ErrorBox error={err} />
          {ok && <InfoBox tone="success">{ok}</InfoBox>}
        </div>
      </Card>
      <Card title={`${title} · ${data.items.length}`} right={<input className="input h-8 w-56" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Name</th>
              {kind === "medicines" && <th>Salt</th>}
              <th className="text-center">Eye-related</th>
              <th className="text-center">Default</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {list.map((i: any) => (
              <ItemRow key={`${i.id}-${i.updatedAt}`} kind={kind} item={i} onSaved={reload} />
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

export default function Page({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = use(params);
  return (
    <AppShell wide>
      <Masters kind={kind} />
    </AppShell>
  );
}
