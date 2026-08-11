import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Clock, Printer, ArrowLeft } from "lucide-react";
import { useManpowerAuth } from "@/components/manpower-auth-provider";
import { OvertimeRequestDialog } from "@/components/overtime-request-dialog";
import { OvertimeRequestDocument } from "@/components/overtime-request-document";
import { CancelOvertimeDialog } from "@/components/cancel-overtime-dialog";
import { OvertimeRequestDetailDialog } from "@/components/overtime-request-detail-dialog";
import { printArea } from "@/lib/print-utils";
import { listOvertimeRequests } from "@/lib/manpower-timesheet-api";

const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  cancellation_requested: "Cancellation Pending",
};

function MyOvertimeRequests() {
  const { user } = useManpowerAuth();
  const [printingId, setPrintingId] = useState<number | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);

  const { data: requests, isLoading } = useQuery({
    queryKey: ["overtime-requests"],
    queryFn: listOvertimeRequests,
  });

  if (isLoading) {
    return (
      <div className="p-8 text-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!requests || requests.length === 0) {
    return (
      <div className="p-8 text-center text-sm text-muted-foreground border rounded-lg">
        No OT requests yet.
      </div>
    );
  }

  const printingRequest = requests.find((r) => r.id === printingId);
  const detailRequest = requests.find((r) => r.id === detailId);

  return (
    <div className="border rounded-lg divide-y divide-border">
      {requests.map((r) => (
        <div key={r.id} className="flex items-center justify-between px-4 py-3">
          <button
            onClick={() => setDetailId(r.id)}
            className="flex-1 text-left"
          >
            <p className="text-sm font-medium">
              {new Date(r.dateOt + "T00:00:00").toLocaleDateString("en-MY", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}{" "}
              · {r.timeFrom}–{r.timeTo}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {r.purpose} ·{" "}
              <span
                className={
                  r.status === "cancellation_requested" ? "text-amber-700" : ""
                }
              >
                {STATUS_LABELS[r.status] ?? r.status}
              </span>
            </p>
          </button>
          <div className="flex items-center gap-2">
            <button
              title="Print / Save PDF"
              onClick={(e) => {
                e.stopPropagation();
                setPrintingId(r.id);
                setTimeout(() => printArea("overtime-request"), 50);
              }}
              className="text-muted-foreground hover:text-foreground transition-colors p-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
            {r.status === "active" && <CancelOvertimeDialog request={r} />}
          </div>
        </div>
      ))}

      {printingRequest && (
        <div className="overtime-request-print-area">
          <OvertimeRequestDocument
            request={printingRequest}
            name={user?.name ?? ""}
          />
        </div>
      )}

      {detailRequest && (
        <OvertimeRequestDetailDialog
          request={detailRequest}
          open={detailId !== null}
          onOpenChange={(next) => {
            if (!next) setDetailId(null);
          }}
        />
      )}
    </div>
  );
}

export default function ManpowerOvertime() {
  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      <Link
        href="/manpower"
        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back
      </Link>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <Clock className="w-5 h-5 text-primary" />
            OT Requests
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Apply for overtime, print the form, and track approval.
          </p>
        </div>
        <OvertimeRequestDialog />
      </div>

      <MyOvertimeRequests />
    </div>
  );
}
