/**
 * Approve / Revise controls and the revision history, for any of the three
 * documents an SRF issues.
 *
 * The bar states the document's condition in words — approved and locked, or
 * open at R2 — because "why can't I type in this box" is the question a
 * greyed-out field never answers. The lock itself is enforced on the server;
 * this only reports it.
 */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { History, Lock, LockOpen, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  approveDocument,
  type ApproveResult,
  getCurrentSnapshot,
  getDocumentState,
  getRevision,
  reviseDocument,
  type RevisableDocument,
  type RevisionSnapshot,
  type RevisionSummary,
} from "@/lib/document-revisions-api";

const money = (n: number) =>
  n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-MY", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export function documentQueryKey(contractId: number, kind: RevisableDocument) {
  return ["document-state", contractId, kind] as const;
}

/** The lines of one revision (or of the document as it stands now). */
function SnapshotTable({ snapshot }: { snapshot: RevisionSnapshot }) {
  if (snapshot.lines.length === 0)
    return (
      <p className="text-muted-foreground py-6 text-center text-sm">
        This revision had no line items.
      </p>
    );
  return (
    <div className="max-h-[45vh] overflow-auto">
      <table className="w-full border-collapse text-[11px]">
        <thead className="bg-muted/50 sticky top-0">
          <tr>
            <th className="px-2 py-1 text-left font-medium">Worker</th>
            <th className="px-2 py-1 text-left font-medium">Position</th>
            <th className="px-2 py-1 text-left font-medium">Rate type</th>
            <th className="px-2 py-1 text-right font-medium">Unit price</th>
            <th className="px-2 py-1 text-right font-medium">Qty</th>
            <th className="px-2 py-1 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody>
          {snapshot.lines.map((l, i) => (
            <tr key={i} className="border-border/60 border-t">
              <td className="px-2 py-1">{l.workerName || "—"}</td>
              <td className="text-muted-foreground px-2 py-1">{l.position || "—"}</td>
              <td className="px-2 py-1">{l.rateType || "—"}</td>
              <td className="px-2 py-1 text-right tabular-nums">{money(l.unitPrice)}</td>
              <td className="px-2 py-1 text-right tabular-nums">{money(l.qty)}</td>
              <td className="px-2 py-1 text-right font-medium tabular-nums">
                {money(l.total)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-border border-t-2">
            <td colSpan={5} className="px-2 py-1.5 text-right font-semibold">
              Total
            </td>
            <td className="px-2 py-1.5 text-right font-semibold tabular-nums">
              {money(snapshot.total)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** The history list, and one revision opened out of it. */
function HistoryDialog({
  open,
  onOpenChange,
  contractId,
  kind,
  label,
  revisions,
  currentRevision,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  contractId: number;
  kind: RevisableDocument;
  label: string;
  revisions: RevisionSummary[];
  currentRevision: number;
}) {
  const [openId, setOpenId] = useState<number | "current" | null>(null);

  const detail = useQuery({
    queryKey: ["document-revision", openId],
    queryFn: () => getRevision(openId as number),
    enabled: typeof openId === "number",
  });
  const current = useQuery({
    queryKey: ["document-current", contractId, kind],
    queryFn: () => getCurrentSnapshot(contractId, kind),
    enabled: openId === "current",
  });

  const chosen = revisions.find((r) => r.id === openId);
  const snapshot =
    openId === "current" ? current.data?.snapshot : detail.data?.snapshot;
  const loading = openId === "current" ? current.isLoading : detail.isLoading;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) setOpenId(null);
        onOpenChange(v);
      }}
    >
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {openId === null
              ? `${label} — revision history`
              : openId === "current"
                ? `${label} R${currentRevision} — as it stands now`
                : `${label} R${chosen?.revision ?? ""} — as approved`}
          </DialogTitle>
          <DialogDescription>
            {openId === null
              ? "Every revision, with what the document held at the time and why it was reopened."
              : "Figures exactly as they were recorded. Nothing here is recalculated."}
          </DialogDescription>
        </DialogHeader>

        {openId !== null ? (
          loading ? (
            <div className="text-muted-foreground flex items-center gap-2 py-10 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : snapshot ? (
            <div className="space-y-3">
              {openId !== "current" && chosen && (
                <div className="bg-muted/40 rounded-md p-2.5 text-xs">
                  <p>
                    <span className="font-medium">Reason:</span> {chosen.reason}
                  </p>
                  <p className="text-muted-foreground mt-0.5">
                    Reopened by {chosen.revisedByName || "an unknown user"} on{" "}
                    {when(chosen.revisedAt)}
                  </p>
                </div>
              )}
              <SnapshotTable snapshot={snapshot} />
            </div>
          ) : (
            <p className="text-muted-foreground py-8 text-center text-sm">
              Could not load that revision.
            </p>
          )
        ) : revisions.length === 0 ? (
          <div className="space-y-3 py-4">
            <p className="text-muted-foreground text-center text-sm">
              This {label.toLowerCase()} has never been revised — it is still R
              {currentRevision}.
            </p>
            <div className="text-center">
              <Button variant="outline" size="sm" onClick={() => setOpenId("current")}>
                View it as it stands
              </Button>
            </div>
          </div>
        ) : (
          <div className="max-h-[50vh] space-y-1.5 overflow-y-auto">
            <button
              type="button"
              onClick={() => setOpenId("current")}
              className="hover:border-primary/50 hover:bg-accent/40 flex w-full items-center justify-between gap-3 rounded-md border border-dashed p-2.5 text-left transition-colors"
            >
              <span className="text-sm font-medium">R{currentRevision} — current</span>
              <span className="text-muted-foreground text-xs">in progress</span>
            </button>
            {revisions.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setOpenId(r.id)}
                className="hover:border-primary/50 hover:bg-accent/40 w-full rounded-md border p-2.5 text-left transition-colors"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium">R{r.revision}</span>
                  <span className="text-xs tabular-nums">RM {money(Number(r.total))}</span>
                </div>
                <p className="text-muted-foreground mt-0.5 truncate text-xs">
                  {r.reason}
                </p>
                <p className="text-muted-foreground text-[11px]">
                  {r.revisedByName || "Unknown user"} · {when(r.revisedAt)}
                </p>
              </button>
            ))}
          </div>
        )}

        <DialogFooter>
          {openId !== null && (
            <Button variant="ghost" size="sm" onClick={() => setOpenId(null)}>
              Back to all revisions
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Revise: the reason is the point, so it is the only field and it is required. */
function ReviseDialog({
  open,
  onOpenChange,
  contractId,
  kind,
  label,
  revision,
  onRevised,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  contractId: number;
  kind: RevisableDocument;
  label: string;
  revision: number;
  onRevised: () => void;
}) {
  const { toast } = useToast();
  const [text, setText] = useState("");

  const revise = useMutation({
    mutationFn: () => reviseDocument(contractId, kind, text.trim()),
    onSuccess: (r) => {
      setText("");
      onOpenChange(false);
      onRevised();
      toast({
        title: `${label} reopened as R${r.revision}`,
        description: `R${revision} is kept in the revision history.`,
      });
    },
    onError: (e: unknown) =>
      toast({ title: "Could not start a revision", description: reason(e), variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Revise {label.toLowerCase()}</DialogTitle>
          <DialogDescription>
            R{revision} will be archived exactly as approved, and the document
            reopens as R{revision + 1}. Say why — the history is read by people
            who were not in the room.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder="e.g. Client disputed the Sun/PH OT hours for two workers"
          className="text-sm"
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => revise.mutate()}
            disabled={text.trim().length < 3 || revise.isPending}
          >
            {revise.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Start R{revision + 1}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The control bar. `canApprove` is false for documents approved through their
 * own workflow — the quotation and the invoice already have one, and a second
 * Approve button would be a second way into the same state.
 */
export function DocumentApprovalBar({
  contractId,
  kind,
  canApprove = false,
  canWrite = true,
  showRevise = true,
  onApproved,
  className,
}: {
  contractId: number;
  kind: RevisableDocument;
  canApprove?: boolean;
  canWrite?: boolean;
  /**
   * False where the surrounding screen owns its own Revise button. The
   * quotation and invoice sections of the contract form do: theirs also has
   * to write the new status back into the form's own state, which a bar
   * mounted beside the form cannot reach.
   */
  showRevise?: boolean;
  /**
   * Called with the server's answer after a successful approve. The contract
   * form uses it to write the SRF fields the approval moved back into its own
   * state, which a cache invalidation cannot reach.
   */
  onApproved?: (result: ApproveResult) => void;
  className?: string;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reviseOpen, setReviseOpen] = useState(false);

  const { data } = useQuery({
    queryKey: documentQueryKey(contractId, kind),
    queryFn: () => getDocumentState(contractId, kind),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: documentQueryKey(contractId, kind) });
    qc.invalidateQueries({ queryKey: ["document-current", contractId, kind] });
    qc.invalidateQueries({ queryKey: ["ss-claim", contractId] });
    qc.invalidateQueries({ queryKey: ["ss-payroll", contractId] });
  };

  const approve = useMutation({
    mutationFn: () => approveDocument(contractId, kind),
    onSuccess: (result) => {
      refresh();
      onApproved?.(result);
      toast({
        title: `${data?.label ?? "Document"} approved`,
        description:
          result.srfSubmission === "Pending Invoice"
            ? "Locked. The MCS is now Approved and this SRF is Pending Invoice for Finance."
            : "It is now locked. Click Revise to make further changes.",
      });
    },
    onError: (e: unknown) =>
      toast({ title: "Could not approve", description: reason(e), variant: "destructive" }),
  });

  if (!data) return null;

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <Badge variant={data.locked ? "default" : "secondary"} className="gap-1">
        {data.locked ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
        R{data.revision}
        {data.locked ? " · Approved, locked" : " · Open for editing"}
      </Badge>

      {data.locked ? (
        showRevise ? (
          <Button
            variant="outline"
            size="sm"
            disabled={!canWrite}
            onClick={() => setReviseOpen(true)}
          >
            <LockOpen className="mr-1.5 h-3.5 w-3.5" /> Revise
          </Button>
        ) : null
      ) : canApprove ? (
        <Button
          size="sm"
          disabled={!canWrite || approve.isPending}
          onClick={() => approve.mutate()}
        >
          {approve.isPending ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
          )}
          Approve
        </Button>
      ) : null}

      <Button variant="ghost" size="sm" onClick={() => setHistoryOpen(true)}>
        <History className="mr-1.5 h-3.5 w-3.5" />
        History
        {data.revisions.length > 0 && ` (${data.revisions.length})`}
      </Button>

      <HistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        contractId={contractId}
        kind={kind}
        label={data.label}
        revisions={data.revisions}
        currentRevision={data.revision}
      />
      <ReviseDialog
        open={reviseOpen}
        onOpenChange={setReviseOpen}
        contractId={contractId}
        kind={kind}
        label={data.label}
        revision={data.revision}
        onRevised={refresh}
      />
    </div>
  );
}
