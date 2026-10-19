import { usesCustomSor } from "@/lib/sor-types";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronRight,
  History,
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
import { useAuth } from "@/components/auth-provider";
import { useModulePermission } from "@/components/module-scope";
import { isContractSuperAdmin } from "@/lib/auth-api";

/**
 * The Fixed and Direct SoR Manpower Control Sheet stage box: Finalise → Approve →
 * Revise, side by side in the invoice stage box's style.
 *
 * Finalise saves the sheet and submits its Final Claim (the editor supplies
 * that as `onFinalise`). Approve locks every MCS sheet of the SRF and marks
 * the job completion done — MCS status Approved, CWC Approved, SRF Pending
 * Invoice — which is what unlocks the invoice's Import. Revise asks why and
 * reopens it as the next revision. A done step carries a green border; a
 * step that cannot be taken yet is disabled. The server enforces the order
 * and the lock (lib/mcsStage.ts).
 */

export type McsStage = {
  applies: boolean;
  sorType: string | null;
  status: "Draft" | "Finalised" | "Approved";
  revision: number;
  claimValue: number | null;
  periods: { id: number; month: number; year: number; populated: boolean; accepted: boolean; dirty: boolean }[];
  history: {
    revision: number;
    reason: string;
    revisedBy: string | null;
    revisedAt: string;
    claimValue: number | null;
  }[];
};

export const mcsStageKey = (srfId: number) => ["mcs-stage", srfId] as const;

