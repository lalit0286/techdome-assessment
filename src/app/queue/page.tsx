"use client";
import Link from "next/link";
import { AppShell, useUser } from "@/components/AppShell";
import { useApi, useNow, waitText } from "@/components/hooks";
import { Loading } from "@/components/ui";
import { QUEUE_POLL_MS, type Role } from "@/lib/config";

const COLS = [
  ["OPTOM", "Optometrist"],
  ["DOCTOR", "Doctor"],
  ["COUNSELOR", "Counselor"],
  ["BILLING", "Billing"],
  ["DONE", "Done"],
] as const;

/** Where a click on a queue card goes, for each role. */
function hrefFor(role: Role | undefined, v: any) {
  switch (role) {
    case "OPTOMETRIST":
      return `/visits/${v.visitId}/optometry`;
    case "DOCTOR":
      return `/visits/${v.visitId}/doctor`;
    case "COUNSELOR":
      return v.stage === "COUNSELOR" ? `/visits/${v.visitId}/counsel` : `/visits/${v.visitId}/overview`;
    case "BILLING":
      return `/billing?patient=${v.patientId}`;
    default:
      return `/visits/${v.visitId}/overview`;
  }
}

function Board() {
  const user = useUser();
  const { data, error } = useApi<any>("/api/queue", { poll: QUEUE_POLL_MS });
  const now = useNow(15000);
  if (!data) return error ? <div className="text-allergy">{error}</div> : <Loading />;
  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between">
        <h1 className="text-lg font-semibold">Queue board · today</h1>
        <span className="text-xs text-muted">Live · refreshes every {QUEUE_POLL_MS / 1000}s · {data.visits.length} visits</span>
      </div>
      <div className="grid grid-cols-5 gap-3">
        {COLS.map(([stage, label]) => {
          const list = data.visits.filter((v: any) => v.stage === stage);
          return (
            <section key={stage} className="card min-h-[60vh]" aria-label={label}>
              <div className="card-h">
                {label} <span className="chip bg-primary-soft text-primary-dark">{list.length}</span>
              </div>
              <ul className="space-y-2 p-2">
                {list.map((v: any) => (
                  <li key={v.visitId}>
                    <Link href={hrefFor(user?.role, v)} className="block rounded-md border border-line p-2.5 hover:border-primary hover:bg-primary-soft/40">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">{v.name}</span>
                        {v.hasAllergy && <span className="chip bg-allergy-bg text-allergy" title="Drug allergy">⚠</span>}
                      </div>
                      <div className="mt-0.5 flex justify-between text-xs text-muted">
                        <span>{v.uhid} · {v.doctor}</span>
                        {stage !== "DONE" && <span className={now - new Date(v.stageEnteredAt).getTime() > 30 * 60000 ? "font-semibold text-warn" : ""}>{waitText(v.stageEnteredAt, now)}</span>}
                      </div>
                    </Link>
                  </li>
                ))}
                {!list.length && <li className="p-2 text-xs text-muted">No one here</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export default function QueuePage() {
  return (
    <AppShell wide>
      <Board />
    </AppShell>
  );
}
