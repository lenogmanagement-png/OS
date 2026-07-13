import { useState, useMemo } from "react";
import { createPortal } from "react-dom";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Printer, FileOutput, Search } from "lucide-react";
import { printArea } from "@/lib/print-utils";
import lenogHeader from "@/assets/lenog-header.jpg";

const MAX_ROWS = 20;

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
};

function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

const money = (n: number | null | undefined) =>
  n == null
    ? ""
    : n.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

export function SrfTransmittalDialog({
  records,
  open,
  onOpenChange,
}: {
  records: TransmittalRecord[];
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [generated, setGenerated] = useState(false);
  const [search, setSearch] = useState("");

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) =>
      [r.srfReference, r.ctrNumber, r.poNo, r.invoiceNo].some((v) =>
        (v || "").toLowerCase().includes(q),
      ),
    );
  }, [records, search]);

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_ROWS) next.add(id);
      return next;
    });
  }

  const selectedRows = records.filter((r) => selected.has(r.id));
  const rows: (TransmittalRecord | null)[] = [
    ...selectedRows,
    ...Array(MAX_ROWS - selectedRows.length).fill(null),
  ];
  const totalPo = selectedRows.reduce((s, r) => s + (r.poValue ?? 0), 0);
  const totalInvoice = selectedRows.reduce(
    (s, r) => s + (r.invoiceAmount ?? 0),
    0,
  );

  function handlePrint() {
    printArea("transmittal");
  }

  const documentContent = (
    <div
      className="bg-white text-black"
      style={{ width: "1050px", fontFamily: "Arial, sans-serif" }}
    >
      <img
        src={lenogHeader}
        alt="Lenog"
        style={{ width: "100%", display: "block" }}
      />
      <div
        style={{
          border: "1px solid black",
          padding: "8px",
          textAlign: "center",
          fontWeight: 700,
          fontSize: "13px",
          margin: "10px 0",
        }}
      >
        LENOG SERVICE REQUEST FORM (WORK COMPLETION) SUBMISSION TRANSMITTAL
      </div>
      <table
        style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px" }}
      >
        <thead>
          <tr>
            {[
              "NO",
              "CTR NO.",
              "SRF NUMBER",
              "SRF DATE",
              "PO NO.",
              "PO VALUE",
              "PO DATE",
              "INVOICE NO",
              "INVOICE VALUE",
            ].map((h) => (
              <th
                key={h}
                style={{
                  border: "1px solid black",
                  padding: "4px",
                  background: "#f0f0f0",
                  fontWeight: 700,
                }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td
                style={{
                  border: "1px solid black",
                  padding: "3px",
                  textAlign: "center",
                }}
              >
                {i + 1}
              </td>
              <td
                style={{
                  border: "1px solid black",
                  padding: "3px",
                  textAlign: "center",
                }}
              >
                {r?.ctrNumber || ""}
              </td>
              <td
                style={{
                  border: "1px solid black",
                  padding: "3px",
                  textAlign: "center",
                }}
              >
                {r?.srfReference || ""}
              </td>
              <td
                style={{
                  border: "1px solid black",
                  padding: "3px",
                  textAlign: "center",
                }}
              >
                {formatDate(r?.srfDate)}
              </td>
              <td
                style={{
                  border: "1px solid black",
                  padding: "3px",
                  textAlign: "center",
                }}
              >
                {r?.poNo || ""}
              </td>
              <td
                style={{
                  border: "1px solid black",
                  padding: "3px",
                  textAlign: "center",
                }}
              >
                {r ? money(r.poValue) : ""}
              </td>
              <td
                style={{
                  border: "1px solid black",
                  padding: "3px",
                  textAlign: "center",
                }}
              >
                {formatDate(r?.poDate)}
              </td>
              <td
                style={{
                  border: "1px solid black",
                  padding: "3px",
                  textAlign: "center",
                }}
              >
                {r?.invoiceNo || ""}
              </td>
              <td
                style={{
                  border: "1px solid black",
                  padding: "3px",
                  textAlign: "center",
                }}
              >
                {r ? money(r.invoiceAmount) : ""}
              </td>
            </tr>
          ))}
          <tr style={{ fontWeight: 700 }}>
            <td
              style={{
                border: "1px solid black",
                padding: "3px",
                textAlign: "center",
              }}
            >
              Total
            </td>
            <td style={{ border: "1px solid black", padding: "3px" }}></td>
            <td
              style={{
                border: "1px solid black",
                padding: "3px",
                textAlign: "center",
              }}
            >
              {selectedRows.length}
            </td>
            <td style={{ border: "1px solid black", padding: "3px" }}></td>
            <td style={{ border: "1px solid black", padding: "3px" }}></td>
            <td
              style={{
                border: "1px solid black",
                padding: "3px",
                textAlign: "center",
              }}
            >
              RM {money(totalPo)}
            </td>
            <td style={{ border: "1px solid black", padding: "3px" }}></td>
            <td style={{ border: "1px solid black", padding: "3px" }}></td>
            <td
              style={{
                border: "1px solid black",
                padding: "3px",
                textAlign: "center",
              }}
            >
              RM {money(totalInvoice)}
            </td>
          </tr>
        </tbody>
      </table>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginTop: "50px",
          fontSize: "11px",
        }}
      >
        <div style={{ width: "45%" }}>
          <p style={{ fontWeight: 700, marginBottom: "40px" }}>Prepared by ;</p>
          <div style={{ borderTop: "1px solid black", paddingTop: "3px" }}>
            Date:
          </div>
        </div>
        <div style={{ width: "45%" }}>
          <p style={{ fontWeight: 700, marginBottom: "40px" }}>Received by ;</p>
          <div style={{ borderTop: "1px solid black", paddingTop: "3px" }}>
            Date:
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) {
          setGenerated(false);
          setSearch("");
        }
      }}
    >
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>SRF Submission Transmittal</DialogTitle>
          <DialogDescription>
            Select up to {MAX_ROWS} SRFs to include in this transmittal (
            {selected.size}/{MAX_ROWS} selected).
          </DialogDescription>
        </DialogHeader>

        {!generated ? (
          <>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by SRF reference, CTR no, PO no, or invoice no…"
                className="pl-8 h-8 text-xs"
              />
            </div>
            <div className="border border-border rounded-lg overflow-hidden max-h-[50vh] overflow-y-auto">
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
                      const checked = selected.has(r.id);
                      const disabled = !checked && selected.size >= MAX_ROWS;
                      return (
                        <tr
                          key={r.id}
                          onClick={() => !disabled && toggle(r.id)}
                          className={`border-t border-border ${disabled ? "opacity-40" : "cursor-pointer hover:bg-muted/30"}`}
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
            <DialogFooter>
              <Button
                disabled={selectedRows.length === 0}
                onClick={() => setGenerated(true)}
                className="gap-2"
              >
                <FileOutput className="w-4 h-4" /> Generate Transmittal (
                {selectedRows.length})
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="flex justify-end">
              <Button onClick={handlePrint} className="gap-2">
                <Printer className="w-4 h-4" /> Print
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
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
