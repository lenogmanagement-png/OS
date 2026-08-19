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
import { createManpower } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";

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

const TEMPLATE_COLUMNS = [
  { key: "name", label: "Name", example: "Ahmad Zaki", isDate: false },
  {
    key: "position",
    label: "Position*",
    example: "Electrical Technician",
    isDate: false,
  },
  // Age is read from this on every render — never imported as its own column,
  // which would go stale the next birthday.
  { key: "nric", label: "NRIC", example: "900101-14-5678", isDate: false },
  {
    key: "attachedTo",
    label: "Attached To",
    example: "Plant 1",
    isDate: false,
  },
  {
    key: "reportingSection",
    label: "Reporting Section",
    example: "Mechanical",
    isDate: false,
  },
  {
    key: "reportingDepartment",
    label: "Reporting Department",
    example: "Operation",
    isDate: false,
  },
  { key: "contractOwner", label: "Contract Owner", example: "", isDate: false },
  {
    key: "contractStartDate",
    label: "Contract Start Date (YYYY-MM-DD)",
    example: "2026-01-01",
    isDate: true,
  },
  {
    key: "contractEndDate",
    label: "Contract End Date (YYYY-MM-DD)",
    example: "2026-12-31",
    isDate: true,
  },
  {
    key: "contractItem",
    label: "Contract Position (SoR)",
    example: "Technician - Monthly",
    isDate: false,
  },
  {
    key: "contractItemRate",
    label: "Contract Item Rate",
    example: "4500.00",
    isDate: false,
  },
  {
    key: "claimMarkup",
    label: "Claim Markup (RM)",
    example: "200.00",
    isDate: false,
  },
  { key: "salary", label: "Basic Salary", example: "2800.00", isDate: false },
  {
    key: "basicCosting",
    label: "Cost Mark Up (e.g. 0.10 = 10%)",
    example: "0.15",
    isDate: false,
  },
  {
    key: "status",
    label: "Status (Active/Inactive)",
    example: "Active",
    isDate: false,
  },
] as const;

type ParsedRow = { _row: number; _error?: string } & Record<string, string>;

export function ManpowerImportDialog({
  contractId,
  open,
  onOpenChange,
  onImported,
}: {
  contractId: number;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onImported: () => void;
}) {
  const { toast } = useToast();
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [importing, setImporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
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
    XLSX.utils.book_append_sheet(wb, ws, "Manpower Import");
    XLSX.writeFile(wb, "Active_Manpower_Import_Template.xlsx");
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
              row[col.key] = col.isDate
                ? parseDateCell(cell)
                : String(cell ?? "").trim();
            }
            if (!row.position) row._error = "Position is required";
            return row;
          })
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
        const salaryNum = row.salary ? Number(row.salary) : null;
        const basicCostingNum = row.basicCosting
          ? Number(row.basicCosting)
          : null;
        const itemRateNum = row.contractItemRate
          ? Number(row.contractItemRate)
          : null;
        const claimMarkupNum = row.claimMarkup ? Number(row.claimMarkup) : null;
        const claimRate =
          itemRateNum != null || claimMarkupNum != null
            ? (itemRateNum ?? 0) + (claimMarkupNum ?? 0)
            : null;
        const totalCost =
          salaryNum != null && basicCostingNum != null
            ? salaryNum * (basicCostingNum + 1)
            : null;
        const profitMargin =
          claimRate != null && totalCost != null ? claimRate - totalCost : null;
        await createManpower(contractId, {
          name: row.name || null,
          // Parsed from the template's NRIC column — the table's Age is read
          // from this, so dropping it here left both cells blank on import.
          nric: row.nric || null,
          position: row.position,
          attachedTo: row.attachedTo || null,
          reportingSection: row.reportingSection || null,
          reportingDepartment: row.reportingDepartment || null,
          contractOwner: row.contractOwner || null,
          contractStartDate: row.contractStartDate || null,
          contractEndDate: row.contractEndDate || null,
          contractItem: row.contractItem || null,
          contractItemRate: itemRateNum,
          claimMarkup: claimMarkupNum,
          salary: salaryNum,
          basicCosting: basicCostingNum,
          profitMargin,
          status: row.status || "Active",
        } as any);
        ok++;
      } catch (err) {
        failed.push({
          row: row._row,
          ref: row.position,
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
          <DialogTitle>Import Active Manpower</DialogTitle>
          <DialogDescription>
            Download the template, fill in your manpower list, then upload it
            here. Total Monthly Cost and Profit Margin are calculated
            automatically from Item Rate, Salary, and Basic Costing, they're not
            part of the template.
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
              id="manpower-import-file"
              type="file"
              accept=".xlsx,.xls"
              onChange={handleFile}
              className="hidden"
            />
            <label
              htmlFor="manpower-import-file"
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
                {rows.some((r) => r._error) && (
                  <span className="flex items-center gap-1 text-amber-600">
                    <AlertTriangle className="w-3.5 h-3.5" />{" "}
                    {rows.filter((r) => r._error).length} row(s) will be skipped
                  </span>
                )}
              </div>
              <div className="border border-border rounded-lg overflow-hidden max-h-64 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 sticky top-0">
                    <tr>
                      <th className="text-left px-2 py-1.5">Row</th>
                      <th className="text-left px-2 py-1.5">Position</th>
                      <th className="text-left px-2 py-1.5">NRIC</th>
                      <th className="text-left px-2 py-1.5">
                        Reporting Section
                      </th>
                      <th className="text-left px-2 py-1.5">Item Rate</th>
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
                        <td className="px-2 py-1.5">{r.position || "—"}</td>
                        <td className="px-2 py-1.5">{r.nric || "—"}</td>
                        <td className="px-2 py-1.5">
                          {r.reportingSection || "—"}
                        </td>
                        <td className="px-2 py-1.5">
                          {r.contractItemRate || "—"}
                        </td>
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
                {results.ok} manpower record{results.ok === 1 ? "" : "s"}{" "}
                imported successfully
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
                          Row {f.row} ({f.ref || "no position"})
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
                : `Import ${rows.filter((r) => !r._error).length || ""} Record${rows.filter((r) => !r._error).length === 1 ? "" : "s"}`}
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
