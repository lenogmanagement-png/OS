import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, RefreshCw, Loader2, Trash2, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  getClaim,
  prefillClaim,
  updateClaimQty,
  deleteClaimLine,
  syncClaimToInvoice,
  type ClaimLine,
} from "@/lib/support-services-claim-api";
import { SupportServicesPayrollSummary } from "@/components/support-services-payroll-summary";

/** Error text without the "Error: " prefix `String(err)` would prepend. */
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

const money = (n: number) =>
  n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Quantity cell with its own draft state.
 *
 * Kept local and committed on blur rather than on every keystroke: the row
 * total and the claim total both derive from it, and a refetch mid-typing
 * would otherwise yank the value out from under the cursor.
 */
function QtyCell({
  line,
  disabled,
  onCommit,
}: {
  line: ClaimLine;
  disabled: boolean;
  onCommit: (qty: number) => void;
}) {
  const [draft, setDraft] = useState(String(line.unitQty));
  useEffect(() => setDraft(String(line.unitQty)), [line.unitQty]);

  return (
    <Input
      type="number"
      step="0.01"
      min="0"
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const n = Number(draft);
        if (!Number.isFinite(n) || n < 0) {
          setDraft(String(line.unitQty));
          return;
        }
        if (n !== line.unitQty) onCommit(n);
      }}
      className="h-7 w-24 text-right text-xs tabular-nums px-1.5"
    />
  );
}

/**
 * Stage 4 job completion claim for Support Services SoR contracts.
 *
 * Every other SoR type gets here through the Manpower Control Sheet, whose
 * Final Claim populates the invoice lines. Support Services has no MCS, so
 * this table is that source: prefilled from what was quoted (position and
 * contract rate), quantities filled in here, and pushed to the invoice as an
 * explicit action rather than a live mirror — an invoice must not move while
 * someone is typing into it.
 */
