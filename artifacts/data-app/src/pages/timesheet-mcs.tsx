import { useEffect, useState } from "react";
import { useSearch, useLocation } from "wouter";
import { ArrowLeft, Link2 } from "lucide-react";
import MCSEditor from "@/components/mcs-editor";

export default function TimesheetMCS() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const urlContractId = params.get("contractId") ? Number(params.get("contractId")) : undefined;
  const urlMonth = params.get("month") ? Number(params.get("month")) : undefined;
  const urlYear = params.get("year") ? Number(params.get("year")) : undefined;

  const [contractLabel, setContractLabel] = useState<string | null>(null);
  useEffect(() => {
    if (!urlContractId) return;
    fetch(`/api/contracts/${urlContractId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (c?.ctrNumber) setContractLabel(`${c.ctrNumber}${c.srfReference ? ` — ${c.srfReference}` : ""}`);
      })
      .catch(() => {});
  }, [urlContractId]);

  return (
    <div className="p-6 max-w-full">
      {urlContractId && (
        <button
          onClick={() => navigate(`/contracts/${urlContractId}`)}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Contract Record
        </button>
      )}

      <div className="mb-5 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Timesheet OCR &amp; Manpower Control Sheet</h1>
          <p className="text-sm text-muted-foreground mt-1">Upload a Lenog timesheet. ODOS reads Time In and Time Out and plots the hours into the Daily Manpower Timesheet</p>
        </div>

        {contractLabel && (
          <div className="flex items-center gap-2 bg-primary/10 border border-primary/25 text-primary rounded-lg px-3 py-2 text-sm font-medium shrink-0">
            <Link2 className="w-4 h-4 shrink-0" />
            <span>Linked to: {contractLabel}</span>
          </div>
        )}
      </div>

      <MCSEditor
        contractId={urlContractId}
        initialMonth={urlMonth}
        initialYear={urlYear}
        defaultTab={urlContractId ? "mcs" : "upload"}
      />
    </div>
  );
}
