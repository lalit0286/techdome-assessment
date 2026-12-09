"use client";
import { use } from "react";
import { AppShell } from "@/components/AppShell";
import { useApi } from "@/components/hooks";
import { SaveStatusProvider } from "@/components/save-status";
import { Card, EyeTag, Loading, fmtDate, fmtTime } from "@/components/ui";
import { VisitFrame } from "@/components/VisitFrame";
import { fmtINR } from "@/lib/calc";
import { BED_LABEL, STAGE_LABEL } from "@/lib/config";

const STEPS = ["REGISTRATION", "OPTOM", "DOCTOR", "COUNSELOR", "BILLING", "DONE"];

function Overview({ id }: { id: string }) {
  const { data } = useApi<any>(`/api/visits/${id}`, { poll: 5000 });
  if (!data) return <Loading />;
  const ev = (s: string) => data.stageEvents.filter((e: any) => e.stage === s).at(-1);
  const curIdx = STEPS.indexOf(data.visit.stage);
  return (
    <VisitFrame data={data} current="OVERVIEW">
      <Card title="Visit journey">
        <ol className="grid grid-cols-6 gap-2">
          {STEPS.map((s, i) => {
            const e = ev(s);
            const state = i < curIdx || (s === "DONE" && curIdx === 5) ? "done" : i === curIdx ? "now" : "todo";
            const skipped = s === "COUNSELOR" && !data.surgeryAdvice && i < curIdx;
            return (
              <li
                key={s}
                className={`rounded-md border p-2.5 ${state === "done" ? "border-success/40 bg-green-50" : state === "now" ? "border-primary bg-primary-soft" : "border-line bg-white"}`}
              >
                <div className="text-xs font-semibold">{STAGE_LABEL[s]}</div>
                <div className="mt-1 text-xs text-muted">
                  {skipped ? "Not needed" : e ? `${fmtTime(e.at)} · ${e.user ?? ""}` : state === "todo" ? "—" : ""}
                </div>
              </li>
            );
          })}
        </ol>
      </Card>

      <div className="grid grid-cols-2 gap-4">
        <Card title="Optometrist">
          <dl className="space-y-1.5 text-sm">
            <div>
              <dt className="inline text-muted">Complaints: </dt>
              <dd className="inline">
                {data.complaints.length
                  ? data.complaints.map((c: any) => `${c.name} (${c.durationValue}${c.durationUnit}${c.site ? " · " + c.site : ""})`).join(", ")
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="inline text-muted">Glass Rx: </dt>
              <dd className="inline">
                {data.glassRx ? (
                  <>
                    <span className="text-re">RE {data.glassRx.re.distText || "—"}</span> · <span className="text-le">LE {data.glassRx.le.distText || "—"}</span>
                  </>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt className="inline text-muted">IOP (corrected): </dt>
              <dd className="inline">
                {data.iop.length ? data.iop.map((r: any) => `RE ${r.reCorrected?.toFixed(1) ?? "—"} / LE ${r.leCorrected?.toFixed(1) ?? "—"}`).join("; ") : "—"}
              </dd>
            </div>
          </dl>
        </Card>
        <Card title="Doctor">
          <dl className="space-y-1.5 text-sm">
            <div>
              <dt className="inline text-muted">Diagnosis: </dt>
              <dd className="inline">{data.diagnoses.map((d: any) => `${d.name}${d.eye ? " · " + d.eye : ""}`).join(", ") || "—"}</dd>
            </div>
            <div>
              <dt className="inline text-muted">Medicines: </dt>
              <dd className="inline">{data.medicines.map((m: any) => m.name).join(", ") || "—"}</dd>
            </div>
            <div>
              <dt className="inline text-muted">Investigations: </dt>
              <dd className="inline">
                {data.orders.map((o: any) => (
                  <span key={o.id} className="mr-2">
                    {o.name} <EyeTag eye={o.eye} />
                  </span>
                ))}
                {!data.orders.length && "—"}
              </dd>
            </div>
            <div>
              <dt className="inline text-muted">Status: </dt>
              <dd className="inline">
                {data.visit.status === "SIGNED" ? `Signed ${fmtTime(data.visit.signedAt)} by ${data.visit.signedByName}` : "Not signed"}
                {data.visit.reviewDate && ` · Review ${fmtDate(data.visit.reviewDate)}`}
              </dd>
            </div>
          </dl>
        </Card>
        <Card title="Counselor">
          {data.surgeryAdvice ? (
            <div className="text-sm">
              Advised {data.surgeryAdvice.packageName} · <EyeTag eye={data.surgeryAdvice.eye} /> · {data.surgeryAdvice.priority}
              <div className="mt-1 text-muted">
                {data.booking
                  ? `Booking ${data.booking.status}${data.booking.surgeryDate ? ` · ${fmtDate(data.booking.surgeryDate)} ${data.booking.theatre ?? ""} ${data.booking.slot ?? ""}` : ""}${data.booking.bedCategory ? ` · ${BED_LABEL[data.booking.bedCategory]}` : ""}`
                  : "Not counselled yet"}
              </div>
            </div>
          ) : (
            <div className="text-sm text-muted">No surgery advised</div>
          )}
        </Card>
        <Card title="Billing">
          {data.bills.length ? (
            <ul className="text-sm">
              {data.bills.map((b: any) => (
                <li key={b.id}>
                  {b.number ?? "Draft"} · {fmtINR(b.netPaise)} · {b.status}
                </li>
              ))}
            </ul>
          ) : (
            <div className="text-sm text-muted">No bills yet</div>
          )}
        </Card>
      </div>
    </VisitFrame>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AppShell wide>
      <SaveStatusProvider>
        <Overview id={id} />
      </SaveStatusProvider>
    </AppShell>
  );
}