export function SupportServicesClaim({
  contractId,
  invoiceLocked,
  srfReference,
}: {
  contractId: number;
  invoiceLocked?: boolean;
  srfReference?: string | null;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data, isLoading, error } = useQuery({
    queryKey: ["ss-claim", contractId],
    queryFn: () => getClaim(contractId),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["ss-claim", contractId] });
    qc.invalidateQueries({ queryKey: ["ss-payroll", contractId] });
  };

  const prefill = useMutation({
    mutationFn: () => prefillClaim(contractId),
    onSuccess: (r) => {
      invalidate();
      toast({
        title: r.added > 0 ? `${r.added} line${r.added === 1 ? "" : "s"} added` : "Already up to date",
        description:
          r.added > 0
            ? "Quantities start at what was quoted — adjust them to what is actually being claimed."
            : "Every quoted line is already on the claim.",
      });
    },
    onError: (e: unknown) =>
      toast({ title: "Could not build the claim", description: reason(e), variant: "destructive" }),
  });

  const setQty = useMutation({
    mutationFn: ({ id, qty }: { id: number; qty: number }) => updateClaimQty(id, qty),
    onSuccess: invalidate,
    onError: (e: unknown) =>
      toast({ title: "Could not save the quantity", description: reason(e), variant: "destructive" }),
  });

  const removeLine = useMutation({
    mutationFn: (id: number) => deleteClaimLine(id),
    onSuccess: invalidate,
    onError: (e: unknown) =>
      toast({ title: "Could not remove the line", description: reason(e), variant: "destructive" }),
  });

  const sync = useMutation({
    mutationFn: () => syncClaimToInvoice(contractId),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["proposals"] });
      qc.invalidateQueries();
      toast({
        title: "Invoice updated",
        description: `${r.lines} invoice line${r.lines === 1 ? "" : "s"}, MYR ${money(r.invoiceAmount)}.`,
      });
    },
    onError: (e: unknown) =>
      toast({ title: "Could not update the invoice", description: reason(e), variant: "destructive" }),
  });

  const lines = data?.lines ?? [];

  // Grouped by worker so one person reads as one block, the way the
  // quotation and the payroll report both present them.
  const groups: { worker: string; lines: ClaimLine[] }[] = [];
  for (const l of lines) {
    const w = l.workerName || "—";
    const last = groups[groups.length - 1];
    if (last && last.worker === w) last.lines.push(l);
    else groups.push({ worker: w, lines: [l] });
  }

  return (
    <div className="space-y-4">
      <div className="border rounded-lg bg-card overflow-hidden">
        <div className="flex items-center gap-2 flex-wrap px-4 py-3 border-b bg-muted/40">
          <ClipboardList className="w-4 h-4 text-primary shrink-0" />
          <span className="font-display text-[12px] font-bold uppercase tracking-[0.12em]">
            Job Completion Claim
          </span>
          <span className="text-[11px] text-muted-foreground">
            Prefilled from the quoted manpower — fill in the quantity actually claimed.
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-xs"
              disabled={prefill.isPending}
              onClick={() => prefill.mutate()}
            >
              {prefill.isPending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {lines.length === 0 ? "Build from quotation" : "Sync from quotation"}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={sync.isPending || lines.length === 0 || invoiceLocked}
              title={
                invoiceLocked
                  ? "The invoice is approved and locked"
                  : "Write these figures to the invoice line items and Invoice Amount"
              }
              onClick={() => sync.mutate()}
            >
              {sync.isPending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5" />
              )}
              Send to invoice
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse [&_th]:border [&_td]:border [&_th]:border-border [&_td]:border-border">
            <thead>
              <tr className="bg-muted/60 font-display text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                <th className="px-2 py-2 text-left min-w-[150px]">Name</th>
                <th className="px-2 py-2 text-left min-w-[130px]">Position</th>
                <th className="px-2 py-2 text-left min-w-[150px]">Item</th>
                <th className="px-2 py-2 text-left w-20">Code</th>
                <th className="px-2 py-2 text-right w-28">Contract Rate</th>
                <th className="px-2 py-2 text-right w-28">Unit Qty</th>
                <th className="px-2 py-2 text-left w-16">Unit</th>
                <th className="px-2 py-2 text-right w-32">Total Price</th>
                <th className="px-2 py-2 w-10" />
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={9} className="text-center text-muted-foreground py-8">
                    Loading…
                  </td>
                </tr>
              )}
              {error && (
                <tr>
                  <td colSpan={9} className="text-center text-destructive py-8">
                    {String(error)}
                  </td>
                </tr>
              )}
              {!isLoading && !error && lines.length === 0 && (
                <tr>
                  <td colSpan={9} className="text-center text-muted-foreground py-8">
                    Nothing claimed yet — use "Build from quotation" to pull in the quoted manpower.
                  </td>
                </tr>
              )}
              {groups.map((g) =>
                g.lines.map((l, i) => (
                  <tr key={l.id} className="hover:bg-muted/30">
                    {i === 0 && (
                      <>
                        <td rowSpan={g.lines.length} className="px-2 py-1.5 align-top font-medium">
                          {g.worker}
                        </td>
                        <td rowSpan={g.lines.length} className="px-2 py-1.5 align-top text-muted-foreground">
                          {l.parentPosition}
                        </td>
                      </>
                    )}
                    <td className="px-2 py-1.5">{l.rateType}</td>
                    <td className="px-2 py-1.5 text-muted-foreground">{l.itemCode || "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{money(l.unitPrice)}</td>
                    <td className="px-2 py-1.5 text-right">
                      <QtyCell
                        line={l}
                        disabled={setQty.isPending}
                        onCommit={(qty) => setQty.mutate({ id: l.id, qty })}
                      />
                    </td>
                    <td className="px-2 py-1.5 text-muted-foreground">{l.durationUnit || "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-medium">
                      {money(l.totalPrice)}
                    </td>
                    <td className="px-1 py-1.5 text-center">
                      <button
                        type="button"
                        title="Remove this line from the claim"
                        onClick={() => removeLine.mutate(l.id)}
                        className="p-1 rounded hover:bg-destructive/10 hover:text-destructive text-muted-foreground"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                )),
              )}
            </tbody>
            {lines.length > 0 && (
              <tfoot>
                <tr className="bg-muted font-semibold">
                  <td colSpan={7} className="px-2 py-2 text-right">
                    Claim Total
                  </td>
                  <td className={cn("px-2 py-2 text-right tabular-nums")}>
                    MYR {money(data?.total ?? 0)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <SupportServicesPayrollSummary contractId={contractId} srfReference={srfReference} />
    </div>
  );
}
