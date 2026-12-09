"use client";
/** Shared frame (Screen 1): patient banner with alert chips, stage bar with save indicator,
 *  left section list. Reused by the optometrist, doctor and counselor consoles. */
import Link from "next/link";
import { STAGE_LABEL } from "@/lib/config";
import { SaveIndicator } from "./save-status";
import { fmtDate } from "./ui";
import { useUser } from "./AppShell";

export interface VisitData {
  patient: any;
  visit: any;
  [k: string]: any;
}

const JOURNEY = ["REGISTRATION", "OPTOM", "DOCTOR", "COUNSELOR", "BILLING", "DONE"];

export function PatientBanner({ data }: { data: VisitData }) {
  const p = data.patient;
  const allergies = p.allergies.filter((a: any) => !a.nkda);
  const nkda = p.allergies.some((a: any) => a.nkda);
  return (
    <div className="card flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
      <div>
        <div className="text-base font-semibold">
          {p.firstName} {p.lastName}
        </div>
        <div className="text-xs text-muted">
          {p.uhid} · {p.age} y · {p.gender === "M" ? "Male" : p.gender === "F" ? "Female" : "Other"} · {p.mobile}
        </div>
      </div>
      <div className="text-xs text-muted">
        Visit {fmtDate(data.visit.visitDate)} · {data.visit.doctorName}
      </div>
      <div className="flex flex-wrap gap-1.5" data-testid="alert-chips">
        {allergies.map((a: any) => (
          <span key={a.id} className="chip bg-allergy-bg font-semibold text-allergy" title="Drug allergy">
            ⚠ Allergy: {a.salt}
          </span>
        ))}
        {nkda && <span className="chip bg-green-50 text-success">NKDA</span>}
        {!allergies.length && !nkda && <span className="chip bg-slate-100 text-muted">Allergy not recorded</span>}
        {data.visit.status === "SIGNED" && <span className="chip bg-slate-800 text-white">🔒 Signed</span>}
      </div>
    </div>
  );
}

export function StageBar({ data, current }: { data: VisitData; current: "OPTOM" | "DOCTOR" | "COUNSELOR" | "OVERVIEW" }) {
  const user = useUser();
  const v = data.visit;
  const idx = JOURNEY.indexOf(v.stage);
  const tabs: [string, string, boolean][] = [
    ["OVERVIEW", `/visits/${v.id}/overview`, true],
    ["OPTOM", `/visits/${v.id}/optometry`, true],
    ["DOCTOR", `/visits/${v.id}/doctor`, true],
    ["COUNSELOR", `/visits/${v.id}/counsel`, !!data.surgeryAdvice],
  ];
  return (
    <div className="card flex flex-wrap items-center gap-4 px-4 py-2">
      <nav className="flex gap-1">
        {tabs
          .filter(([, , show]) => show)
          .map(([k, href]) => (
            <Link
              key={k}
              href={href}
              className={`rounded-md px-3 py-1.5 text-sm ${current === k ? "bg-primary text-white" : "text-muted hover:bg-primary-soft"}`}
            >
              {k === "OVERVIEW" ? "Overview" : STAGE_LABEL[k]}
            </Link>
          ))}
        {user?.role === "BILLING" && (
          <Link href={`/billing?patient=${v.patientId}`} className="rounded-md px-3 py-1.5 text-sm text-muted hover:bg-primary-soft">
            Billing
          </Link>
        )}
      </nav>
      <ol className="flex items-center gap-1 text-xs" aria-label="Visit journey">
        {JOURNEY.slice(1).map((s, i) => (
          <li key={s} className={`flex items-center gap-1 ${i + 1 < idx ? "text-success" : i + 1 === idx ? "font-semibold text-primary" : "text-muted"}`}>
            <span className={`h-2 w-2 rounded-full ${i + 1 < idx ? "bg-success" : i + 1 === idx ? "bg-primary" : "bg-line"}`} />
            {STAGE_LABEL[s]}
            {i < JOURNEY.length - 2 && <span className="mx-1 text-line">→</span>}
          </li>
        ))}
      </ol>
      <div className="ml-auto">
        <SaveIndicator />
      </div>
    </div>
  );
}

export function SectionNav({ sections }: { sections: [string, string][] }) {
  return (
    <nav className="no-print sticky top-16 hidden w-44 shrink-0 self-start lg:block" aria-label="Sections">
      <ul className="card space-y-0.5 p-2">
        {sections.map(([id, label]) => (
          <li key={id}>
            <a href={`#${id}`} className="block rounded px-2 py-1.5 text-sm text-muted hover:bg-primary-soft hover:text-ink">
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function VisitFrame({
  data,
  current,
  sections,
  children,
}: {
  data: VisitData;
  current: "OPTOM" | "DOCTOR" | "COUNSELOR" | "OVERVIEW";
  sections?: [string, string][];
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className="sticky top-12 z-30 space-y-2 bg-bg pb-2 pt-1">
        <PatientBanner data={data} />
        <StageBar data={data} current={current} />
      </div>
      <div className="flex gap-4">
        {sections && <SectionNav sections={sections} />}
        <div className="min-w-0 flex-1 space-y-4">{children}</div>
      </div>
    </div>
  );
}
