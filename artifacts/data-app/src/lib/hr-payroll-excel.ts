/**
 * Payroll Summary → Import from Excel.
 *
 * The PDF import has to ask a vision model which number is which. A payroll
 * workbook already says so in its header row, so this reads it directly, in
 * the browser, with no AI and no upload: the rows it produces are the same
 * shape the OCR returns (`PayrollOcrRow`) and go through the same server-side
 * match and the same review screen, so nothing is saved until a human
 * confirms it.
 *
 * Columns are found by their HEADER TEXT, never by position, so a sheet with
 * an extra column or a different order still reads correctly. Only the fields
 * Payroll Summary stores are read. Columns the system has no field for (CP38,
 * Zakat, SKBBK, Employer PCB…) are listed back to the person as "not read"
 * rather than dropped silently, and derived columns (Adjusted Gross, Nett,
 * Total Cost) are used only to cross-check the app's own arithmetic.
 */
import * as XLSX from "xlsx";
import {
  MONTH_NAMES,
  payrollTotals,
  round2,
  type PayrollAdjustment,
  type PayrollMoneyField,
  type PayrollOcrRow,
} from "./hr-payroll-api";

/** What a sheet column turned into. */
type ColumnRole =
  | { kind: "name" }
  | { kind: "empCode" }
  | { kind: "nric" }
  | { kind: "money"; field: PayrollMoneyField }
  /** Signed: a negative is a deduction, a positive an addition. */
  | { kind: "adjustment" }
  /** Always an earning ("Allowance", "Bonus"…), kept under its own label. */
  | { kind: "addition" }
  | { kind: "checkGross" }
  | { kind: "checkTotal" }
  /** Known, deliberately not read: the system has no field for it. */
  | { kind: "skip"; reason: string }
  /** Row numbers and similar: not money, not worth mentioning. */
  | { kind: "silent" };

/** Lower-case, punctuation to spaces, single-spaced — "EPF (Employee)" → "epf employee". */
export function headerKey(raw: unknown): string {
  return String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const EMPLOYER = /\b(employer|emplyr|er|majikan)\b/;
const EMPLOYEE = /\b(employee|emp|ee|pekerja|staff)\b/;

/**
 * The role of one header, or null for a column nobody recognised. Order
 * matters: the more specific patterns are tried first, so "Total Cost (Excl.
 * HRDF)" is caught before the bare "hrdf" rule could claim it.
 */
export function roleOf(header: string): ColumnRole | null {
  const h = headerKey(header);
  if (!h) return null;

  if (/^(no\.?|bil\.?|s\/?n|#|item)$/.test(h)) return { kind: "silent" };

  // Derived totals — cross-checks only, never stored.
  if (/total cost/.test(h)) {
    if (/excl/.test(h)) return { kind: "skip", reason: "derived total" };
    return { kind: "checkTotal" };
  }
  if (/\b(nett?|net pay|take home|gaji bersih)\b/.test(h))
    return { kind: "skip", reason: "derived total" };
  if (/\bgross\b/.test(h)) return { kind: "checkGross" };

  // Identity.
  if (/\b(emp(loyee)?|staff|worker) ?(code|no|number|id)\b/.test(h) || h === "code")
    return { kind: "empCode" };
  if (/\b(nric|ic|mykad|i c)\b/.test(h) && !/\bpcb\b/.test(h)) return { kind: "nric" };
  if (/\bname\b|^nama\b/.test(h)) return { kind: "name" };

  // Earnings.
  if (/^basic\b|basic (salary|pay|wage)|gaji pokok/.test(h))
    return { kind: "money", field: "basicSalary" };
  if (/\b(o ?t|overtime)\b/.test(h)) {
    if (/1\.5|normal|nrm|biasa/.test(h)) return { kind: "money", field: "otNormal" };
    if (/2\.0|\b2\b|3\.0|\b3\b|sun|rest|ph|public|holiday|cuti/.test(h))
      return { kind: "money", field: "otSunPh" };
    return null;
  }

  // Statutory — each must say which side it is, because EPF, SOCSO and EIS
  // appear twice and guessing the side puts the money in the wrong column.
  const side = EMPLOYER.test(h) ? "er" : EMPLOYEE.test(h) ? "ee" : null;
  if (/\b(epf|kwsp)\b/.test(h)) {
    if (side === "er") return { kind: "money", field: "emplyrEpf" };
    if (side === "ee") return { kind: "money", field: "empEpf" };
    return null;
  }
  if (/\b(socso|perkeso)\b/.test(h)) {
    if (side === "er") return { kind: "money", field: "emplyrSocso" };
    if (side === "ee") return { kind: "money", field: "empSocso" };
    return null;
  }
  if (/\b(eis|sip)\b/.test(h)) {
    if (side === "er") return { kind: "money", field: "emplyrEis" };
    if (side === "ee") return { kind: "money", field: "empEis" };
    return null;
  }
  if (/\b(pcb|mtd)\b/.test(h)) {
    if (side === "er") return { kind: "skip", reason: "no field in Payroll Summary" };
    return { kind: "money", field: "pcb" };
  }
  if (/\bhrdf\b|hrd levy|\bhrd corp\b/.test(h)) return { kind: "money", field: "hrdf" };

  // Statutory deductions from the worker's nett that Payroll Summary keeps no
  // field for. They do not touch Total Cost.
  if (/\b(cp ?38|zakat|skbbk|ptptn|tabung haji)\b/.test(h))
    return { kind: "skip", reason: "no field in Payroll Summary" };

  // Other money that moves gross (and so Total Cost).
  if (/deduction|recovery|adjustment|potongan/.test(h)) return { kind: "adjustment" };
  if (/allowance|elaun|bonus|incentive|claim|arrears|commission/.test(h))
    return { kind: "addition" };

  return null;
}

/** "1,234.50", "RM 1,234.50", "(120.00)", "-", "" → number. */
export function cellNumber(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v !== "string") return 0;
  const s = v.trim();
  if (!s || /^[-–—]$/.test(s)) return 0;
  const negative = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/^rm\s*/i, ""));
  const n = Number(s.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n)) return 0;
  return negative ? -n : n;
}

