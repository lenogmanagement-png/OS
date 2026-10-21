import * as XLSX from "xlsx";
import { SAMUR_HOUR_SOURCES, samurRateUnit } from "@workspace/db/samur-claims";

interface RateRow {
  itemDescription: string;
  [key: string]: unknown;
}
interface RateLine {
  label: string;
  itemCode?: string | null;
  rate?: number | string | null;
  unit?: string | null;
  mcsHourType?: string | null;
}

type Column = { key: string; label: string; money?: boolean };
const fixedColumns: Column[] = [
  { key: "itemDescription", label: "Item Description" },
  { key: "hourlyNormal", label: "Hourly Normal (RM)", money: true },
  { key: "hourlyNormalCode", label: "Hourly Normal Code" },
  { key: "dailyNormal", label: "Daily Normal (RM)", money: true },
  { key: "dailyNormalCode", label: "Daily Normal Code" },
  { key: "monthlyRate", label: "Monthly Rate (RM)", money: true },
  { key: "monthlyRateCode", label: "Monthly Rate Code" },
  { key: "otHourlyNormal", label: "OT Hourly Normal (RM)", money: true },
  { key: "otHourlyNormalCode", label: "OT Hourly Normal Code" },
  { key: "otHourlySunday", label: "OT Hourly Sunday/PH (RM)", money: true },
  { key: "otHourlySundayCode", label: "OT Hourly Sunday/PH Code" },
];
const supportColumns: Column[] = [
  { key: "itemDescription", label: "Position" },
  { key: "salaryRange", label: "Salary Range (RM)" },
  { key: "basicSalaryRate", label: "Basic Salary Rate (RM)", money: true },
  { key: "basicSalaryCode", label: "Basic Salary Code" },
  {
    key: "managementFeeRate",
    label: "Monthly Management Fee Rate (RM)",
    money: true,
  },
  { key: "managementFeeCode", label: "Monthly Management Fee Code" },
  {
    key: "statutoryContributionRate",
    label: "Statutory Contribution Rate (RM)",
    money: true,
  },
  { key: "statutoryContributionCode", label: "Statutory Contribution Code" },
  { key: "normalOtRate", label: "Normal OT Hours Rate (RM)", money: true },
  { key: "normalOtCode", label: "Normal OT Hours Code" },
  { key: "sunPhOtRate", label: "Sun/PH OT Hours Rate (RM)", money: true },
  { key: "sunPhOtCode", label: "Sun/PH OT Hours Code" },
  {
    key: "trainingAllocationRate",
    label: "Monthly Training Allocation Rate (RM)",
    money: true,
  },
  { key: "trainingAllocationCode", label: "Monthly Training Allocation Code" },
];

const money = (value: unknown): number | null =>
  value == null || value === "" || !Number.isFinite(Number(value))
    ? null
    : Number(value);
const rm = (value: unknown) =>
  `RM ${Number(value).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Export the complete saved schedule, including lines in collapsed positions. */
export function buildSorWorkbook(sorType: string, data: RateRow[]) {
  let columns: Column[];
  let rows: Record<string, unknown>[];
  if (sorType === "Direct SoR" || sorType === "Samur SOR") {
    const samur = sorType === "Samur SOR";
    columns = [
      { key: "itemDescription", label: "Position" },
      { key: "label", label: "Label" },
      { key: "itemCode", label: "Code" },
      { key: "rate", label: "Rate (RM)", money: true },
      { key: "unit", label: "Unit" },
      ...(samur ? [{ key: "mcsHoursSource", label: "MCS Hours Source" }] : []),
    ];
    rows = data.flatMap((item) => {
      const lines = (item.lines ?? []) as RateLine[];
      if (lines.length === 0)
        return [{ itemDescription: item.itemDescription }];
      return lines.map((line) => ({
        itemDescription: item.itemDescription,
        ...line,
        unit: samur ? samurRateUnit(line.mcsHourType) : line.unit,
        mcsHoursSource:
          SAMUR_HOUR_SOURCES.find((source) => source.value === line.mcsHourType)
            ?.label ?? "Not assigned",
      }));
    });
  } else if (sorType === "Support Services SoR") {
    columns = supportColumns;
    rows = data.map((row) => ({
      ...row,
      salaryRange:
        row.salaryRangeFrom != null && row.salaryRangeTo != null
          ? `${rm(row.salaryRangeFrom)} - ${rm(row.salaryRangeTo)}`
          : "",
    }));
  } else {
    columns = fixedColumns;
    rows = data;
  }

  const sheet = XLSX.utils.aoa_to_sheet([
    columns.map((column) => column.label),
    ...rows.map((row) =>
      columns.map((column) =>
        column.money ? money(row[column.key]) : String(row[column.key] ?? ""),
      ),
    ),
  ]);
  sheet["!cols"] = columns.map((column) => ({
    wch:
      column.key === "salaryRange"
        ? 34
        : Math.min(42, Math.max(22, column.label.length + 2)),
  }));
  sheet["!autofilter"] = { ref: sheet["!ref"]! };
  for (let row = 1; row <= rows.length; row++) {
    columns.forEach((column, col) => {
      const cell = sheet[XLSX.utils.encode_cell({ r: row, c: col })];
      if (column.money && cell?.t === "n") cell.z = "#,##0.00";
    });
  }
  const workbook = XLSX.utils.book_new();
  workbook.Props = { Title: `${sorType} Schedule of Rate` };
  XLSX.utils.book_append_sheet(workbook, sheet, "Schedule of Rate");
  return workbook;
}

export function exportSor(
  sorType: string,
  contractId: number,
  data: RateRow[],
) {
  const workbook = buildSorWorkbook(sorType, data);
  const type = sorType.replace(/[^a-zA-Z0-9]+/g, "_");
  XLSX.writeFile(
    workbook,
    `Schedule_of_Rate_${type}_${contractId}_${new Date().toISOString().slice(0, 10)}.xlsx`,
  );
}
