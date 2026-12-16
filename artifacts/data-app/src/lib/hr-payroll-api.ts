/**
 * HR Contract Administration → Payroll Summary.
 *
 * Hand-written client, like every module added since the OpenAPI spec stopped
 * being the source of truth: a local `request<T>()`, `credentials: "include"`,
 * interfaces mirroring the server.
 *
 * Money arrives as strings — the columns are `numeric`, and parsing them to
 * JS numbers in transit is how a cent goes missing. They are converted at the
 * point of arithmetic (`toNum` below) and rendered from the string otherwise.
 */

export interface PayrollAdjustment {
  label: string;
  amount: number;
}

/** Every money field HR keys in, in the order the table shows them. */
export const PAYROLL_MONEY_FIELDS = [
  "basicSalary",
  "otNormal",
  "otSunPh",
  "empEpf",
  "empSocso",
  "empEis",
  "pcb",
  "emplyrEpf",
  "emplyrSocso",
  "emplyrEis",
  "hrdf",
] as const;
export type PayrollMoneyField = (typeof PAYROLL_MONEY_FIELDS)[number];

export const PAYROLL_FIELD_LABELS: Record<PayrollMoneyField, string> = {
  basicSalary: "Basic Salary",
  otNormal: "OT Normal",
  otSunPh: "OT Sun/PH",
  empEpf: "EPF",
  empSocso: "SOCSO",
  empEis: "EIS",
  pcb: "PCB",
  emplyrEpf: "EPF",
  emplyrSocso: "SOCSO",
  emplyrEis: "EIS",
  hrdf: "HRDF",
};

export interface PayrollMonthCard {
  year: number;
  month: number;
  /** How many of the month's workers have anything keyed in yet. */
  filledCount: number;
  rosterCount: number;
  totalCost: string;
  nettWages: string;
  updatedAt: string | null;
}

export interface PayrollMonthsResponse {
  year: number;
  rosterCount: number;
  months: PayrollMonthCard[];
}

export interface PayrollRow {
  manpowerId: number;
  name: string | null;
  nric: string | null;
  position: string;
  status: string;
  /** Day after the last working day, when the worker has one (YYYY-MM-DD). */
  inactiveFrom?: string | null;
  /** "hrms_termination" when HRMS terminated them, "manual" when set in ODOS. */
  inactiveSource?: string | null;
  contractId: number;
  ctrNumber: string | null;
  plant: string | null;
  /** False for someone keyed into this month who has since left the roster. */
  onRoster: boolean;
  /** Whether anything has been keyed in for this worker in this month. */
  filled: boolean;
  empCode: string | null;
  basicSalary: string | null;
  otNormal: string | null;
  otSunPh: string | null;
  empEpf: string | null;
  empSocso: string | null;
  empEis: string | null;
  pcb: string | null;
  emplyrEpf: string | null;
  emplyrSocso: string | null;
  emplyrEis: string | null;
  hrdf: string | null;
  additions: PayrollAdjustment[];
  deductions: PayrollAdjustment[];
  remark: string | null;
  /** Infotech's other employee deductions, on rows from HRMS ECS payroll. Off nett only. */
  otherDeduction?: string | null;
  skbbk?: string | null;
  zakat?: string | null;
  cp38?: string | null;
  /** Set on a row from HRMS ECS payroll, which is locked here. */
  ecsStatus?: "reviewed" | "approved" | "rejected" | null;
  ecsSource?: {
    code?: string;
    contractCode?: string;
    basicReference?: string;
    otReference?: string;
  } | null;
  importedAt: string | null;
  importedFrom: string | null;
  updatedAt: string | null;
}

export const ECS_STATUS_LABELS = {
  reviewed: "Reviewed",
  approved: "Approved",
  rejected: "Rejected",
} as const;

export interface PayrollMonthResponse {
  year: number;
  month: number;
  /** The contract the list was scoped to, null for all contracts. */
  contractId: number | null;
  rows: PayrollRow[];
}

export interface PayrollContract {
  contractId: number;
  ctrNumber: string | null;
  plant: string | null;
  isSrf: boolean;
  /**
   * What the picker shows. Built server-side and guaranteed unique across
   * the list — sibling SRFs share a CTR number and a plant, so the client
   * cannot safely compose this itself.
   */
  label: string;
  /** The job description, shown under the label rather than inside it. */
  description: string | null;
  /** Active manpower registered against this contract. */
  headcount: number;
}

export interface PayrollContractsResponse {
  contracts: PayrollContract[];
  /** Active manpower on no contract at all — visible, never hidden. */
  unassigned: number;
  total: number;
}

