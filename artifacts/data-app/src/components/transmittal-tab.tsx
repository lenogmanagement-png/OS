import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Search,
  X,
  Printer,
  Eye,
  Trash2,
  FileOutput,
  Plus,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/components/auth-provider";
import { isContractSuperAdmin } from "@/lib/auth-api";
import {
  TransmittalDocument,
  formatTransmittalDate,
  printTransmittal,
  transmittalMoney as money,
  type TransmittalRow,
} from "@/components/transmittal-document";
import {
  listTransmittals,
  searchTransmittals,
  deleteTransmittal,
  transmittalTotals,
  numOrNull,
  type Transmittal,
} from "@/lib/transmittal-api";

/**
 * The Transmittal register inside a contract.
 *
 * Lists this contract's issued transmittals — the sequence is per contract,
 * because the CTR reference is inside the number
 * (`Lenog-TRS-MP-<CTR>-MMYY-XXX`) and restarts each January.
 *
 * **The SRF search is deliberately not scoped to this contract.** Its whole
 * purpose is "which transmittal did we send this SRF on?", and someone asking
 * that usually does not already know which contract to look in — scoping it
 * would only answer the question for people who did not need to ask. Results
 * from elsewhere say which contract they belong to.
 */

const toRows = (t: Transmittal): TransmittalRow[] =>
  t.items.map((i) => ({
    ctrNumber: i.ctrNumber,
    srfReference: i.srfReference,
    srfDate: i.srfDate,
    poValue: numOrNull(i.poValue),
    poNo: i.poNo,
    poDate: i.poDate,
    invoiceNo: i.invoiceNo,
    invoiceAmount: numOrNull(i.invoiceAmount),
    section: i.section,
  }));

