import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronRight,
  Download,
  Loader2,
  Lock,
  RotateCcw,
  Stamp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { DocumentApprovalBar } from "@/components/document-approval";

/**
 * The invoice stage box: Import → Finalise → Approve → Revise, side by side
 * above "Our Invoice No".
 *
 * The invoice no longer follows the job completion document by itself. It
 * takes that document's line items and total only when Import is clicked,
 * which unlocks once the job completion (MCS, or the Support Services claim)
 * is approved. Finalise and Approve lock the invoice; Revise, after Approve,
 * asks for a reason and resets the box so the next revision starts again at
 * Import. A step that is done carries a green border; a step that cannot be
 * taken yet is disabled. The server enforces the same order.
 */

type InvoiceStage = {
  invoiceStatus: "Draft" | "Finalised" | "Approved" | string;
  invoiceRevision: number;
  importedAt: string | null;
  jobCompletion: { label: string; approved: boolean };
};

async function post(url: string, body: unknown = {}) {
  const res = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error || `Request failed (${res.status})`);
  return json;
}

export function InvoiceStageBox({
  contractId,
  currentFields,
  onRecord,
}: {
  contractId: number;
  /** Invoice No / Date as typed on screen, saved together with Finalise. */
  currentFields: () => { invoiceNo: string | null; invoiceDate: string | null };
  /** Writes the updated SRF back into the form after each step. */
  onRecord: (record: any) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [reviseOpen, setReviseOpen] = useState(false);
  const [reason, setReason] = useState("");

  const { data: stage } = useQuery<InvoiceStage>({
    queryKey: ["invoice-stage", contractId],
    queryFn: async () => {
      const res = await fetch(`/api/contracts/${contractId}/invoice-stage`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Could not load the invoice stage");
      return res.json();
    },
  });

  const run = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: unknown }) =>
      post(`/api/contracts/${contractId}/${action}`, body),
    onSuccess: (record, { action }) => {
      onRecord(record);
      // Line items, the lock badge and the stage all move together.
      qc.invalidateQueries();
      toast({
        title:
          action === "invoice-import"
            ? "Line items imported"
            : action === "invoice-finalise"
              ? "Invoice finalised"
              : action === "invoice-approve"
                ? "Invoice approved and locked"
                : `Revision R${record?.invoiceRevision ?? ""} started`,
      });
      if (action === "invoice-revision") {
        setReviseOpen(false);
        setReason("");
      }
    },
    onError: (e: unknown) =>
      toast({
        title: "Could not complete that step",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      }),
  });

  if (!stage) return null;

  const status = stage.invoiceStatus || "Draft";
  const imported = !!stage.importedAt;
  const busy = run.isPending ? run.variables?.action : null;

  const steps = [
    {
      key: "invoice-import",
      label: "Import",
      icon: Download,
      // A finalised/approved invoice is past Import however it got there
      // (older invoices predate the step).
      done: imported || status !== "Draft",
      enabled: status === "Draft" && stage.jobCompletion.approved,
      title: `Copy the line items and total from the ${stage.jobCompletion.label}`,
      onClick: () => {
        if (
          imported &&
          !confirm(
            "Replace the current invoice line items with a fresh import from the job completion document?",
          )
        )
          return;
        run.mutate({ action: "invoice-import" });
      },
    },
    {
      key: "invoice-finalise",
      label: "Finalise",
      icon: Lock,
      done: status === "Finalised" || status === "Approved",
      enabled: status === "Draft" && imported,
      title: "Lock the invoice for approval",
      onClick: () =>
        run.mutate({ action: "invoice-finalise", body: currentFields() }),
    },
    {
      key: "invoice-approve",
      label: "Approve",
      icon: Stamp,
      done: status === "Approved",
      enabled: status === "Finalised",
      title: "Approve the finalised invoice",
      onClick: () => run.mutate({ action: "invoice-approve" }),
    },
    {
      key: "invoice-revision",
      label: "Revise",
      icon: RotateCcw,
      // Revising resets the box, so it never shows as done itself.
      done: false,
      enabled: status === "Approved",
      title: "Reopen the approved invoice as a new revision",
      onClick: () => setReviseOpen(true),
    },
  ];

  const message = !stage.jobCompletion.approved && status === "Draft"
    ? `Waiting for the ${stage.jobCompletion.label} to be approved before it can be imported.`
    : status === "Draft" && !imported
      ? `Ready to import from the ${stage.jobCompletion.label}.`
      : status === "Draft"
        ? `Imported ${new Date(stage.importedAt!).toLocaleString("en-MY", { dateStyle: "medium", timeStyle: "short" })}. Check the line items, enter Our Invoice No, then Finalise.`
        : status === "Finalised"
          ? "Finalised and locked. Approve to complete the invoice."
          : `Approved and locked${stage.invoiceRevision > 0 ? ` (R${stage.invoiceRevision})` : ""}. Revise to change it.`;

  return (
    <div className="sm:col-span-2 rounded-lg border border-border bg-muted/20 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold">Invoice Stage</span>
          <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border border-border bg-background">
            {status}
            {stage.invoiceRevision > 0 ? ` · R${stage.invoiceRevision}` : ""}
          </span>
        </div>
        <DocumentApprovalBar
          contractId={contractId}
          kind="invoice"
          showRevise={false}
        />
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        {steps.map((s, i) => {
          const Icon = s.icon;
          return (
            <div key={s.key} className="flex items-center gap-1.5">
              {i > 0 && (
                <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/60" />
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                title={s.title}
                disabled={!s.enabled || run.isPending}
                onClick={s.onClick}
                className={`h-8 gap-1.5 text-xs min-w-[104px] ${
                  s.done
                    ? "border-2 border-emerald-500 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 disabled:opacity-100"
                    : ""
                }`}
              >
                {busy === s.key ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : s.done ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Icon className="w-3.5 h-3.5" />
                )}
                {s.label}
              </Button>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-muted-foreground">{message}</p>

      <Dialog
        open={reviseOpen}
        onOpenChange={(o) => {
          if (!run.isPending) setReviseOpen(o);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revise invoice</DialogTitle>
            <DialogDescription>
              R{stage.invoiceRevision} is archived exactly as approved and stays
              viewable. The invoice reopens as R{stage.invoiceRevision + 1} and
              starts again from Import.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for the revision…"
            rows={3}
            className="text-sm"
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setReviseOpen(false)}
              disabled={run.isPending}
            >
              Cancel
            </Button>
            <Button
              disabled={reason.trim().length < 3 || run.isPending}
              onClick={() =>
                run.mutate({
                  action: "invoice-revision",
                  body: { reason: reason.trim() },
                })
              }
            >
              {busy === "invoice-revision" && (
                <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
              )}
              Start revision
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
