import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Printer, ArrowLeft } from "lucide-react";
import { useManpowerAuth } from "@/components/manpower-auth-provider";
import { LeaveApplicationDialog } from "@/components/leave-application-dialog";
import { LeaveApplicationDocument } from "@/components/leave-application-document";
import { LeaveApplicationDetailDialog } from "@/components/leave-application-detail-dialog";
import { CancelLeaveDialog } from "@/components/cancel-leave-dialog";
import { printArea } from "@/lib/print-utils";
import {
  listLeaveApplications,
  getLeaveBalance,
  type LeaveApplication,
} from "@/lib/manpower-timesheet-api";

function periodRangeLabel(dateStart: string, dateEnd: string): string {
  const fmt = (s: string) => {
    const d = new Date(s + "T00:00:00");
    return d.toLocaleDateString("en-MY", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };
  return `${fmt(dateStart)} – ${fmt(dateEnd)}`;
}

const LEAVE_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  cancellation_requested: "Cancellation Pending",
};

function LeaveBalanceSummary() {
  const { data: balance } = useQuery({
    queryKey: ["leave-balance"],
    queryFn: getLeaveBalance,
  });
  if (!balance) return null;
  return (
    <div className="grid grid-cols-3 gap-2">
      <div className="border rounded-lg p-3 text-center">
        <p className="text-xs text-muted-foreground">Annual</p>
        <p className="text-lg font-bold">{balance.Annual}</p>
      </div>
      <div className="border rounded-lg p-3 text-center">
        <p className="text-xs text-muted-foreground">Compassionate</p>
        <p className="text-lg font-bold">{balance.Compassionate}</p>
      </div>
      <div className="border rounded-lg p-3 text-center">
        <p className="text-xs text-muted-foreground">Mat./Pat.</p>
        <p className="text-lg font-bold">{balance["Maternity/Paternity"]}</p>
      </div>
    </div>
  );
}

function MyLeaveApplications() {
  const { user } = useManpowerAuth();
  const [printingId, setPrintingId] = useState<number | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);

  const { data: applications, isLoading } = useQuery({
    queryKey: ["leave-applications"],
    queryFn: listLeaveApplications,
  });

  if (isLoading) {
    return (
      <div className="p-8 text-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!applications || applications.length === 0) {
    return (
      <div className="p-8 text-center text-sm text-muted-foreground border rounded-lg">
        No leave applications yet.
      </div>
    );
  }

  const printingApplication: LeaveApplication | undefined = applications.find(
    (a) => a.id === printingId,
  );
  const detailApplication: LeaveApplication | undefined = applications.find(
    (a) => a.id === detailId,
  );

  return (
    <div className="border rounded-lg divide-y divide-border">
      {applications.map((a) => (
        <div key={a.id} className="flex items-center justify-between px-4 py-3">
          <button
            onClick={() => setDetailId(a.id)}
            className="flex-1 text-left"
          >
            <p className="text-sm font-medium">
              {a.leaveType} — {a.totalDays} day(s)
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {periodRangeLabel(a.dateFrom, a.dateTo)} ·{" "}
              <span
                className={
                  a.status === "cancellation_requested" ? "text-amber-700" : ""
                }
              >
                {LEAVE_STATUS_LABELS[a.status] ?? a.status}
              </span>
            </p>
          </button>
          <div className="flex items-center gap-2">
            <button
              title="Print / Save PDF"
              onClick={(e) => {
                e.stopPropagation();
                setPrintingId(a.id);
                // The print area renders on the next tick from state — a
                // microtask delay gives React time to paint it before the
                // browser's print dialog captures the page.
                setTimeout(() => printArea("leave-application"), 50);
              }}
              className="text-muted-foreground hover:text-foreground transition-colors p-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
            {a.status === "active" && <CancelLeaveDialog application={a} />}
          </div>
        </div>
      ))}

      {printingApplication && (
        <div className="leave-application-print-area">
          <LeaveApplicationDocument
            application={printingApplication}
            name={user?.name ?? ""}
            nric={user?.nric ?? ""}
            position={user?.position ?? null}
          />
        </div>
      )}

      {detailApplication && (
        <LeaveApplicationDetailDialog
          application={detailApplication}
          open={detailId !== null}
          onOpenChange={(next) => {
            if (!next) setDetailId(null);
          }}
        />
      )}
    </div>
  );
}

export default function ManpowerLeave() {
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
            <CalendarDays className="w-5 h-5 text-primary" />
            Leave Application
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Your current balance, and every leave you've applied for.
          </p>
        </div>
        <LeaveApplicationDialog />
      </div>

      <LeaveBalanceSummary />

      <div className="space-y-2">
        <h2 className="text-sm font-semibold">My Leave Applications</h2>
        <MyLeaveApplications />
      </div>
    </div>
  );
}