export function TransmittalTab({
  contractId,
  onNew,
  onOpenSrf,
}: {
  contractId: number;
  /** Opens the build-and-issue dialog, which lives beside the SRF list. */
  onNew: () => void;
  onOpenSrf?: (srfContractId: number) => void;
}) {
  const { toast } = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [viewing, setViewing] = useState<Transmittal | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Transmittal | null>(null);

  const { data: transmittals, isLoading } = useQuery({
    queryKey: ["transmittals", contractId],
    queryFn: () => listTransmittals(contractId),
  });

  const { data: searchHits, isFetching: searching } = useQuery({
    queryKey: ["transmittal-search", activeSearch],
    queryFn: () => searchTransmittals(activeSearch),
    enabled: activeSearch.trim().length > 0,
  });

  const canDelete = isContractSuperAdmin(user);
  const all = useMemo(() => transmittals ?? [], [transmittals]);

  const remove = useMutation({
    mutationFn: (t: Transmittal) => deleteTransmittal(t.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transmittals", contractId] });
      queryClient.invalidateQueries({ queryKey: ["transmittal-search"] });
      setPendingDelete(null);
      toast({ title: "Transmittal deleted" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to delete",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  /** Rows shown in the table: the search result when searching, else the register. */
  const showingSearch = activeSearch.trim().length > 0;
  const rows = showingSearch ? (searchHits ?? []) : all;

  function runSearch() {
    setActiveSearch(searchTerm.trim());
  }

  const viewingRows = viewing ? toRows(viewing) : [];
  const documentContent = viewing ? (
    <TransmittalDocument
      rows={viewingRows}
      transmittalNo={viewing.transmittalNo}
      issuedDate={viewing.issuedDate}
      remark={viewing.remark}
    />
  ) : null;

  return (
    <div className="bg-card border rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30 gap-3">
        <h3 className="text-sm font-semibold shrink-0">
          Transmittals
          {!showingSearch && all.length > 0 && (
            <span className="ml-1.5 text-muted-foreground font-normal">
              ({all.length})
            </span>
          )}
        </h3>
        <div className="flex items-center gap-2 flex-1 justify-end">
          {/* Search an SRF, see which transmittal(s) carry it — across every
              contract, not just this one. */}
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") runSearch();
                if (e.key === "Escape") {
                  setSearchTerm("");
                  setActiveSearch("");
                }
              }}
              placeholder="Find an SRF across all transmittals…"
              className="pl-7 pr-7 h-7 text-xs"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm("");
                  setActiveSearch("");
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs gap-1.5"
            disabled={!searchTerm.trim()}
            onClick={runSearch}
          >
            <Search className="w-3.5 h-3.5" /> Search
          </Button>
          <Button size="sm" className="h-7 text-xs gap-1.5" onClick={onNew}>
            <Plus className="w-3.5 h-3.5" /> New Transmittal
          </Button>
        </div>
      </div>

      {showingSearch && (
        <div className="px-4 py-2 border-b bg-primary/5 text-xs flex items-center justify-between gap-2">
          <span>
            {searching
              ? `Searching every contract for "${activeSearch}"…`
              : rows.length === 0
                ? `No transmittal carries an SRF matching "${activeSearch}".`
                : `${rows.length} transmittal(s) carry an SRF matching "${activeSearch}", across every contract.`}
          </span>
          <button
            type="button"
            onClick={() => {
              setSearchTerm("");
              setActiveSearch("");
            }}
            className="text-muted-foreground hover:text-primary flex items-center gap-1 shrink-0"
          >
            <X className="w-3 h-3" /> Back to this contract
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-[11px] border-collapse [&_th]:border-r [&_th]:border-border/60 [&_td]:border-r [&_td]:border-border/60">
          <thead className="bg-muted">
            <tr className="border-b border-border">
              <th className="text-center px-2 py-2 font-semibold text-muted-foreground w-10">
                No
              </th>
              <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[240px]">
                Transmittal No.
              </th>
              <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                Issue Date
              </th>
              <th className="text-center px-2 py-2 font-semibold text-muted-foreground w-16">
                SRFs
              </th>
              <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[220px]">
                SRFs Included
              </th>
              <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                PO Value
              </th>
              <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                Invoice Value
              </th>
              <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                Issued By
              </th>
              {showingSearch && (
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  Contract
                </th>
              )}
              <th className="text-center px-2 py-2 font-semibold text-muted-foreground w-28 border-r-0">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td
                  colSpan={showingSearch ? 10 : 9}
                  className="text-center text-muted-foreground py-8 border-r-0"
                >
                  Loading…
                </td>
              </tr>
            )}
            {!isLoading && rows.length === 0 && (
              <tr>
                <td
                  colSpan={showingSearch ? 10 : 9}
                  className="text-center text-muted-foreground py-8 border-r-0"
                >
                  {showingSearch
                    ? "No match. The search looks at SRF reference, CTR no, PO no and invoice no on every transmittal."
                    : "No transmittal issued under this contract yet."}
                </td>
              </tr>
            )}
            {rows.map((t, i) => {
              const totals = transmittalTotals(t);
              const isElsewhere = t.contractId !== contractId;
              const matched = activeSearch.trim().toLowerCase();
              return (
                <tr
                  key={t.id}
                  className={`border-b border-border/60 align-top hover:bg-muted/40 ${
                    i % 2 ? "bg-muted/20" : ""
                  }`}
                >
                  <td className="px-2 py-1.5 text-center text-muted-foreground">
                    {i + 1}
                  </td>
                  <td className="px-2 py-1.5 font-medium">
                    <button
                      type="button"
                      className="text-primary hover:underline text-left"
                      onClick={() => setViewing(t)}
                    >
                      {t.transmittalNo}
                    </button>
                    {t.remark && (
                      <div className="text-[10px] text-muted-foreground font-normal whitespace-normal leading-tight max-w-[260px]">
                        {t.remark}
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-center whitespace-nowrap">
                    {formatTransmittalDate(t.issuedDate)}
                  </td>
                  <td className="px-2 py-1.5 text-center tabular-nums">
                    {t.items.length}
                  </td>
                  <td className="px-2 py-1.5">
                    <span className="flex flex-wrap gap-1 max-w-[320px]">
                      {t.items.slice(0, 8).map((item) => {
                        // Highlight the row the search actually matched, so a
                        // hit says *why* it is here rather than making someone
                        // open the sheet to find out.
                        const hit =
                          !!matched &&
                          [item.srfReference, item.ctrNumber, item.poNo, item.invoiceNo]
                            .filter(Boolean)
                            .some((v) => String(v).toLowerCase().includes(matched));
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!item.srfContractId || !onOpenSrf}
                            onClick={() =>
                              item.srfContractId && onOpenSrf?.(item.srfContractId)
                            }
                            title={
                              item.srfContractId
                                ? "Open this SRF"
                                : "This SRF has since been deleted — the sheet keeps what it printed"
                            }
                            className={`rounded-full border px-1.5 py-0.5 text-[10px] whitespace-nowrap ${
                              hit
                                ? "border-primary bg-primary/10 text-primary font-medium"
                                : "border-border text-muted-foreground"
                            } ${item.srfContractId && onOpenSrf ? "hover:bg-muted cursor-pointer" : "cursor-default"}`}
                          >
                            {item.srfReference || "—"}
                          </button>
                        );
                      })}
                      {t.items.length > 8 && (
                        <span className="text-[10px] text-muted-foreground">
                          +{t.items.length - 8}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">
                    RM {money(totals.po)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">
                    RM {money(totals.invoice)}
                  </td>
                  <td className="px-2 py-1.5 whitespace-nowrap">
                    {t.createdBy || (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  {showingSearch && (
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {isElsewhere ? (
                        <span
                          className="inline-flex items-center gap-1 text-muted-foreground"
                          title={t.contract?.description ?? undefined}
                        >
                          <ExternalLink className="w-3 h-3" />
                          {t.contract?.ctrNumber || `#${t.contractId}`}
                        </span>
                      ) : (
                        <span className="text-primary">This contract</span>
                      )}
                    </td>
                  )}
                  <td className="px-2 py-1.5 text-center border-r-0">
                    <div className="flex items-center justify-center gap-0.5">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        onClick={() => setViewing(t)}
                        title="View"
                      >
                        <Eye className="h-3 w-3" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        onClick={() => setViewing(t)}
                        title="Open to print or save as PDF"
                      >
                        <FileOutput className="h-3 w-3" />
                      </Button>
                      {canDelete && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 text-muted-foreground hover:text-destructive"
                          onClick={() => setPendingDelete(t)}
                          title="Delete transmittal"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* View / download -------------------------------------------------- */}
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-5xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{viewing?.transmittalNo}</DialogTitle>
          </DialogHeader>
          {viewing && (
            <>
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">
                  {viewing.items.length} SRF(s) · issued{" "}
                  {formatTransmittalDate(viewing.issuedDate)}
                  {viewing.createdBy ? ` by ${viewing.createdBy}` : ""}
                </p>
                <Button
                  onClick={() => void printTransmittal(viewing.transmittalNo)}
                  className="gap-2"
                >
                  <Printer className="w-4 h-4" /> Print / Save PDF
                </Button>
              </div>

              <div className="border border-border rounded-lg overflow-auto bg-muted/20 p-4">
                <div
                  style={{
                    transform: "scale(0.7)",
                    transformOrigin: "top left",
                    width: "1050px",
                  }}
                >
                  {documentContent}
                </div>
              </div>

              {/* Portal'd to body for the same reason the build dialog does
                  it: an absolutely positioned print area inside a scrollable
                  dialog gets clipped by it instead of escaping to the page. */}
              {createPortal(
                <div
                  className="transmittal-print-area"
                  style={{
                    position: "fixed",
                    top: 0,
                    left: 0,
                    opacity: 0,
                    pointerEvents: "none",
                    zIndex: -1,
                  }}
                >
                  {documentContent}
                </div>,
                document.body,
              )}

              <DialogFooter>
                <Button variant="outline" onClick={() => setViewing(null)}>
                  Close
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!pendingDelete}
        onOpenChange={(o) => !o && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {pendingDelete?.transmittalNo}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              The number is not reissued — the sequence keeps its gap, because
              this one may already be printed and in someone's hands. The{" "}
              {pendingDelete?.items.length ?? 0} SRF(s) on it are not touched;
              they simply become un-transmitted and can go on a new sheet.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => pendingDelete && remove.mutate(pendingDelete)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