/** One contract's slice of a month, for the month → contract drill-down. */
export interface PayrollContractMonthCard extends PayrollContract {
  /** How many of this contract's workers have figures keyed in. */
  filledCount: number;
  totalCost: string;
  nettWages: string;
  updatedAt: string | null;
}

/** The Overall card, and the workers on no contract at all. */
export interface PayrollBucketTotals {
  headcount: number;
  filledCount: number;
  totalCost: string;
  nettWages: string;
  updatedAt: string | null;
}

export interface PayrollMonthContractsResponse {
  year: number;
  month: number;
  contracts: PayrollContractMonthCard[];
  unassigned: PayrollBucketTotals;
  overall: PayrollBucketTotals;
}

export type PayrollMatchKind =
  | "nric"
  | "empCode"
  | "exact"
  | "partial"
  | "duplicate"
  | "none";

export interface PayrollImportProposal extends Record<PayrollMoneyField, number> {
  index: number;
  name: string;
  empCode: string | null;
  nric: string | null;
  confidence: "high" | "medium" | "low";
  additions: PayrollAdjustment[];
  deductions: PayrollAdjustment[];
  gross: number;
  nettWages: number;
  totalCost: number;
  manpowerId: number | null;
  matchedName: string | null;
  matchedCtrNumber: string | null;
  match: PayrollMatchKind;
  /** Roster ids the matcher could not choose between. */
  alternatives: number[];
}

/** One row as the OCR read it, before anyone was matched to it. */
export interface PayrollOcrRow extends Record<PayrollMoneyField, number> {
  name: string;
  empCode: string | null;
  nric: string | null;
  confidence: "high" | "medium" | "low";
  additions: PayrollAdjustment[];
  deductions: PayrollAdjustment[];
}

export interface PayrollPageResult {
  documentMonth: number | null;
  documentYear: number | null;
  rows: PayrollOcrRow[];
}

export interface PayrollImportCandidate {
  manpowerId: number;
  name: string | null;
  position: string;
  ctrNumber: string | null;
}

export interface PayrollImportResult {
  year: number;
  month: number;
  sourceName: string;
  pagesRead: number;
  pageErrors: { page: number; error: string }[];
  /** The month/year printed on the document, when it printed one. */
  documentMonth: number | null;
  documentYear: number | null;
  proposals: PayrollImportProposal[];
  candidates: PayrollImportCandidate[];
}

export interface PayrollApplyResult {
  success: true;
  applied: number;
  skipped: { manpowerId: unknown; reason: string }[];
}

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export class PayrollApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "PayrollApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new PayrollApiError(
      res.status,
      body?.error || `Request failed (${res.status})`,
    );
  }
  return body as T;
}

/** A numeric column, or a typed figure, as a number. Blank and junk are 0. */
export function toNum(v: string | number | null | undefined): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (!v) return 0;
  const n = Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export const round2 = (n: number) => parseFloat(n.toFixed(2));