export function useMcsStage(srfId: number | undefined, enabled: boolean) {
  return useQuery<McsStage>({
    queryKey: mcsStageKey(srfId ?? 0),
    enabled: !!srfId && enabled,
    queryFn: async () => {
      const res = await fetch(`/api/contracts/${srfId}/mcs-stage`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Could not load the MCS stage");
      return res.json();
    },
  });
}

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

export function McsStageBox({
  srfId,
  stage,
  canFinalise,
  finaliseHint,
  onFinalise,
  onRecord,
  combined = false,
}: {
  srfId: number;
  stage: McsStage;
  combined?: boolean;
  /** The sheet is loaded and its Final Claim has lines. */
  canFinalise: boolean;
  /** Why Finalise is unavailable, when it is. */
  finaliseHint?: string;
  /** Save the sheet and submit its Final Claim; resolves true on success. */
  onFinalise: () => Promise<boolean>;
  /** Writes MCS status / MCS Approved / CWC back to the SRF form. */
  onRecord: (r: {
    mcsDocStatus?: string | null;
    mcsApproved?: boolean;
    cwcApproval?: string | null;
    srfSubmission?: string | null;
  }) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const { canWrite } = useModulePermission();
  const mayApprove = canWrite && (!usesCustomSor(stage.sorType) || isContractSuperAdmin(user));
  const pendingPeriods = (stage.periods ?? []).filter((period) => period.populated && (!period.accepted || period.dirty));
  const [finalising, setFinalising] = useState(false);
  const [reviseOpen, setReviseOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reason, setReason] = useState("");

  // Keep the form's MCS status in step with the server, which is also moved
  // by edits (an edit after Finalise drops it back to Draft).
  useEffect(() => {
    onRecord({
      mcsDocStatus: stage.status === "Draft" ? "" : stage.status,
      mcsApproved: stage.status === "Approved",
      cwcApproval: stage.status === "Approved" && !usesCustomSor(stage.sorType) ? "Approved" : "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.status]);

  const run = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: unknown }) =>
      post(`/api/contracts/${srfId}/mcs-stage/${action}`, body),
    onSuccess: (record, { action }) => {
      onRecord(record);
      qc.invalidateQueries();
      toast({
        title:
          action === "approve"
            ? "Manpower Control Sheet approved and locked"
            : `Revision R${record?.mcsRevision ?? ""} started — the MCS is open for changes`,
        description:
          action === "approve"
            ? "The invoice can now import it."
            : undefined,
      });
      if (action === "revise") {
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

  const status = stage.status;
  const busy = finalising
    ? "finalise"
    : run.isPending
      ? run.variables?.action
      : null;
  const pending = finalising || run.isPending;

  const steps = [
    {
      key: "finalise",
      label: "Finalise",
      icon: Lock,
      done: status === "Finalised" || status === "Approved",
      enabled: canWrite && status !== "Approved" && canFinalise,
      title: combined ? "Save all date ranges and finalise the combined Final Claim" : "Save the sheet and submit its Final Claim",
      onClick: async () => {
        setFinalising(true);
        try {
          if (await onFinalise())
            await qc.invalidateQueries({ queryKey: mcsStageKey(srfId) });
        } finally {
          setFinalising(false);
        }
      },
    },
    {
      key: "approve",
      label: "Approve",
      icon: Stamp,
      done: status === "Approved",
      enabled: status === "Finalised" && mayApprove && pendingPeriods.length === 0,
      title: !mayApprove ? `A contract super admin must approve this ${stage.sorType} MCS` : pendingPeriods.length > 0 ? "Finalise every populated period first" : "Approve and lock the Manpower Control Sheet",
      onClick: () => run.mutate({ action: "approve" }),
    },
    {
      key: "revise",
      label: "Revise",
      icon: RotateCcw,
      // Revising resets the box, so it never shows as done itself.
      done: false,
      enabled: canWrite && status === "Approved",
      title: "Reopen the approved sheet as a new revision",
      onClick: () => setReviseOpen(true),
    },
  ];

  const message =
    status === "Draft"
      ? canFinalise
        ? "Fill in the sheet, check the Final Claim, then Finalise. Save keeps a draft."
        : finaliseHint || "Load the sheet and fill it in to finalise."
      : status === "Finalised"
        ? "Finalised. Approve to lock it — editing the sheet now sends it back to Draft."
        : `Approved and locked${stage.revision > 0 ? ` (R${stage.revision})` : ""}. Revise to change it.`;

  return (
    <div className="w-full rounded-lg border border-border bg-muted/20 p-3 space-y-2.5">
      {!combined && stage.claimValue != null && (
        <p className="text-xs">Combined Final Claim: <strong>RM {stage.claimValue.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></p>
      )}
      {pendingPeriods.length > 0 && (
        <p className="text-xs text-amber-700">{combined ? "Finalise to include changes from all date ranges." : `Periods awaiting finalisation: ${pendingPeriods.map((period) => `${period.year}-${String(period.month).padStart(2, "0")}`).join(", ")}`}</p>
      )}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold">MCS Stage</span>
          <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border border-border bg-background">
            {status}
            {stage.revision > 0 ? ` · R${stage.revision}` : ""}
          </span>
        </div>
        {stage.history.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 gap-1.5 text-xs"
            onClick={() => setHistoryOpen(true)}
          >
            <History className="w-3.5 h-3.5" /> History ({stage.history.length})
          </Button>
        )}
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
                disabled={!s.enabled || pending}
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
            <DialogTitle>Revise Manpower Control Sheet</DialogTitle>
            <DialogDescription>
              Why is this MCS being revised? It reopens as R{stage.revision + 1}
              {" "}for changes, then goes through Finalise and Approve again. The
              invoice keeps what it imported until it is revised and imported
              again.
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
                run.mutate({ action: "revise", body: { reason: reason.trim() } })
              }
            >
              {busy === "revise" && (
                <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
              )}
              Start revision
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>MCS revision history</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 max-h-[60vh] overflow-y-auto">
            {[...stage.history].reverse().map((h) => (
              <div
                key={h.revision}
                className="rounded-md border border-border p-2.5 text-xs space-y-0.5"
              >
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">
                    R{h.revision} → R{h.revision + 1}
                  </span>
                  <span className="text-muted-foreground">
                    {new Date(h.revisedAt).toLocaleString("en-MY", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </span>
                </div>
                <div>{h.reason}</div>
                <div className="text-muted-foreground">
                  {h.revisedBy ?? "—"}
                  {h.claimValue != null
                    ? ` · R${h.revision} claim RM ${h.claimValue.toLocaleString("en-MY", { minimumFractionDigits: 2 })}`
                    : ""}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
