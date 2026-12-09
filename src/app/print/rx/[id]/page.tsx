import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import { getVisitFull } from "@/server/services/visits";
import { PrintButton } from "./PrintButton";

export const dynamic = "force-dynamic";

const d = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("-") : "");

export default async function PrintRx({ params }: { params: Promise<{ id: string }> }) {
  const user = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!user) redirect("/login");
  const { id } = await params;
  const v = await getVisitFull(Number(id));
  const p = v.patient;
  const allergies = p.allergies.filter((a) => !a.nkda).map((a) => a.salt);
  return (
    <div className="mx-auto max-w-3xl bg-white p-10 text-[13px] text-black">
      <div className="no-print mb-4 flex justify-end">
        <PrintButton />
      </div>
      <header className="flex items-start justify-between border-b-2 border-black pb-3">
        <div>
          <div className="text-xl font-bold">Techdome Eye Hospital</div>
          <div className="text-xs">Outpatient prescription · synthetic demo data</div>
        </div>
        <div className="text-right text-xs">
          <div>Date: {d(v.visit.visitDate)}</div>
          <div>{v.visit.doctorName}</div>
        </div>
      </header>
      <section className="mt-3 grid grid-cols-2 gap-1 text-sm">
        <div>
          <b>Patient:</b> {p.firstName} {p.lastName}
        </div>
        <div>
          <b>UHID:</b> {p.uhid}
        </div>
        <div>
          <b>Age / Sex:</b> {p.age} / {p.gender}
        </div>
        <div>
          <b>Allergy:</b> {allergies.length ? allergies.join(", ") : p.allergies.some((a) => a.nkda) ? "NKDA" : "Not recorded"}
        </div>
      </section>
      {v.visit.status !== "SIGNED" && <p className="mt-3 border border-black p-2 font-bold">DRAFT — not signed</p>}
      <section className="mt-4">
        <h2 className="font-bold">Diagnosis</h2>
        <ol className="list-decimal pl-5">
          {v.diagnoses.map((x) => (
            <li key={x.id}>
              {x.name} {x.icd ? `(${x.icd})` : ""} {x.eye ? `— ${x.eye}` : ""}
            </li>
          ))}
        </ol>
      </section>
      <section className="mt-4">
        <h2 className="font-bold">Rx</h2>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-black">
              <th className="py-1">Medicine</th>
              <th>Eye</th>
              <th>Dose</th>
              <th>Frequency</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            {v.medicines.map((m) => (
              <tr key={m.id} className="border-b border-gray-300">
                <td className="py-1">{m.name}</td>
                <td>{m.eye ?? ""}</td>
                <td>{m.dose}</td>
                <td>{m.frequency}</td>
                <td>{m.duration}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {v.glassRx && (
        <section className="mt-4">
          <h2 className="font-bold">Spectacle prescription (Glass Rx)</h2>
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-black">
                <th></th>
                <th>Distance</th>
                <th>Near</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>RE</td>
                <td>{v.glassRx.re.distText}</td>
                <td>{v.glassRx.re.nearText}</td>
              </tr>
              <tr>
                <td>LE</td>
                <td>{v.glassRx.le.distText}</td>
                <td>{v.glassRx.le.nearText}</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}
      {v.orders.length > 0 && (
        <section className="mt-4">
          <h2 className="font-bold">Investigations</h2>
          <p>{v.orders.map((o) => `${o.name}${o.eye ? ` (${o.eye})` : ""}`).join(", ")}</p>
        </section>
      )}
      {v.surgeryAdvice && (
        <section className="mt-4">
          <h2 className="font-bold">Advice</h2>
          <p>
            {v.surgeryAdvice.packageName} — {v.surgeryAdvice.eye} ({v.surgeryAdvice.priority.toLowerCase()})
          </p>
        </section>
      )}
      <section className="mt-4">
        <b>Review on:</b> {d(v.visit.reviewDate)}
      </section>
      <footer className="mt-12 text-right">
        <div>{v.visit.signedByName ?? v.visit.doctorName}</div>
        <div className="text-xs">{v.visit.signedAt ? `Signed ${new Date(v.visit.signedAt).toLocaleString("en-IN", { timeZone: process.env.APP_TZ || "Asia/Kolkata" })}` : "Unsigned"}</div>
      </footer>
    </div>
  );
}
