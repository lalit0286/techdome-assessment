"use client";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { useApi } from "@/components/hooks";
import { Card, EyeTag, Loading, fmtDate } from "@/components/ui";
import { fmtINR } from "@/lib/calc";

function Dashboard() {
  const { data } = useApi<any>("/api/counselor/dashboard", { poll: 10000 });
  if (!data) return <Loading />;
  const tiles: [string, number][] = [
    ["Counselled today", data.tiles.counselledToday],
    ["Booked today", data.tiles.bookedToday],
    ["Pending", data.tiles.pending],
    ["Follow-ups due", data.tiles.followUpsDue],
  ];
  const byTheatre = data.ot.reduce((m: Record<string, any[]>, o: any) => ((m[o.theatre] ??= []).push(o), m), {});
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Counselling · {fmtDate(data.today)}</h1>
      <div className="grid grid-cols-4 gap-3">
        {tiles.map(([l, n]) => (
          <div key={l} className="card p-4">
            <div className="text-xs text-muted">{l}</div>
            <div className="text-2xl font-semibold">{n}</div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_380px] gap-4">
        <Card title="Today's counsellings">
          <table className="tbl">
            <thead>
              <tr>
                <th>Patient</th>
                <th>Advised</th>
                <th>Priority</th>
                <th>Status</th>
                <th className="text-right">Net</th>
              </tr>
            </thead>
            <tbody>
              {data.todays.map((r: any) => (
                <tr key={r.visitId}>
                  <td>
                    <Link className="font-medium text-primary hover:underline" href={`/visits/${r.visitId}/counsel`}>
                      {r.name}
                    </Link>
                    <div className="text-xs text-muted">{r.uhid}</div>
                  </td>
                  <td>
                    {r.packageName} <EyeTag eye={r.eye} />
                  </td>
                  <td>{r.priority === "URGENT" ? <span className="font-semibold text-allergy">Urgent</span> : "Routine"}</td>
                  <td>{r.status ?? <span className="chip bg-sky-100 text-sky-800">To counsel</span>}</td>
                  <td className="text-right">{r.netPaise != null ? fmtINR(r.netPaise) : "—"}</td>
                </tr>
              ))}
              {!data.todays.length && (
                <tr>
                  <td colSpan={5} className="text-muted">
                    No surgery advised today yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
        <div className="space-y-4">
          <Card title="Follow-ups due">
            <ul className="space-y-1 text-sm">
              {data.followUps.map((f: any) => (
                <li key={f.bookingId}>
                  <Link className="text-primary hover:underline" href={`/visits/${f.visitId}/counsel`}>
                    {f.name}
                  </Link>{" "}
                  · {f.packageName} · due {fmtDate(f.followUpDate)}
                </li>
              ))}
              {!data.followUps.length && <li className="text-muted">None due</li>}
            </ul>
          </Card>
          <Card title="Upcoming OT list">
            {Object.keys(byTheatre).length === 0 && <div className="text-sm text-muted">No confirmed surgeries</div>}
            {Object.entries(byTheatre).map(([t, list]) => (
              <div key={t} className="mb-3">
                <div className="label">{t}</div>
                <ul className="space-y-1 text-sm">
                  {(list as any[]).map((o) => (
                    <li key={o.bookingId} className="flex justify-between gap-2">
                      <span>
                        {fmtDate(o.surgeryDate)} {o.slot} · {o.name} <EyeTag eye={o.eye} />
                      </span>
                      <span className="text-xs text-muted">{o.surgeon}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <AppShell wide>
      <Dashboard />
    </AppShell>
  );
}
