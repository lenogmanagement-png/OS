import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Receipt, Printer, ArrowLeft, CheckCircle } from "lucide-react";
import { useManpowerAuth } from "@/components/manpower-auth-provider";
import { ClaimSubmissionDialog } from "@/components/claim-submission-dialog";
import { ClaimDocument } from "@/components/claim-document";
import { CancelClaimDialog } from "@/components/cancel-claim-dialog";
import { ClaimDetailDialog } from "@/components/claim-detail-dialog";
import { printArea } from "@/lib/print-utils";
import { listClaims } from "@/lib/manpower-timesheet-api";

const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  cancellation_requested: "Cancellation Pending",
};

function money(value: string | number): string {
  return Number(value).toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function MyClaims() {
  const { user } = useManpowerAuth();
  const [printingId, setPrintingId] = useState<number | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);

  const { data: claims, isLoading } = useQuery({
    queryKey: ["claims"],
    queryFn: listClaims,
  });

  if (isLoading) {
    return (
      <div className="p-8 text-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!claims || claims.length === 0) {
    return (
      <div className="p-8 text-center text-sm text-muted-foreground border rounded-lg">
        No claims submitted yet.
      </div>
    );
  }

  const printingClaim = claims.find((c) => c.id === printingId);
  const detailClaim = claims.find((c) => c.id === detailId);

  return (
    <div className="border rounded-lg divide-y divide-border">
      {claims.map((c) => (
        <div key={c.id} className="flex items-center justify-between px-4 py-3">
          <button onClick={() => setDetailId(c.id)} className="flex-1 text-left">
            <p className="text-sm font-medium flex items-center gap-1.5">
              RM {money(c.totalAmount)}
              <span className="text-muted-foreground font-normal">
                · {c.lines.length} item{c.lines.length === 1 ? "" : "s"}
              </span>
              {c.verifiedByUserId && (
                <CheckCircle
                  className="w-3.5 h-3.5 text-emerald-600"
                  aria-label="Signed by HR"
                />
              )}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {c.purpose} ·{" "}
              <span
                className={
                  c.status === "cancellation_requested" ? "text-amber-700" : ""
                }
              >
                {STATUS_LABELS[c.status] ?? c.status}
              </span>
            </p>
          </button>
          <div className="flex items-center gap-2">
            <button
              title="Print / Save PDF"
              onClick={(e) => {
                e.stopPropagation();
                setPrintingId(c.id);
                setTimeout(() => printArea("expense-claim"), 50);
              }}
              className="text-muted-foreground hover:text-foreground transition-colors p-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
            {c.status === "active" && <CancelClaimDialog claim={c} />}
          </div>
        </div>
      ))}

      {printingClaim && (
        <div className="expense-claim-print-area">
          <ClaimDocument
            claim={printingClaim}
            name={user?.name ?? ""}
            nric={user?.nric}
            position={user?.position}
          />
        </div>
      )}

      {detailClaim && (
        <ClaimDetailDialog
          claim={detailClaim}
          open={detailId !== null}
          onOpenChange={(next) => {
            if (!next) setDetailId(null);
          }}
        />
      )}
    </div>
  );
}

export default function ManpowerClaims() {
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
            <Receipt className="w-5 h-5 text-primary" />
            Claims
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Submit expenses with receipts, print the form, and track HR
            approval.
          </p>
        </div>
        <ClaimSubmissionDialog />
      </div>

      <MyClaims />
    </div>
  );
}
