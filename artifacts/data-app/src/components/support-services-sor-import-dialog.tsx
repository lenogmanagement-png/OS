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
import { useToast } from "@/hooks/use-toast";

const TEMPLATE_COLUMNS = [
  {
    key: "itemDescription",
    label: "Position*",
    example: "Site Supervisor",
  },
  { key: "basicSalaryRate", label: "Basic Salary Rate", example: "1.00" },
  { key: "basicSalaryCode", label: "Basic Salary Code", example: "4503201" },
  {
    key: "managementFeeRate",
    label: "Monthly Management Fee Rate",
    example: "500.00",
  },
  {
    key: "managementFeeCode",
    label: "Monthly Management Fee Code",
    example: "4503202",
  },
  {
    key: "statutoryContributionRate",
    label: "Statutory Contribution Rate",
    example: "1.00",
  },
  {
    key: "statutoryContributionCode",
    label: "Statutory Contribution Code",
    example: "4503203",
  },
  { key: "normalOtRate", label: "Normal OT Hours Rate", example: "15.00" },
  { key: "normalOtCode", label: "Normal OT Hours Code", example: "4503204" },
  { key: "sunPhOtRate", label: "Sun/PH OT Hours Rate", example: "22.50" },
  { key: "sunPhOtCode", label: "Sun/PH OT Hours Code", example: "4503205" },
  {
    key: "trainingAllocationRate",
    label: "Monthly Training Allocation Rate",
    example: "100.00",
  },
  {
    key: "trainingAllocationCode",
    label: "Monthly Training Allocation Code",
    example: "4503206",
  },
] as const;

type ParsedRow = { _row: number; _error?: string } & Record<string, string>;

export function SupportServicesSorImportDialog({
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
    ws["!cols"] = headers.map(() => ({ wch: 26 }));
    XLSX.utils.book_append_sheet(wb, ws, "Support Services SoR Import");
    XLSX.writeFile(wb, "Support_Services_SoR_Import_Template.xlsx");
  }

  function processFile(file: File) {
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = ev.target?.result;
        const wb = XLSX.read(data, { type: "array" });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const raw: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, {
          defval: "",
        });

        const parsed: ParsedRow[] = raw
          .map((r, i) => {
            const row = { _row: i + 2 } as ParsedRow;
            for (const col of TEMPLATE_COLUMNS) {
              const cell = r[col.label] ?? r[col.label.replace("*", "")] ?? "";
              row[col.key] = String(cell ?? "").trim();
            }
            if (!row.itemDescription) row._error = "Position is required";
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
        const res = await fetch(
          `/api/contracts/${contractId}/support-services-sor`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              itemDescription: row.itemDescription,
              basicSalaryRate: row.basicSalaryRate
                ? Number(row.basicSalaryRate)
                : null,
              basicSalaryCode: row.basicSalaryCode || null,
              managementFeeRate: row.managementFeeRate
                ? Number(row.managementFeeRate)
                : null,
              managementFeeCode: row.managementFeeCode || null,
              statutoryContributionRate: row.statutoryContributionRate
                ? Number(row.statutoryContributionRate)
                : null,
              statutoryContributionCode: row.statutoryContributionCode || null,
              normalOtRate: row.normalOtRate ? Number(row.normalOtRate) : null,
              normalOtCode: row.normalOtCode || null,
              sunPhOtRate: row.sunPhOtRate ? Number(row.sunPhOtRate) : null,
              sunPhOtCode: row.sunPhOtCode || null,
              trainingAllocationRate: row.trainingAllocationRate
                ? Number(row.trainingAllocationRate)
                : null,
              trainingAllocationCode: row.trainingAllocationCode || null,
            }),
          },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.error || "Failed to create");
        }
        ok++;
      } catch (err) {
        failed.push({
          row: row._row,
          ref: row.itemDescription,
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
          <DialogTitle>Import Support Services Schedule of Rate</DialogTitle>
          <DialogDescription>
            Download the template, fill in your rates, then upload it here.
            Basic Salary and Statutory Contribution rates are normally set to
            1.00 — the quotation multiplies these by the specific person's
            actual figures.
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
              id="support-services-sor-import-file"
              type="file"
              accept=".xlsx,.xls"
              onChange={handleFile}
              className="hidden"
            />
            <label
              htmlFor="support-services-sor-import-file"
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
                      <th className="text-left px-2 py-1.5">
                        Basic Salary Rate
                      </th>
                      <th className="text-left px-2 py-1.5">Statutory Rate</th>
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
                        <td className="px-2 py-1.5">
                          {r.itemDescription || "—"}
                        </td>
                        <td className="px-2 py-1.5">
                          {r.basicSalaryRate || "—"}
                        </td>
                        <td className="px-2 py-1.5">
                          {r.statutoryContributionRate || "—"}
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
                {results.ok} rate{results.ok === 1 ? "" : "s"} imported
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
                          Row {f.row} ({f.ref || "no description"})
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
                : `Import ${rows.filter((r) => !r._error).length || ""} Rate${rows.filter((r) => !r._error).length === 1 ? "" : "s"}`}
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
