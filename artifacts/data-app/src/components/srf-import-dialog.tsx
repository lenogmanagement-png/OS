import { useState } from "react";
import * as XLSX from "xlsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  XCircle,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { createContract } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";

// Only a practical subset of SRF fields are bulk-importable — the ones a
// person would realistically have sitting in a spreadsheet already. Fields
// that must be locked to the parent contract (Plant, Client, Contractor
// Name, CTR Number) aren't part of the template at all, they're always set
// from the parent automatically, same as creating one SRF at a time.
const TEMPLATE_COLUMNS = [
  { key: "runningNumber", label: "Running No", example: "176", isDate: false },
  {
    key: "srfReference",
    label: "SRF Reference",
    example: "P1 02525",
    isDate: false,
  },
  {
    key: "description",
    label: "Description",
    example: "Top up manpower for rota week",
    isDate: false,
  },
  { key: "type", label: "Type", example: "Daily Manpower", isDate: false },
  { key: "jobType", label: "Job Type", example: "E-Work", isDate: false },
  { key: "section", label: "Sub-CTR", example: "Mechanical", isDate: false },
  {
    key: "requester",
    label: "Requester",
    example: "Ahmad Zaki",
    isDate: false,
  },
  {
    key: "subLocation",
    label: "Sub Location",
    example: "Area 3",
    isDate: false,
  },
  {
    key: "srfDate",
    label: "SRF Date (YYYY-MM-DD)",
    example: "2026-07-01",
    isDate: true,
  },
  {
    key: "dateStart",
    label: "Date Start (YYYY-MM-DD)",
    example: "2026-07-01",
    isDate: true,
  },
  {
    key: "dateEnd",
    label: "Date End (YYYY-MM-DD)",
    example: "2026-07-31",
    isDate: true,
  },
  {
    key: "quotationNo",
    label: "Quotation No",
    example: "QT-2607_0001",
    isDate: false,
  },
  {
    key: "quotationDate",
    label: "Quotation Date (YYYY-MM-DD)",
    example: "2026-07-01",
    isDate: true,
  },
  {
    key: "quotationValue",
    label: "Quotation Value",
    example: "15000.00",
    isDate: false,
  },
  { key: "poNo", label: "PO No", example: "3400547681", isDate: false },
  { key: "poValue", label: "PO Value", example: "12500.00", isDate: false },
  {
    key: "poDate",
    label: "PO Date (YYYY-MM-DD)",
    example: "2026-07-05",
    isDate: true,
  },
  {
    key: "jobCompleted",
    label: "Job Completed (Yes/No)",
    example: "No",
    isDate: false,
  },
  {
    key: "tsFromWorker",
    label: "TS From Worker (YYYY-MM-DD)",
    example: "",
    isDate: true,
  },
  { key: "mcsDocStatus", label: "MCS Doc Status", example: "", isDate: false },
  {
    key: "cwcApproval",
    label: "CWC Approval (Yes/No)",
    example: "No",
    isDate: false,
  },
  {
    key: "srfSubmission",
    label: "SRF Submission Status",
    example: "",
    isDate: false,
  },
  {
    key: "invoiceNo",
    label: "Our Invoice No",
    example: "INV-2607_0001",
    isDate: false,
  },
  {
    key: "invoiceDate",
    label: "Invoice Date (YYYY-MM-DD)",
    example: "2026-07-10",
    isDate: true,
  },
  {
    key: "invoiceAmount",
    label: "Invoice Amount",
    example: "12500.00",
    isDate: false,
  },
  {
    key: "scSubmissionDate",
    label: "SC Submission Date (YYYY-MM-DD)",
    example: "",
    isDate: true,
  },
  { key: "cost", label: "Cost", example: "9500.00", isDate: false },
  {
    key: "miscCost",
    label: "Misc Cost Rate (e.g. 0.10 = 10%)",
    example: "0.10",
    isDate: false,
  },
  { key: "erpDate", label: "ERP Date (YYYY-MM-DD)", example: "", isDate: true },
  {
    key: "paymentStatus",
    label: "Payment Status",
    example: "Pending",
    isDate: false,
  },
] as const;

type ParsedRow = { _row: number; _error?: string } & Record<string, string>;

function parseDateCell(v: unknown): string {
  if (v == null || v === "") return "";
  if (v instanceof Date && !isNaN(v.getTime()))
    return v.toISOString().split("T")[0];
  if (typeof v === "number") {
    // Excel serial date, in case cellDates parsing didn't catch it
    const epoch = new Date(Date.UTC(1899, 11, 30));
    const d = new Date(epoch.getTime() + v * 86400000);
    if (!isNaN(d.getTime())) return d.toISOString().split("T")[0];
  }
  const s = String(v).trim();
  const d = new Date(s);
  if (!isNaN(d.getTime()) && /\d{4}/.test(s))
    return d.toISOString().split("T")[0];
  return s;
}

