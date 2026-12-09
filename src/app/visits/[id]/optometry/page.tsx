"use client";
import { useRouter } from "next/navigation";
import { use, useState } from "react";
import { post } from "@/components/api";
import { AppShell, useUser } from "@/components/AppShell";
import { ComplaintsCard, GlassRxCard, HistoryCard, IopCard, VisionCard } from "@/components/clinical/Optometry";
import { useApi } from "@/components/hooks";
import { SaveStatusProvider } from "@/components/save-status";
import { Card, ErrorBox, InfoBox, Loading } from "@/components/ui";
import { VisitFrame } from "@/components/VisitFrame";

const SECTIONS: [string, string][] = [
  ["complaints", "Complaints"],
  ["history", "History & allergy"],
  ["vision", "Vision"],
  ["glass-rx", "Glass Rx"],
  ["iop", "IOP"],
  ["handoff", "Send to doctor"],
];

function Optometry({ id }: { id: string }) {
  const user = useUser();
  const router = useRouter();
  const { data, reload, error } = useApi<any>(`/api/visits/${id}`);
  const [err, setErr] = useState<string | null>(null);
  if (!data) return error ? <ErrorBox error={error} /> : <Loading />;
  const signed = data.visit.status === "SIGNED";
  const readOnly = signed || user?.role !== "OPTOMETRIST";
  return (
    <VisitFrame data={data} current="OPTOM" sections={SECTIONS}>
      {signed && <InfoBox>Signed by {data.visit.signedByName}. Clinical data is read-only.</InfoBox>}
      {!signed && user?.role !== "OPTOMETRIST" && <InfoBox>Read-only for your role.</InfoBox>}
      <ComplaintsCard data={data} reload={reload} readOnly={signed || !["OPTOMETRIST", "DOCTOR"].includes(user?.role ?? "")} />
      <HistoryCard data={data} reload={reload} readOnly={!["OPTOMETRIST", "DOCTOR"].includes(user?.role ?? "")} />
      <VisionCard key={`v${data.visit.id}`} data={data} readOnly={readOnly} />
      <GlassRxCard key={`g${data.visit.id}`} data={data} readOnly={readOnly} />
      <IopCard data={data} reload={reload} readOnly={readOnly} />
      <Card id="handoff" title="Hand-off">
        {data.visit.stage === "OPTOM" ? (
          <div className="flex items-center gap-3">
            <button
              className="btn-primary"
              disabled={readOnly}
              onClick={async () => {
                setErr(null);
                try {
                  await post(`/api/visits/${id}/send-to-doctor`);
                  router.push("/queue");
                } catch (e) {
                  setErr((e as Error).message);
                }
              }}
            >
              Complete & send to Doctor
            </button>
            <span className="text-xs text-muted">You can still edit until the doctor signs.</span>
          </div>
        ) : (
          <div className="text-sm text-muted">Sent to the doctor{signed ? " · visit signed" : " · you can still edit until the doctor signs"}.</div>
        )}
        <ErrorBox error={err} />
      </Card>
    </VisitFrame>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AppShell wide>
      <SaveStatusProvider>
        <Optometry id={id} />
      </SaveStatusProvider>
    </AppShell>
  );
}
