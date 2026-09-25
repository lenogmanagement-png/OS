import { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Printer, FileOutput, Search, X, GripVertical } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  TransmittalDocument,
  printTransmittal,
  transmittalMoney as money,
  type TransmittalRow,
} from "@/components/transmittal-document";
import {
  TRANSMITTAL_MAX_ROWS as MAX_ROWS,
  createTransmittal,
  type Transmittal,
} from "@/lib/transmittal-api";

/**
 * Build and issue an SRF Submission Transmittal.
 *
 * Ticking SRFs in the table on the left builds the **Included SRFs** list on
 * the right, in the order they will print — the sheet is a numbered document
 * and "which SRFs are on it, in what order" is the thing being decided, so it
 * is shown rather than left to be inferred from scattered checkmarks. Rows can
 * be reordered and dropped from that list without hunting for them again.
 *
 * Saving allocates the running number (`Lenog-TRS-MP-<CTR>-MMYY-XXX`) and
 * records the sheet, snapshotting every printed figure. Printing before
 * saving is deliberately not offered: an unnumbered transmittal is not a
 * document anyone can refer back to.
 */

const todayIso = () => new Date().toISOString().slice(0, 10);

type TransmittalRecord = {
  id: number;
  ctrNumber: string | null;
  srfReference: string | null;
  srfDate: string | null;
  poNo: string | null;
  poValue: number | null;
  poDate: string | null;
  invoiceNo: string | null;
  invoiceAmount: number | null;
  /** The SRF's "Section" as the SRF list labels it — not `section` (Sub-CTR). */
  sectionFreeText: string | null;
};

