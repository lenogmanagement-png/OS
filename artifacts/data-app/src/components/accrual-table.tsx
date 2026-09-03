import { useState, useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { updateContract } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import {
  detectCurrentStage,
  isJobCompleted,
  TOTAL_STAGES,
} from "@/lib/srf-stages";

type AccrualRow = {
  id: number;
  runningNumber: string | null;
  plant: string | null;
  ctrNumber: string | null;
  poNo: string | null;
  poDate: string | null;
  poValue: number | null;
  /** Stage 6's pre-submission PO — what the SRF is actually billed against. */
  actualPoAmount: number | null;
  srfReference: string | null;
  srfDate: string | null;
  description: string | null;
  invoiceDate: string | null;
  invoiceAmount: number | null;
  invoiceStatus: string | null;
  jobCompleted: string | null;
  srfSubmission: string | null;
  paymentStatus: string | null;
  accrualRemark: string | null;
  [key: string]: unknown;
};

const money = (n: number | null | undefined) =>
  n == null
    ? "—"
    : Number(n).toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

/**
 * The report's order: by the No. column, ascending, starting at 1.
 *
 * Running numbers are text because a partial claim appends a decimal suffix —
 * "176", then "176.1", "176.2" — so a plain string sort would put "10" before
 * "9" and "176.10" before "176.2". Compared as numbers, with anything
 * unnumbered kept together at the end rather than sorted into the middle.
 */
function byRunningNumber(a: AccrualRow, b: AccrualRow): number {
  const na = Number(a.runningNumber);
  const nb = Number(b.runningNumber);
  const aOk = a.runningNumber != null && a.runningNumber !== "" && Number.isFinite(na);
  const bOk = b.runningNumber != null && b.runningNumber !== "" && Number.isFinite(nb);
  if (aOk && bOk) return na - nb;
  if (aOk) return -1;
  if (bOk) return 1;
  return String(a.runningNumber ?? "").localeCompare(
    String(b.runningNumber ?? ""),
  );
}

function yearOf(row: AccrualRow): string {
  const d = row.srfDate || row.poDate;
  if (!d) return "";
  const y = new Date(d as string).getFullYear();
  return Number.isFinite(y) ? String(y) : "";
}

// "Ongoing": PO received, invoice not out yet. "Completed": job finished
// AND the invoice is out. Only these two states, per spec — anything that
// doesn't meet "Completed" falls back to "Ongoing", including SRFs with no
// PO yet, rather than introducing a third state.
function poStatusOf(row: AccrualRow): "Ongoing" | "Completed" {
  const invoiceOut = !!row.invoiceDate;
  // "Job finished" is the shared rule, not the Job Completed flag alone —
  // a submitted SRF is a finished job (see isJobCompleted).
  const completed = isJobCompleted(row) && invoiceOut;
  return completed ? "Completed" : "Ongoing";
}

// Even split across every stage, current stage / total stages — e.g.
// stage 2 of 7 ≈ 29%. Needs sorType merged in from the parent since the
// SRF's own row doesn't carry it (see the same note in contract-form.tsx).
function jobPercentOf(
  row: AccrualRow,
  sorType: string | null | undefined,
): number {
  const stage = detectCurrentStage({ ...(row as any), sorType });
  return Math.round((stage / TOTAL_STAGES) * 100);
}

async function exportXlsx(
  rows: AccrualRow[],
  sorType: string | null | undefined,
  ctrNumber: string,
) {
  // Dynamically imported so the ~1MB exceljs bundle only loads when
  // someone actually clicks Export, not on every page load.
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Accrual");

  const columns = [
    { header: "No", width: 8 },
    { header: "Plant", width: 8 },
    { header: "Year", width: 8 },
    { header: "Contract No", width: 16 },
    { header: "PO Number", width: 14 },
    { header: "Date PO", width: 12 },
    { header: "SRF No", width: 12 },
    { header: "Description of Work", width: 50 },
    { header: "PO Value", width: 14 },
    { header: "Actual PO", width: 14 },
    { header: "VO", width: 14 },
    { header: "PO Status", width: 12 },
    { header: "Invoice Status", width: 14 },
    { header: "Job %", width: 10 },
    { header: "Remark", width: 24 },
  ];
  sheet.columns = columns.map((c) => ({ width: c.width }));

  const thin = { style: "thin" as const, color: { argb: "FF000000" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const headerFill: any = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFF2F2F2" },
  };

  // Row 1 + 2: every column's title is centered and merged vertically
  // across both header rows, except VO, which gets "VO" on row 1 and
  // "(RM)" on row 2 — the one column in the reference layout with a
  // two-line header.
  const voColIndex = columns.findIndex((c) => c.header === "VO") + 1;
  columns.forEach((c, i) => {
    const colLetter = sheet.getColumn(i + 1).letter;
    const cell1 = sheet.getCell(`${colLetter}1`);
    cell1.font = { bold: true };
    cell1.alignment = {
      vertical: "middle",
      horizontal: "center",
      wrapText: true,
    };
    cell1.fill = headerFill;
    cell1.border = border;
    const cell2 = sheet.getCell(`${colLetter}2`);
    cell2.fill = headerFill;
    cell2.border = border;
    if (i + 1 === voColIndex) {
      cell1.value = "VO";
      cell2.value = "(RM)";
      cell2.font = { bold: true };
      cell2.alignment = { vertical: "middle", horizontal: "center" };
    } else {
      cell1.value = c.header;
      sheet.mergeCells(`${colLetter}1:${colLetter}2`);
    }
  });

  const rmFormat = '"RM "#,##0.00;[Red]"-RM "#,##0.00';
  // Money columns arrive as numeric strings from the API. Excel would store a
  // string as text and ignore the RM format, so they are coerced here.
  const amount = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  for (const r of rows) {
    const vo = amount(r.poValue) - amount(r.invoiceAmount);
    const row = sheet.addRow([
      r.runningNumber ?? "",
      r.plant ?? "",
      yearOf(r),
      r.ctrNumber ?? "",
      r.poNo ?? "",
      r.poDate ?? "",
      r.srfReference ?? "",
      r.description ?? "",
      amount(r.poValue),
      amount(r.actualPoAmount),
      vo,
      poStatusOf(r),
      r.invoiceStatus ?? "",
      jobPercentOf(r, sorType) / 100,
      r.accrualRemark ?? "",
    ]);
    row.eachCell((cell, colNumber) => {
      cell.border = border;
      if ([9, 10, 11].includes(colNumber)) {
        cell.numFmt = rmFormat;
        cell.alignment = { horizontal: "right" };
      }
      if (colNumber === 14) {
        cell.numFmt = "0%";
        cell.alignment = { horizontal: "right" };
      }
    });
  }

  // Filter dropdowns on the header row actually used for filtering (row 2,
  // since row 1 is merged/blank for most columns).
  sheet.autoFilter = {
    from: { row: 2, column: 1 },
    to: { row: 2, column: columns.length },
  };
  sheet.views = [{ state: "frozen", ySplit: 2 }];

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Accrual - ${ctrNumber || "contract"}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

function RemarkCell({ row }: { row: AccrualRow }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [value, setValue] = useState(row.accrualRemark ?? "");

  const mutation = useMutation({
    mutationFn: (v: string) =>
      updateContract(row.id, { accrualRemark: v } as any),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to save remark",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  return (
    <input
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        if (value !== (row.accrualRemark ?? "")) mutation.mutate(value);
      }}
      disabled={mutation.isPending}
      placeholder="—"
      className="w-full min-w-[140px] px-2 py-1 bg-transparent outline-none text-xs hover:bg-muted/40 focus:bg-yellow-50 rounded"
    />
  );
}

export function AccrualTable({
  records,
  sorType,
  ctrNumber,
}: {
  records: AccrualRow[];
  sorType: string | null | undefined;
  ctrNumber: string;
}) {
  const { toast } = useToast();
  const [exporting, setExporting] = useState(false);

  // Accrual only tracks what's still outstanding — once payment is fully
  // received there's nothing left to accrue, so it drops off this report
  // entirely rather than sticking around with a "Completed" badge.
  // Sorted here rather than in each consumer, so the export writes the rows
  // in the order the table shows them.
  const accrualRecords = useMemo(
    () =>
      records
        .filter((r) => r.paymentStatus !== "Received Payment")
        .sort(byRunningNumber),
    [records],
  );

  async function handleExport() {
    setExporting(true);
    try {
      await exportXlsx(accrualRecords, sorType, ctrNumber);
    } catch (err) {
      toast({
        title: "Failed to export",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">Accrual</h3>
          <p className="text-xs text-muted-foreground">
            Every column here comes straight from the SRF List and can't be
            edited here — only Remark is free text.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={handleExport}
          disabled={exporting}
        >
          {exporting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          {exporting ? "Exporting…" : "Export to Excel"}
        </Button>
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-muted/50">
            <tr>
              <th className="text-left px-2 py-2 font-medium text-muted-foreground">
                No.
              </th>
              <th className="text-left px-2 py-2 font-medium text-muted-foreground">
                Plant
              </th>
              <th className="text-left px-2 py-2 font-medium text-muted-foreground">
                Year
              </th>
              <th className="text-left px-2 py-2 font-medium text-muted-foreground">
                Contract No.
              </th>
              <th className="text-left px-2 py-2 font-medium text-muted-foreground">
                PO No.
              </th>
              <th className="text-left px-2 py-2 font-medium text-muted-foreground">
                PO Date
              </th>
              <th className="text-left px-2 py-2 font-medium text-muted-foreground">
                SRF Reference
              </th>
              <th className="text-left px-2 py-2 font-medium text-muted-foreground">
                Description of Work
              </th>
              <th className="text-right px-2 py-2 font-medium text-muted-foreground">
                PO Value
              </th>
              <th className="text-right px-2 py-2 font-medium text-muted-foreground">
                Actual PO
              </th>
              <th className="text-right px-2 py-2 font-medium text-muted-foreground">
                VO
              </th>
              <th className="text-left px-2 py-2 font-medium text-muted-foreground">
                PO Status
              </th>
              <th className="text-left px-2 py-2 font-medium text-muted-foreground">
                Invoice Status
              </th>
              <th className="text-right px-2 py-2 font-medium text-muted-foreground">
                Job %
              </th>
              <th className="text-left px-2 py-2 font-medium text-muted-foreground">
                Remark
              </th>
            </tr>
          </thead>
          <tbody>
            {accrualRecords.length === 0 && (
              <tr>
                <td
                  colSpan={15}
                  className="text-center py-8 text-muted-foreground"
                >
                  No SRF records yet.
                </td>
              </tr>
            )}
            {accrualRecords.map((r) => {
              const vo = Number(r.poValue ?? 0) - Number(r.invoiceAmount ?? 0);
              const status = poStatusOf(r);
              return (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-2 py-1.5">{r.runningNumber || "—"}</td>
                  <td className="px-2 py-1.5">{r.plant || "—"}</td>
                  <td className="px-2 py-1.5">{yearOf(r)}</td>
                  <td className="px-2 py-1.5">{r.ctrNumber || "—"}</td>
                  <td className="px-2 py-1.5">{r.poNo || "—"}</td>
                  <td className="px-2 py-1.5">{r.poDate || "—"}</td>
                  <td className="px-2 py-1.5">{r.srfReference || "—"}</td>
                  <td
                    className="px-2 py-1.5 max-w-[220px] truncate"
                    title={r.description ?? ""}
                  >
                    {r.description || "—"}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {money(r.poValue)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {money(r.actualPoAmount)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {money(vo)}
                  </td>
                  <td className="px-2 py-1.5">
                    <Badge
                      variant={status === "Completed" ? "default" : "secondary"}
                    >
                      {status}
                    </Badge>
                  </td>
                  <td className="px-2 py-1.5">{r.invoiceStatus || "—"}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {jobPercentOf(r, sorType)}%
                  </td>
                  <td className="p-0">
                    <RemarkCell row={r} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