export function formatMoney(v: string | number | null | undefined): string {
  return toNum(v).toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Adjustment amounts are magnitudes — the list carries the sign, an addition
 * adds and a deduction subtracts. Matches `adjustments`/`sum` in
 * `routes/hrPayrollSummary.ts`, where the reasoning is written out.
 */
const sumAdj = (list: PayrollAdjustment[] | null | undefined) =>
  (list ?? []).reduce((t, a) => t + Math.abs(toNum(a.amount)), 0);

/**
 * Gross, Nett Wages and Total Cost. Mirrors `totalsFor` in
 * `routes/hrPayrollSummary.ts` — the server computes the same three for the
 * month cards, and this exists so an edit updates the row before it is saved.
 *
 *   gross = basic + OT normal + OT Sun/PH + additions − deductions
 *   nett  = gross − employee EPF/SOCSO/EIS − PCB − other deductions (Ded,
 *           SKBBK, Zakat, CP38; HRMS ECS rows only)
 *   total = gross + employer EPF/SOCSO/EIS + HRDF
 */
export function payrollTotals(row: {
  basicSalary: string | number | null;
  otNormal: string | number | null;
  otSunPh: string | number | null;
  empEpf: string | number | null;
  empSocso: string | number | null;
  empEis: string | number | null;
  pcb: string | number | null;
  emplyrEpf: string | number | null;
  emplyrSocso: string | number | null;
  emplyrEis: string | number | null;
  hrdf: string | number | null;
  otherDeduction?: string | number | null;
  skbbk?: string | number | null;
  zakat?: string | number | null;
  cp38?: string | number | null;
  additions?: PayrollAdjustment[] | null;
  deductions?: PayrollAdjustment[] | null;
}) {
  const gross =
    toNum(row.basicSalary) +
    toNum(row.otNormal) +
    toNum(row.otSunPh) +
    sumAdj(row.additions) -
    sumAdj(row.deductions);
  const nettWages =
    gross -
    toNum(row.empEpf) -
    toNum(row.empSocso) -
    toNum(row.empEis) -
    toNum(row.pcb) -
    toNum(row.otherDeduction) -
    toNum(row.skbbk) -
    toNum(row.zakat) -
    toNum(row.cp38);
  const totalCost =
    gross +
    toNum(row.emplyrEpf) +
    toNum(row.emplyrSocso) +
    toNum(row.emplyrEis) +
    toNum(row.hrdf);
  return { gross: round2(gross), nettWages: round2(nettWages), totalCost: round2(totalCost) };
}

/** True once anything at all has been keyed into a row. */
export function rowHasFigures(row: {
  additions?: PayrollAdjustment[] | null;
  deductions?: PayrollAdjustment[] | null;
} & Partial<Record<PayrollMoneyField, string | number | null>>): boolean {
  if (PAYROLL_MONEY_FIELDS.some((f) => toNum(row[f]) !== 0)) return true;
  return (row.additions?.length ?? 0) > 0 || (row.deductions?.length ?? 0) > 0;
}

export function listPayrollMonths(year: number) {
  return request<PayrollMonthsResponse>(`/api/hr/payroll-summary/months?year=${year}`);
}

export function getPayrollMonth(
  year: number,
  month: number,
  contractId: number | null = null,
) {
  const q = contractId == null ? "" : `?contractId=${contractId}`;
  return request<PayrollMonthResponse>(
    `/api/hr/payroll-summary/${year}/${month}${q}`,
  );
}

/**
 * The month split by contract — the step between the month cards and a worker
 * list. Carries each contract's keyed-in count and cost, plus the unassigned
 * and overall buckets.
 */
export function listPayrollMonthContracts(year: number, month: number) {
  return request<PayrollMonthContractsResponse>(
    `/api/hr/payroll-summary/${year}/${month}/contracts`,
  );
}

/** The contracts with Active manpower, for the month page's contract picker. */
export function listPayrollContracts() {
  return request<PayrollContractsResponse>("/api/hr/payroll-summary/contracts");
}

export type PayrollLinePayload = Partial<Record<PayrollMoneyField, string | number>> & {
  empCode?: string | null;
  remark?: string | null;
  additions?: PayrollAdjustment[];
  deductions?: PayrollAdjustment[];
};

export function savePayrollLine(
  year: number,
  month: number,
  manpowerId: number,
  payload: PayrollLinePayload,
) {
  return request<unknown>(`/api/hr/payroll-summary/${year}/${month}/${manpowerId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function clearPayrollLine(year: number, month: number, manpowerId: number) {
  return request<{ success: true }>(
    `/api/hr/payroll-summary/${year}/${month}/${manpowerId}`,
    { method: "DELETE" },
  );
}

/**
 * Posts the rendered pages of a PDF for OCR. Nothing is saved — the result is
 * the proposal the review screen shows. Multipart, so no content-type header:
 * the browser has to set its own boundary.
 */
/**
 * Read ONE rendered page. The caller loops the pages rather than posting them
 * all at once: each read is a vision call that takes the better part of a
 * minute, and a whole PDF in one request outlives the proxy. Mirrors how
 * mcs-editor.tsx drives /api/timesheets/ocr.
 */
export async function readPayrollPage(
  year: number,
  month: number,
  page: File,
): Promise<PayrollPageResult> {
  const form = new FormData();
  form.append("page", page);
  const res = await fetch(
    `/api/hr/payroll-summary/${year}/${month}/import/page`,
    { method: "POST", credentials: "include", body: form },
  );
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new PayrollApiError(
      res.status,
      body?.error || `Could not read the page (${res.status})`,
    );
  }
  return body as PayrollPageResult;
}

/** Match every row read from the document against the roster, in one pass. */
export async function matchPayrollRows(
  year: number,
  month: number,
  rows: PayrollOcrRow[],
  contractId: number | null = null,
): Promise<{
  proposals: PayrollImportProposal[];
  candidates: PayrollImportCandidate[];
}> {
  return request(`/api/hr/payroll-summary/${year}/${month}/import/match`, {
    method: "POST",
    body: JSON.stringify({ rows, contractId }),
  });
}

export function applyPayrollImport(
  year: number,
  month: number,
  rows: (PayrollLinePayload & { manpowerId: number })[],
  sourceName: string,
) {
  return request<PayrollApplyResult>(
    `/api/hr/payroll-summary/${year}/${month}/import/apply`,
    { method: "POST", body: JSON.stringify({ rows, sourceName }) },
  );
}