export function SrfTransmittalDialog({
  contractId,
  records,
  open,
  onOpenChange,
  onIssued,
}: {
  contractId: number;
  records: TransmittalRecord[];
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onIssued?: (t: Transmittal) => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  /** Ordered, not a Set — the order is what prints. */
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [search, setSearch] = useState("");
  const [issuedDate, setIssuedDate] = useState(todayIso());
  const [remark, setRemark] = useState("");
  const [issued, setIssued] = useState<Transmittal | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedIds([]);
    setSearch("");
    setIssuedDate(todayIso());
    setRemark("");
    setIssued(null);
  }, [open]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) =>
      [r.srfReference, r.ctrNumber, r.poNo, r.invoiceNo].some((v) =>
        (v || "").toLowerCase().includes(q),
      ),
    );
  }, [records, search]);

  const byId = useMemo(
    () => new Map(records.map((r) => [r.id, r])),
    [records],
  );
  const selectedRows = selectedIds
    .map((id) => byId.get(id))
    .filter(Boolean) as TransmittalRecord[];

  function toggle(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= MAX_ROWS
          ? prev
          : [...prev, id],
    );
  }

  function move(index: number, dir: -1 | 1) {
    setSelectedIds((prev) => {
      const next = [...prev];
      const target = index + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  }

  const totalPo = selectedRows.reduce((s, r) => s + (r.poValue ?? 0), 0);
  const totalInvoice = selectedRows.reduce(
    (s, r) => s + (r.invoiceAmount ?? 0),
    0,
  );

  const issue = useMutation({
    mutationFn: () =>
      createTransmittal(contractId, {
        issuedDate,
        remark: remark.trim() || null,
        items: selectedRows.map((r, i) => ({
          srfContractId: r.id,
          sortOrder: i + 1,
          ctrNumber: r.ctrNumber,
          srfReference: r.srfReference,
          srfDate: r.srfDate,
          poNo: r.poNo,
          poValue: r.poValue,
          poDate: r.poDate,
          invoiceNo: r.invoiceNo,
          invoiceAmount: r.invoiceAmount,
          section: r.sectionFreeText?.trim() || null,
        })),
      }),
    onSuccess: (t) => {
      queryClient.invalidateQueries({ queryKey: ["transmittals", contractId] });
      setIssued(t);
      onIssued?.(t);
      toast({ title: "Transmittal issued", description: t.transmittalNo });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to issue transmittal",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const documentRows: TransmittalRow[] = (
    issued
      ? issued.items.map((i) => ({
          ctrNumber: i.ctrNumber,
          srfReference: i.srfReference,
          srfDate: i.srfDate,
          poNo: i.poNo,
          poValue: i.poValue == null ? null : Number(i.poValue),
          poDate: i.poDate,
          invoiceNo: i.invoiceNo,
          invoiceAmount:
            i.invoiceAmount == null ? null : Number(i.invoiceAmount),
          section: i.section,
        }))
      : selectedRows.map((r) => ({ ...r, section: r.sectionFreeText }))
  ) as TransmittalRow[];

  const documentContent = (
    <TransmittalDocument
      rows={documentRows}
      transmittalNo={issued?.transmittalNo ?? null}
      issuedDate={issued?.issuedDate ?? issuedDate}
      remark={issued?.remark ?? (remark.trim() || null)}
    />
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {issued
              ? `Transmittal ${issued.transmittalNo}`
              : "New SRF Submission Transmittal"}
          </DialogTitle>
          <DialogDescription>
            {issued
              ? "Issued and recorded. Print or save it as a PDF below — it stays on the Transmittal tab."
              : `Tick the SRFs to include (${selectedIds.length}/${MAX_ROWS}). The running number is allocated when you issue it.`}
          </DialogDescription>
        </DialogHeader>

        {!issued ? (
          <>
            <div className="grid grid-cols-5 gap-4">
              {/* Pick from ---------------------------------------------- */}
              <div className="col-span-3 space-y-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by SRF reference, CTR no, PO no, or invoice no…"
                    className="pl-8 h-8 text-xs"
                  />
                </div>
                <div className="border border-border rounded-lg overflow-hidden max-h-[44vh] overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50 sticky top-0">
                      <tr>
                        <th className="w-8 px-2 py-1.5"></th>
                        <th className="text-left px-2 py-1.5">SRF Reference</th>
                        <th className="text-left px-2 py-1.5">CTR No</th>
                        <th className="text-left px-2 py-1.5">PO No</th>
                        <th className="text-right px-2 py-1.5">PO Value</th>
                        <th className="text-left px-2 py-1.5">Invoice No</th>
                        <th className="text-right px-2 py-1.5">Invoice Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRecords.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-2 py-6 text-center text-muted-foreground"
                          >
                            No SRFs match your search.
                          </td>
                        </tr>
                      ) : (
                        filteredRecords.map((r) => {
                          const checked = selectedIds.includes(r.id);
                          const disabled =
                            !checked && selectedIds.length >= MAX_ROWS;
                          return (
                            <tr
                              key={r.id}
                              onClick={() => !disabled && toggle(r.id)}
                              className={`border-t border-border ${
                                disabled
                                  ? "opacity-40"
                                  : "cursor-pointer hover:bg-muted/30"
                              } ${checked ? "bg-primary/5" : ""}`}
                            >
                              <td className="px-2 py-1.5">
                                <Checkbox checked={checked} disabled={disabled} />
                              </td>
                              <td className="px-2 py-1.5 font-medium">
                                {r.srfReference || "—"}
                              </td>
                              <td className="px-2 py-1.5 text-muted-foreground">
                                {r.ctrNumber || "—"}
                              </td>
                              <td className="px-2 py-1.5 text-muted-foreground">
                                {r.poNo || "—"}
                              </td>
                              <td className="px-2 py-1.5 text-right text-muted-foreground">
                                {money(r.poValue)}
                              </td>
                              <td className="px-2 py-1.5 text-muted-foreground">
                                {r.invoiceNo || "—"}
                              </td>
                              <td className="px-2 py-1.5 text-right text-muted-foreground">
                                {money(r.invoiceAmount)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Included SRFs — what is actually going on the sheet ----- */}
              <div className="col-span-2 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold">
                    Included SRFs{" "}
                    <span className="text-muted-foreground font-normal">
                      ({selectedRows.length})
                    </span>
                  </h4>
                  {selectedRows.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="text-[11px] text-muted-foreground hover:text-primary flex items-center gap-1"
                    >
                      <X className="w-3 h-3" /> Clear
                    </button>
                  )}
                </div>
                <div className="border border-border rounded-lg overflow-hidden max-h-[44vh] overflow-y-auto">
                  {selectedRows.length === 0 ? (
                    <p className="px-3 py-8 text-center text-xs text-muted-foreground">
                      Nothing selected yet. Tick an SRF on the left and it will
                      be listed here, in the order it prints.
                    </p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {selectedRows.map((r, i) => (
                        <li
                          key={r.id}
                          className="flex items-center gap-2 px-2 py-1.5 text-xs"
                        >
                          <span className="w-5 text-center text-muted-foreground tabular-nums">
                            {i + 1}
                          </span>
                          <div className="flex-1 min-w-0">
                            <div className="font-medium truncate">
                              {r.srfReference || "—"}
                            </div>
                            <div className="text-[10px] text-muted-foreground truncate">
                              {r.ctrNumber || "—"} · PO {r.poNo || "—"} ·{" "}
                              {money(r.poValue) || "—"}
                            </div>
                          </div>
                          <div className="flex flex-col shrink-0">
                            <button
                              type="button"
                              disabled={i === 0}
                              onClick={() => move(i, -1)}
                              className="text-muted-foreground hover:text-primary disabled:opacity-30 leading-none"
                              title="Move up"
                            >
                              ▴
                            </button>
                            <button
                              type="button"
                              disabled={i === selectedRows.length - 1}
                              onClick={() => move(i, 1)}
                              className="text-muted-foreground hover:text-primary disabled:opacity-30 leading-none"
                              title="Move down"
                            >
                              ▾
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggle(r.id)}
                            className="text-muted-foreground hover:text-destructive shrink-0"
                            title="Remove from this transmittal"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {selectedRows.length > 0 && (
                  <div className="text-[11px] text-muted-foreground space-y-0.5 px-1">
                    <div className="flex justify-between">
                      <span>Total PO value</span>
                      <span className="tabular-nums">RM {money(totalPo)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Total invoice value</span>
                      <span className="tabular-nums">
                        RM {money(totalInvoice)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 border-t pt-4">
              <div className="space-y-1.5">
                <Label htmlFor="tr-date">Issue Date</Label>
                <Input
                  id="tr-date"
                  type="date"
                  value={issuedDate}
                  onChange={(e) => setIssuedDate(e.target.value)}
                />
                <p className="text-[11px] text-muted-foreground">
                  The MMYY in the number comes from this date, not from today.
                </p>
              </div>
              <div className="space-y-1.5 col-span-2">
                <Label htmlFor="tr-remark">Remark</Label>
                <Textarea
                  id="tr-remark"
                  rows={2}
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                />
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                disabled={
                  selectedRows.length === 0 || !issuedDate || issue.isPending
                }
                onClick={() => issue.mutate()}
                className="gap-2"
              >
                <FileOutput className="w-4 h-4" /> Issue Transmittal (
                {selectedRows.length})
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                {issued.items.length} SRF(s) ·{" "}
                {issued.createdBy ? `issued by ${issued.createdBy}` : "issued"}
              </p>
              <Button
                onClick={() => void printTransmittal(issued.transmittalNo)}
                className="gap-2"
              >
                <Printer className="w-4 h-4" /> Print / Save PDF
              </Button>
            </div>

            {/* On-screen preview only — scaled down to fit the dialog. The
                actual print target is a separate copy portal'd straight to
                document.body below, since position:absolute inside this
                dialog's scrollable container gets clipped by it when
                printing instead of escaping to the full page. */}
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
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