/** Month and year from text such as "November 2026" or "Nov-26". */
export function periodFromText(text: string): { month: number; year: number } | null {
  const t = text.toLowerCase();
  for (let i = 0; i < 12; i++) {
    const full = MONTH_NAMES[i]!.toLowerCase();
    const short = full.slice(0, 3);
    const re = new RegExp(`\\b(?:${full}|${short})\\b[\\s_.\\-']*(20\\d{2}|\\d{2})\\b`);
    const m = t.match(re);
    if (m) {
      const y = Number(m[1]);
      return { month: i + 1, year: y < 100 ? 2000 + y : y };
    }
  }
  return null;
}

export interface ExcelRowCheck {
  /** The sheet's own Total Cost for the row, when it has that column. */
  sheetTotal: number | null;
  sheetGross: number | null;
  /** The app's Total Cost from the figures it read. */
  appTotal: number;
  appGross: number;
  /** True when the sheet printed a total and the app's differs by a cent or more. */
  totalMismatch: boolean;
  /** Spreadsheet row number (1-based), for pointing the person at it. */
  sheetRow: number;
}

export interface ExcelPayrollRead {
  sheetName: string;
  rows: PayrollOcrRow[];
  /** Same order and length as `rows`. */
  checks: ExcelRowCheck[];
  documentMonth: number | null;
  documentYear: number | null;
  /** Header → field, for the review screen's "columns read" line. */
  mapped: { header: string; target: string }[];
  /** Headers deliberately left alone, with why. */
  skipped: { header: string; reason: string }[];
  /** Headers nobody recognised. Shown so nothing is lost silently. */
  unknown: string[];
  /** Totals/subtotal lines left out. */
  totalRowsSkipped: number;
}

const FIELD_TARGET: Record<PayrollMoneyField, string> = {
  basicSalary: "Basic Salary",
  otNormal: "OT Normal",
  otSunPh: "OT Sun/PH",
  empEpf: "EPF (employee)",
  empSocso: "SOCSO (employee)",
  empEis: "EIS (employee)",
  pcb: "PCB",
  emplyrEpf: "EPF (employer)",
  emplyrSocso: "SOCSO (employer)",
  emplyrEis: "EIS (employer)",
  hrdf: "HRDF",
};

const HEADER_SCAN_ROWS = 25;
const MAX_ROWS = 2000;

/**
 * Read a payroll workbook. Throws with a message the person can act on when
 * no sheet has a recognisable header row.
 */