// Source sheets often carry a placeholder like "Auto" in the Quotation No
// column to mean "this will be numbered later". Importing that literally
// leaves the QT field reading "Auto", so those placeholders are dropped
// and the field is imported blank instead.
const QT_PLACEHOLDER = /^(auto|auto\s*gen(erate[d]?)?|auto\s*no\.?|automatic|tbc|tba|n\/?a|-{1,2})$/i;
function cleanQuotationNo(v: string): string {
  const t = v.trim();
  return QT_PLACEHOLDER.test(t) ? "" : t;
}

export function SrfImportDialog({
  parentContractId,
  open,
  onOpenChange,
  onImported,
}: {
  parentContractId: number;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onImported: () => void;
}) {
  const { toast } = useToast();
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [importing, setImporting] = useState(false);
  const [results, setResults] = useState<{
    ok: number;
    failed: { row: number; ref: string; error: string }[];
  } | null>(null);

  function reset() {
    setRows([]);
    setFileName("");
    setResults(null);
  }

  function downloadTemplate() {
    const wb = XLSX.utils.book_new();
    const headers = TEMPLATE_COLUMNS.map((c) => c.label);
    const example = TEMPLATE_COLUMNS.map((c) => c.example);
    const ws = XLSX.utils.aoa_to_sheet([headers, example]);
    ws["!cols"] = headers.map(() => ({ wch: 24 }));
    XLSX.utils.book_append_sheet(wb, ws, "SRF Import");
    XLSX.writeFile(wb, "SRF_Import_Template.xlsx");
  }

  function processFile(file: File) {
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = ev.target?.result;
        const wb = XLSX.read(data, { type: "array", cellDates: true });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const raw: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, {
          defval: "",
        });

        const parsed: ParsedRow[] = raw
          .map((r, i) => {
            const row = { _row: i + 2 } as ParsedRow;
            for (const col of TEMPLATE_COLUMNS) {
              const cell = r[col.label] ?? r[col.label.replace("*", "")] ?? "";
              const text = String(cell ?? "").trim();
              row[col.key] = col.isDate
                ? parseDateCell(cell)
                : col.key === "quotationNo"
                  ? cleanQuotationNo(text)
                  : text;
            }
            // Blank SRF Reference is allowed and no longer implies Cancelled — the row imports as-is.
            return row;
          })
          // Drop fully blank rows (e.g. trailing empty rows in the sheet)
          .filter((r) => TEMPLATE_COLUMNS.some((c) => r[c.key]));

        setRows(parsed);
        setResults(null);
        if (parsed.length === 0) {
          toast({
            title: "No rows found",
            description: "The file was read but no data rows were detected.",
            variant: "destructive",
          });
        }
      } catch {
        toast({
          title: "Couldn't read that file",
          description:
            "Make sure it's a .xlsx file exported from the template.",
          variant: "destructive",
        });
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    processFile(file);
  }

  const [dragOver, setDragOver] = useState(false);
  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      toast({
        title: "Unsupported file type",
        description: "Drop a .xlsx or .xls file exported from the template.",
        variant: "destructive",
      });
      return;
    }
    processFile(file);
  }

  async function runImport() {
    const validRows = rows.filter((r) => !r._error);
    if (validRows.length === 0) return;
    setImporting(true);
    const failed: { row: number; ref: string; error: string }[] = [];
    let ok = 0;
    for (const row of validRows) {
      try {
        await createContract({
          parentContractId,
          runningNumber: row.runningNumber || null,
          srfReference: row.srfReference || null,
          description: row.description || null,
          type: row.type || "Daily Manpower",
          jobType: row.jobType || null,
          section: row.section || null,
          requester: row.requester || null,
          subLocation: row.subLocation || null,
          srfDate: row.srfDate || null,
          dateStart: row.dateStart || null,
          dateEnd: row.dateEnd || null,
          quotationDate: row.quotationDate || null,
          quotationValue: row.quotationValue
            ? Number(row.quotationValue)
            : null,
          poNo: row.poNo || null,
          poValue: row.poValue ? Number(row.poValue) : null,
          poDate: row.poDate || null,
          quotationNo: cleanQuotationNo(row.quotationNo || ""),
          jobCompleted: row.jobCompleted || null,
          tsFromWorker: row.tsFromWorker || null,
          mcsDocStatus: row.mcsDocStatus || null,
          cwcApproval: row.cwcApproval || null,
          srfSubmission: row.srfSubmission || null,
          invoiceNo: row.invoiceNo || null,
          invoiceDate: row.invoiceDate || null,
          invoiceAmount: row.invoiceAmount ? Number(row.invoiceAmount) : null,
          scSubmissionDate: row.scSubmissionDate || null,
          cost: row.cost ? Number(row.cost) : null,
          // Left out entirely when the cell is blank, so the column's 10%
          // default applies; an explicit 0 in the sheet still means 0.
          miscCost:
            String(row.miscCost ?? "").trim() === ""
              ? undefined
              : Number(row.miscCost),
          erpDate: row.erpDate || null,
          paymentStatus: row.paymentStatus || null,
          cancelled: false,
          // Under a Fixed SoR contract the server takes the sheet's invoice
          // as approved and closes the SRF on the invoice date.
          imported: true,
        } as any);
        ok++;
      } catch (err) {
        failed.push({
          row: row._row,
          ref: row.srfReference,
          error: err instanceof Error ? err.message : "Failed to create",
        });
      }
    }
    setImporting(false);
    setResults({ ok, failed });
    if (ok > 0) onImported();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) reset();
      }}
    >
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import SRF Records</DialogTitle>
          <DialogDescription>
            Download the template, fill in your SRFs, then upload it here.
            Plant, Client, Contractor Name, and CTR Number are always inherited
            from this contract, they're not part of the template.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Button
            variant="outline"
            size="sm"
            onClick={downloadTemplate}
            className="gap-2"
          >
            <Download className="w-3.5 h-3.5" /> Download Template
          </Button>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className={`border border-dashed rounded-lg p-5 text-center transition-colors ${dragOver ? "border-primary bg-primary/5" : "border-border"}`}
          >
            <input
              id="srf-import-file"
              type="file"
              accept=".xlsx,.xls"
              onChange={handleFile}
              className="hidden"
            />
            <label
              htmlFor="srf-import-file"
              className="cursor-pointer inline-flex flex-col items-center gap-1.5"
            >
              <Upload className="w-6 h-6 text-muted-foreground" />
              <span className="text-sm text-primary font-medium">
                Drag & drop a file, or click to browse
              </span>
              <span className="text-xs text-muted-foreground">
                {fileName || "Filled-in .xlsx template"}
              </span>
            </label>
          </div>

          {rows.length > 0 && !results && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5" /> {rows.length}{" "}
                  row(s) found
                </span>
                <div className="flex items-center gap-3">
                  {rows.some((r) => r._error) && (
                    <span className="flex items-center gap-1 text-amber-600">
                      <AlertTriangle className="w-3.5 h-3.5" />{" "}
                      {rows.filter((r) => r._error).length} row(s) will be
                      skipped
                    </span>
                  )}
                </div>
              </div>
              <div className="border border-border rounded-lg overflow-hidden max-h-64 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 sticky top-0">
                    <tr>
                      <th className="text-left px-2 py-1.5">Row</th>
                      <th className="text-left px-2 py-1.5">SRF Reference</th>
                      <th className="text-left px-2 py-1.5">Description</th>
                      <th className="text-left px-2 py-1.5">Type</th>
                      <th className="text-left px-2 py-1.5"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr
                        key={r._row}
                        className={`border-t border-border ${r._error ? "bg-red-50" : ""}`}
                      >
                        <td className="px-2 py-1.5 text-muted-foreground">
                          {r._row}
                        </td>
                        <td className="px-2 py-1.5">{r.srfReference || "—"}</td>
                        <td className="px-2 py-1.5 truncate max-w-[160px]">
                          {r.description || "—"}
                        </td>
                        <td className="px-2 py-1.5">{r.type || "—"}</td>
                        <td className="px-2 py-1.5">
                          {r._error ? (
                            <span className="text-red-600 text-[11px]">
                              {r._error}
                            </span>
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {results && (
            <div className="space-y-2">
              <p className="text-sm font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />{" "}
                {results.ok} SRF{results.ok === 1 ? "" : "s"} imported
                successfully
              </p>
              {results.failed.length > 0 && (
                <div className="space-y-1">
                  <p className="text-sm font-medium flex items-center gap-1.5 text-red-600">
                    <XCircle className="w-4 h-4" /> {results.failed.length}{" "}
                    row(s) failed
                  </p>
                  <div className="border border-border rounded-lg overflow-hidden max-h-40 overflow-y-auto text-xs">
                    {results.failed.map((f) => (
                      <div
                        key={f.row}
                        className="px-2 py-1.5 border-t border-border first:border-t-0 flex justify-between gap-2"
                      >
                        <span>
                          Row {f.row} ({f.ref || "no reference"})
                        </span>
                        <span className="text-red-600 text-right">
                          {f.error}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          {!results ? (
            <Button
              onClick={runImport}
              disabled={rows.filter((r) => !r._error).length === 0 || importing}
              className="gap-2"
            >
              {importing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              {importing
                ? "Importing…"
                : `Import ${rows.filter((r) => !r._error).length || ""} SRF${rows.filter((r) => !r._error).length === 1 ? "" : "s"}`}
            </Button>
          ) : (
            <Button variant="outline" onClick={reset}>
              Import Another File
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
