"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError, get, post } from "@/components/api";
import { AppShell } from "@/components/AppShell";
import { useApi } from "@/components/hooks";
import { Card, ErrorBox, Field, InfoBox, StageBadge, fmtDate } from "@/components/ui";
import { ageFromDob, dobFromAge } from "@/lib/calc";

function Registration({ today, onRegistered }: { today: string; onRegistered: (p: any) => void }) {
  const empty = { firstName: "", lastName: "", gender: "", dob: "", age: "", mobile: "" };
  const [f, setF] = useState(empty);
  const [err, setErr] = useState<string | null>(null);
  const [dups, setDups] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof empty, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function submit(confirmDuplicate = false) {
    setErr(null);
    if (!f.firstName.trim() || !f.lastName.trim()) return setErr("First and last name are required");
    if (!f.gender) return setErr("Choose a gender");
    if (!/^\d{10}$/.test(f.mobile)) return setErr("Mobile must be 10 digits");
    if (!f.dob && f.age === "") return setErr("Enter date of birth or age");
    setBusy(true);
    try {
      const r = await post("/api/patients", {
        firstName: f.firstName,
        lastName: f.lastName,
        gender: f.gender,
        dob: f.dob || null,
        age: f.dob ? null : Number(f.age),
        mobile: f.mobile,
        confirmDuplicate,
      });
      setDups(null);
      setF(empty);
      onRegistered(r.patient);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.data.duplicates) setDups(e.data.duplicates);
      else setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Register patient">
      <form
        className="grid grid-cols-2 gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit(false);
        }}
      >
        <Field label="First name *">
          <input className="input" value={f.firstName} onChange={(e) => set("firstName", e.target.value)} autoFocus />
        </Field>
        <Field label="Last name *">
          <input className="input" value={f.lastName} onChange={(e) => set("lastName", e.target.value)} />
        </Field>
        <Field label="Gender *">
          <div className="flex gap-1">
            {[
              ["M", "Male"],
              ["F", "Female"],
              ["O", "Other"],
            ].map(([v, l]) => (
              <button type="button" key={v} onClick={() => set("gender", v)} className={`btn h-9 flex-1 border ${f.gender === v ? "border-primary bg-primary-soft text-primary-dark" : "border-line bg-white"}`}>
                {l}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Mobile *">
          <input className="input" inputMode="numeric" maxLength={10} value={f.mobile} onChange={(e) => set("mobile", e.target.value.replace(/\D/g, ""))} />
        </Field>
        <Field label="Date of birth">
          <input
            className="input"
            type="date"
            max={today}
            value={f.dob}
            onChange={(e) => {
              const d = e.target.value;
              setF((x) => ({ ...x, dob: d, age: d ? String(ageFromDob(d, today)) : x.age }));
            }}
          />
        </Field>
        <Field label="Age (years)">
          <input
            className="input"
            inputMode="numeric"
            value={f.age}
            onChange={(e) => {
              const a = e.target.value.replace(/\D/g, "");
              // typing an age works out an approximate DOB; it clears an exact DOB
              setF((x) => ({ ...x, age: a, dob: "" }));
            }}
            placeholder={f.dob ? "" : "or type age"}
          />
          {!f.dob && f.age && <span className="mt-1 block text-xs text-muted">≈ DOB {fmtDate(dobFromAge(Number(f.age), today))}</span>}
        </Field>
        <div className="col-span-2 space-y-2">
          <ErrorBox error={err} />
          {dups && (
            <div className="rounded-md border border-warn/40 bg-warn-bg p-3 text-sm">
              <div className="font-medium text-warn">Likely duplicate: same mobile and first name</div>
              <ul className="my-2 list-disc pl-5">
                {dups.map((d) => (
                  <li key={d.id}>
                    {d.firstName} {d.lastName} · {d.uhid} · DOB {fmtDate(d.dob)}
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <button type="button" className="btn-ghost" onClick={() => setDups(null)}>
                  Cancel
                </button>
                <button type="button" className="btn-primary" onClick={() => submit(true)}>
                  Register anyway
                </button>
              </div>
            </div>
          )}
          <button className="btn-primary" disabled={busy}>
            Register
          </button>
        </div>
      </form>
    </Card>
  );
}

function VisitCreator({
  selected,
  setSelected,
  refreshKey,
  onVisitCreated,
}: {
  selected: any;
  setSelected: (p: any) => void;
  refreshKey: number;
  onVisitCreated: () => void;
}) {
  const { data: lk } = useApi<any>("/api/lookups");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [doctorId, setDoctorId] = useState<number | "">("");
  const [msg, setMsg] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const c = new AbortController();
    const t = setTimeout(() => {
      get(`/api/patients?q=${encodeURIComponent(q)}`, c.signal)
        .then((r) => setResults(r.patients))
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [q, refreshKey]);
  // A new registration: clear the search so the newest patients (including this one) list at the top.
  useEffect(() => {
    if (refreshKey) setQ("");
  }, [refreshKey]);
  // Don't carry the previous patient's visit message or error over to a newly selected patient.
  useEffect(() => {
    setMsg(null);
    setErr(null);
  }, [selected?.id]);
  useEffect(() => {
    if (lk && doctorId === "") setDoctorId(lk.doctors[0]?.id ?? "");
  }, [lk, doctorId]);

  return (
    <Card title="OPD visit">
      <div className="space-y-3">
        <Field label="Find patient (UHID, name or mobile)">
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" />
        </Field>
        <ul className="max-h-56 divide-y divide-line overflow-auto rounded-md border border-line">
          {results.map((p) => (
            <li key={p.id}>
              <button
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-primary-soft ${selected?.id === p.id ? "bg-primary-soft" : ""}`}
                onClick={() => {
                  setSelected(p);
                  setMsg(null);
                }}
              >
                <span>
                  <span className="font-medium">
                    {p.firstName} {p.lastName}
                  </span>{" "}
                  <span className="text-muted">· {p.age} y · {p.gender}</span>
                </span>
                <span className="text-xs text-muted">
                  {p.uhid} · {p.mobile}
                </span>
              </button>
            </li>
          ))}
          {!results.length && <li className="px-3 py-2 text-sm text-muted">No patients found</li>}
        </ul>
        {selected && (
          <div className="space-y-3 rounded-md border border-primary/30 bg-primary-soft/40 p-3">
            <div className="text-sm">
              <span className="font-medium">
                {selected.firstName} {selected.lastName}
              </span>{" "}
              · {selected.uhid}
            </div>
            <Field label="Doctor">
              <select className="input" value={doctorId} onChange={(e) => setDoctorId(Number(e.target.value))}>
                {lk?.doctors.map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            <ErrorBox error={err} />
            <button
              className="btn-primary"
              onClick={async () => {
                setErr(null);
                try {
                  const r = await post("/api/visits", { patientId: selected.id, doctorId });
                  setMsg(r);
                  onVisitCreated();
                } catch (e) {
                  setErr((e as Error).message);
                }
              }}
            >
              Create visit
            </button>
            {msg && (
              <InfoBox tone="success">
                {msg.created ? "Visit created" : "Today's visit already exists — same visit returned"} ·{" "}
                <Link className="font-medium underline" href={`/visits/${msg.visit.id}/overview`}>
                  Open overview
                </Link>
              </InfoBox>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

function TodayList({ data }: { data: any }) {
  return (
    <Card title="Today's visits" right={<Link href="/queue" className="text-xs font-normal text-primary">Queue board →</Link>}>
      <table className="tbl">
        <thead>
          <tr>
            <th>Patient</th>
            <th>UHID</th>
            <th>Doctor</th>
            <th>Stage</th>
          </tr>
        </thead>
        <tbody>
          {data?.visits.map((v: any) => (
            <tr key={v.visitId}>
              <td>
                <Link className="text-primary hover:underline" href={`/visits/${v.visitId}/overview`}>
                  {v.name}
                </Link>
              </td>
              <td className="text-muted">{v.uhid}</td>
              <td className="text-muted">{v.doctor}</td>
              <td>
                <StageBadge stage={v.stage} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function FrontOffice() {
  const { data: lk } = useApi<any>("/api/lookups");
  const [selected, setSelected] = useState<any>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [patientsVersion, setPatientsVersion] = useState(0);
  const { data: queue, reload: reloadQueue } = useApi<any>("/api/queue", { poll: 5000 });
  if (!lk) return null;
  return (
    <div className="space-y-4">
      {flash && <InfoBox tone="success">{flash}</InfoBox>}
      <div className="grid grid-cols-2 gap-4">
        <Registration
          today={lk.today}
          onRegistered={(p) => {
            setFlash(`Registered ${p.firstName} ${p.lastName} · UHID ${p.uhid} · age ${p.age}`);
            setSelected(p);
            setPatientsVersion((v) => v + 1);
          }}
        />
        <VisitCreator selected={selected} setSelected={setSelected} refreshKey={patientsVersion} onVisitCreated={reloadQueue} />
      </div>
      <TodayList data={queue} />
    </div>
  );
}

export default function Page() {
  return (
    <AppShell>
      <FrontOffice />
    </AppShell>
  );
}