export function readPayrollWorkbook(data: ArrayBuffer, fileName: string): ExcelPayrollRead {
  const wb = XLSX.read(data, { type: "array" });

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: true,
      defval: null,
      blankrows: false,
    });

    // The header row is the first one naming both a worker and a basic salary.
    let headerAt = -1;
    let roles: (ColumnRole | null)[] = [];
    for (let r = 0; r < Math.min(grid.length, HEADER_SCAN_ROWS); r++) {
      const cells = (grid[r] ?? []).map((c) => String(c ?? ""));
      const rr = cells.map(roleOf);
      const hasName = rr.some((x) => x?.kind === "name");
      const hasBasic = rr.some((x) => x?.kind === "money" && x.field === "basicSalary");
      if (hasName && hasBasic) {
        headerAt = r;
        roles = rr;
        break;
      }
    }
    if (headerAt < 0) continue;

    const headers = (grid[headerAt] ?? []).map((c) => String(c ?? "").trim());

    // One column per identity role; the first wins and any repeat is reported.
    const seenIdentity = new Set<string>();
    const mapped: ExcelPayrollRead["mapped"] = [];
    const skipped: ExcelPayrollRead["skipped"] = [];
    const unknown: string[] = [];
    roles = roles.map((role, i) => {
      const header = headers[i] ?? "";
      if (!header) return null;
      if (role === null) {
        unknown.push(header);
        return null;
      }
      if (role.kind === "name" || role.kind === "empCode" || role.kind === "nric") {
        if (seenIdentity.has(role.kind)) {
          skipped.push({ header, reason: "second column of the same kind" });
          return null;
        }
        seenIdentity.add(role.kind);
      }
      if (role.kind === "money") mapped.push({ header, target: FIELD_TARGET[role.field] });
      else if (role.kind === "adjustment")
        mapped.push({ header, target: "Deduction (negative) / Addition (positive)" });
      else if (role.kind === "addition") mapped.push({ header, target: "Addition" });
      else if (role.kind === "name") mapped.push({ header, target: "Worker name" });
      else if (role.kind === "empCode") mapped.push({ header, target: "Emp Code" });
      else if (role.kind === "nric") mapped.push({ header, target: "IC number" });
      else if (role.kind === "checkTotal" || role.kind === "checkGross")
        skipped.push({ header, reason: "used to cross-check only" });
      else if (role.kind === "skip") skipped.push({ header, reason: role.reason });
      return role;
    });

    const nameCol = roles.findIndex((r) => r?.kind === "name");
    const rows: PayrollOcrRow[] = [];
    const checks: ExcelRowCheck[] = [];
    let totalRowsSkipped = 0;

    for (let r = headerAt + 1; r < grid.length && rows.length < MAX_ROWS; r++) {
      const cells = grid[r] ?? [];
      const name = String(cells[nameCol] ?? "").trim();
      // A totals line usually has its label in the first column and the
      // name column blank (merged), so look across the leading cells.
      const lead = cells
        .slice(0, Math.max(nameCol + 1, 3))
        .map((c) => String(c ?? ""))
        .join(" ");
      if (/\b(grand )?total\b|jumlah/i.test(lead)) {
        totalRowsSkipped++;
        continue;
      }
      if (!name) continue;

      const figures = {} as Record<PayrollMoneyField, number>;
      for (const f of Object.keys(FIELD_TARGET) as PayrollMoneyField[]) figures[f] = 0;
      const additions: PayrollAdjustment[] = [];
      const deductions: PayrollAdjustment[] = [];
      let empCode: string | null = null;
      let nric: string | null = null;
      let sheetTotal: number | null = null;
      let sheetGross: number | null = null;

      roles.forEach((role, i) => {
        if (!role) return;
        const v = cells[i];
        switch (role.kind) {
          case "empCode": {
            const s = String(v ?? "").trim();
            empCode = s || null;
            break;
          }
          case "nric": {
            const s = String(v ?? "").trim();
            nric = s || null;
            break;
          }
          case "money":
            // Statutory figures are magnitudes: a bracketed "(1,045.00)" in
            // an EPF column is the same 1,045 deducted, not a refund.
            figures[role.field] = round2(figures[role.field] + Math.abs(cellNumber(v)));
            break;
          case "adjustment": {
            const n = round2(cellNumber(v));
            if (n < 0) deductions.push({ label: headers[i]!, amount: -n });
            else if (n > 0) additions.push({ label: headers[i]!, amount: n });
            break;
          }
          case "addition": {
            const n = round2(Math.abs(cellNumber(v)));
            if (n > 0) additions.push({ label: headers[i]!, amount: n });
            break;
          }
          case "checkTotal":
            if (v !== null && v !== "") sheetTotal = round2(cellNumber(v));
            break;
          case "checkGross":
            if (v !== null && v !== "") sheetGross = round2(cellNumber(v));
            break;
        }
      });

      const row: PayrollOcrRow = {
        name,
        empCode,
        nric,
        confidence: "high",
        additions,
        deductions,
        ...figures,
      };
      const t = payrollTotals(row);
      rows.push(row);
      checks.push({
        sheetTotal,
        sheetGross,
        appTotal: t.totalCost,
        appGross: t.gross,
        totalMismatch: sheetTotal !== null && Math.abs(sheetTotal - t.totalCost) >= 0.01,
        sheetRow: r + 1,
      });
    }

    if (rows.length === 0)
      throw new Error(
        `Found the header row on "${sheetName}" but no worker rows under it.`,
      );

    // The period: the file name first ("… November 2026 …"), then any title
    // cell above the header row.
    let period = periodFromText(fileName);
    for (let r = 0; r < headerAt && !period; r++)
      period = periodFromText((grid[r] ?? []).map((c) => String(c ?? "")).join(" "));
    if (!period) period = periodFromText(sheetName);

    return {
      sheetName,
      rows,
      checks,
      documentMonth: period?.month ?? null,
      documentYear: period?.year ?? null,
      mapped,
      skipped,
      unknown,
      totalRowsSkipped,
    };
  }

  throw new Error(
    "No sheet in that workbook has a header row with both an employee name column and a Basic Salary column.",
  );
}
