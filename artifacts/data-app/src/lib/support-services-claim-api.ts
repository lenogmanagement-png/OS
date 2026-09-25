/**
 * Support Services job completion claim + its Payroll Summary Report.
 * Hand-written client, same shape as the other post-spec modules.
 */

/**
 * Employer statutory contributions for one worker, calculated on the server
 * from that worker's Basic Salary and OT. Carried alongside the figure so the
 * UI can show how it was reached instead of asserting a number.
 */
export interface ContributionBand {
  /** Row number in the published contribution table, 1-based. */
  no: number;
  /** Top of the previous band — wages must exceed this to fall in here. */
  from: number;
  /** Top of this band; null on the final "exceeds RM6,000" row. */
  upTo: number | null;
  /** Employer's contribution in ringgit for wages in this band. */
  employer: number;
}

/**
 * How a stepped contribution is cited on screen: the published table's row
 * number and the wage band it covers. All three contributions are looked up,
 * not calculated, so showing a percentage alone would misdescribe the figure.
 */
export const bandLabel = (band: ContributionBand | null) => {
  if (!band) return "nil (no wages)";
  const n = (v: number) => v.toLocaleString("en-MY");
  return band.upTo === null
    ? `band ${band.no} (above RM${n(band.from)})`
    : `band ${band.no} (RM${n(band.from)}–RM${n(band.upTo)})`;
};

/** Which EPF Third Schedule Part an employee contributes under. */
export type EpfPart = "A" | "C" | "E" | "F";

/** An EPF band carries both sides — the schedule publishes an employee column. */
export interface EpfBand extends ContributionBand {
  employee: number;
}

export interface Statutory {
  /** Employer EPF, read off the Act 452 Third Schedule band. */
  epf: number;
  socso: number;
  eis: number;
  total: number;
  basic: number;
  ot: number;
  /** Basic + OT after the RM6,000 SOCSO/EIS wage ceiling. */
  cappedWages: number;
  /**
   * The Part's employer rate. It is struck on the *band ceiling*, not on
   * `basic` — quoting it as "13% of Basic Salary" understates the figure for
   * every salary that is not already a band edge.
   */
  epfRate: number;
  epfEmployeeRate: number;
  /** The employee's own EPF share. Not part of `total`, which is employer cost. */
  epfEmployee: number;
  epfPart: EpfPart;
  /** Null with no wages, with wages above RM20,000, or on Part F. */
  epfBand: EpfBand | null;
  /** SOCSO category: 1 under 60, 2 from 60 (no Invalidity Scheme). */
  socsoCategory: 1 | 2;
  /** SOCSO and EIS are read off stepped tables, not calculated as a rate. */
  socsoBand: ContributionBand | null;
  /** Null with no wages, and null from age 60, where EIS no longer applies. */
  eisBand: ContributionBand | null;
  /** True from age 60: Act 800 coverage has ended, so EIS is nil. */
  eisExempt: boolean;
  age: number | null;
}

/**
 * The Part of the Third Schedule an employee contributes under, in words —
 * so the hover text says which schedule was read rather than only its rate.
 */
export const EPF_PART_LABEL: Record<EpfPart, string> = {
  A: "Part A (under 60)",
  C: "Part C (permanent resident, 60 and over)",
  E: "Part E (Malaysian citizen, 60 and over)",
  F: "Part F (non-citizen)",
};

/**
 * How the EPF figure was reached: the Third Schedule Part, the band the
 * salary fell in, and the rate that struck it. Above RM20,000 and on Part F
 * the schedule has no band and the rate falls on the salary itself.
 */
export const epfBasis = (st: {
  epf: number;
  basic: number;
  epfRate: number;
  epfPart: EpfPart;
  epfBand: EpfBand | null;
}) => {
  const money = (n: number) =>
    n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rate = `${parseFloat((st.epfRate * 100).toFixed(3))}%`;
  const schedule = `EPF Act 452 Third Schedule, ${EPF_PART_LABEL[st.epfPart]}`;
  return st.epfBand
    ? `${schedule}, ${bandLabel(st.epfBand)} on Basic Salary ${money(st.basic)} — ${rate} of the band ceiling RM${st.epfBand.upTo?.toLocaleString("en-MY")} = ${money(st.epf)}`
    : `${schedule}, ${rate} of Basic Salary ${money(st.basic)} = ${money(st.epf)}`;
};

/**
 * How the EIS figure was reached. Act 800 insures employees under 60, so from
 * that age there is no band to cite — the contribution is nil because the
 * cover has ended, not because the worker was unpaid.
 */
export const eisBasis = (
  st: {
    eis: number;
    cappedWages: number;
    eisBand: ContributionBand | null;
    eisExempt: boolean;
    age: number | null;
  },
  /** How to describe the wage it was read on, where the caller spells it out. */
  base?: string,
) => {
  const money = (n: number) =>
    n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (st.eisExempt)
    return `EIS nil — Act 800 covers employees under 60, and this worker is ${st.age}`;
  return `EIS Act 800 ${bandLabel(st.eisBand)} on ${base ?? money(st.cappedWages)} = ${money(st.eis)}`;
};

export interface ClaimLine {
  id: number;
  contractId: number;
  workerName: string | null;
  parentPosition: string;
  rateType: string;
  itemCode: string | null;
  unitPrice: number;
  unitQty: number;
  /**
   * Basic Salary line only: the salary as keyed and the deduction from it.
   * The line claims gross − deduction; the OT rate is worked from the gross.
   * Null on lines keyed before the pair existed.
   */
  basicGross?: number | null;
  basicDeduction?: number | null;
  durationUnit: string | null;
  sortOrder: number;
  totalPrice: number;
  /**
   * Present on the Statutory Contribution line only: the live calculation.
   * Billed unless `statutoryLocked`, when the line holds the frozen figure.
   */
  statutory?: Statutory | null;
  statutoryLocked?: boolean;
}

export interface PayrollAdjustment {
  label: string;
  amount: number;
}

export interface PayrollRow {
  no: number;
  workerName: string;
  position: string;
  empCode: string;
  /**
   * From the claim — not editable here. The Basic Salary as keyed, before
   * its deduction (also the OT rate's base); the deduction is `claimDeduction`.
   */
  totSal: number;
  /** Same as `totSal`; kept for the OT rate's callers. */
  basicSalary?: number;
  /** The claim's Basic Salary deduction, shown as fixed Deductions lines. */
  claimDeduction?: number;
  /** Its reasons — the HR items ticked in Refer to Payroll Summary — when known. */
  claimDeductionItems?: { label: string; amount: number }[] | null;
  ot15: number;
  ot20: number;
  extraAdditions: PayrollAdjustment[];
  deductions: PayrollAdjustment[];
  additionsTotal: number;
  deductionsTotal: number;
  empEpf: number;
  empSocso: number;
  empEis: number;
  pcb: number;
  cp38: number;
  zakat: number;
  emplyrEpf: number;
  emplyrSocso: number;
  emplyrEis: number;
  hrdf: number;
  /** Derived: gross − employee statutory. */
  nettWages: number;
  /** Derived: gross + employer statutory. */
  totalCost: number;
  /** How the employer contributions would be calculated right now. */
  statutory?: Statutory;
  /** True when the employer contributions above are frozen by the claim's lock. */
  statutoryLocked?: boolean;
}

export type PayrollTotals = Record<string, number>;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as T;
}

export function getClaim(contractId: number) {
  return request<{ lines: ClaimLine[]; total: number }>(
    `/api/contracts/${contractId}/support-services-claim`,
  );
}

export function prefillClaim(contractId: number) {
  return request<{ lines: ClaimLine[]; total: number; added: number }>(
    `/api/contracts/${contractId}/support-services-claim/prefill`,
    { method: "POST" },
  );
}

export function updateClaimQty(lineId: number, unitQty: number) {
  return request<ClaimLine>(`/api/support-services-claim/${lineId}`, {
    method: "PATCH",
    body: JSON.stringify({ unitQty }),
  });
}

/**
 * Freeze a worker's Statutory Contribution (claim line and Payroll Summary
 * employer EPF/SOCSO/EIS) at its current figure, or unfreeze it.
 */
export function setStatutoryLock(
  contractId: number,
  workerName: string | null,
  locked: boolean,
) {
  return request<{ ok: true }>(
    `/api/contracts/${contractId}/support-services-claim/statutory-lock`,
    { method: "POST", body: JSON.stringify({ workerName, locked }) },
  );
}

/** Key the Basic Salary line's salary and/or deduction; its qty follows. */
export function updateClaimBasic(
  lineId: number,
  values: { basicGross?: number; basicDeduction?: number },
) {
  return request<ClaimLine>(`/api/support-services-claim/${lineId}`, {
    method: "PATCH",
    body: JSON.stringify(values),
  });
}

export function deleteClaimLine(lineId: number) {
  return request<void>(`/api/support-services-claim/${lineId}`, { method: "DELETE" });
}

/**
 * Approves the claim, locking it. Despite the name (kept to match the route)
 * it no longer writes the invoice: the invoice takes the claim through
 * Import in the invoice stage.
 */
export function syncClaimToInvoice(contractId: number) {
  return request<{
    claimTotal: number;
    lines: number;
    claimStatus: string;
    claimRevision: number;
  }>(
    `/api/contracts/${contractId}/support-services-claim/sync-invoice`,
    { method: "POST" },
  );
}

export function getPayrollSummary(contractId: number) {
  return request<{ rows: PayrollRow[]; totals: PayrollTotals }>(
    `/api/contracts/${contractId}/support-services-payroll`,
  );
}

export function savePayrollRow(
  contractId: number,
  row: {
    workerName: string;
    empCode?: string | null;
    empEpf?: number;
    empSocso?: number;
    empEis?: number;
    pcb?: number;
    cp38?: number;
    zakat?: number;
    emplyrEpf?: number;
    emplyrSocso?: number;
    emplyrEis?: number;
    hrdf?: number;
    additions?: PayrollAdjustment[];
    deductions?: PayrollAdjustment[];
  },
) {
  return request<unknown>(`/api/contracts/${contractId}/support-services-payroll`, {
    method: "PUT",
    body: JSON.stringify(row),
  });
}

/* ── Referring a claim line to the HR Payroll Summary ──────────────────── */

/** One month of HR payroll for a worker, as offered to the claim. */
export interface PayrollReferenceMonth {
  year: number;
  month: number;
  manpowerId: number;
  empCode: string | null;
  basicSalary: number;
  otNormal: number;
  otSunPh: number;
  additions: PayrollAdjustment[];
  deductions: PayrollAdjustment[];
  additionsTotal: number;
  deductionsTotal: number;
  gross: number;
  /** What HR actually remitted. Shown for comparison; never billed. */
  payrollEmployer: {
    epf: number;
    socso: number;
    eis: number;
    hrdf: number;
    total: number;
  };
  /** What the claim's Statutory Contribution line will read once applied. */
  claimStatutory: Statutory;
  importedFrom: string | null;
  importedAt: string | null;
  updatedAt: string;
}

export interface PayrollReferenceResponse {
  worker: string;
  /** False when the claim's worker name is on no manpower record. */
  matched: boolean;
  age?: number | null;
  months: PayrollReferenceMonth[];
}

export interface ApplyPayrollResult {
  applied: { rateType: string; from: number; to: number }[];
  /** Rate types this worker has no claim line for, so nothing was written. */
  missing: string[];
  source: { year: number; month: number };
  lines: ClaimLine[];
  total: number;
}

export function getPayrollMonthsForWorker(contractId: number, worker: string) {
  return request<PayrollReferenceResponse>(
    `/api/contracts/${contractId}/support-services-claim/payroll-months?worker=${encodeURIComponent(worker)}`,
  );
}

export function applyPayrollMonth(
  contractId: number,
  worker: string,
  year: number,
  month: number,
  /**
   * Positions in the month's `deductions` list to bring across as the Basic
   * Salary line's deduction. Omit to keep the claim's current deduction.
   */
  deductionItems?: number[],
) {
  return request<ApplyPayrollResult>(
    `/api/contracts/${contractId}/support-services-claim/apply-payroll`,
    { method: "POST", body: JSON.stringify({ worker, year, month, deductionItems }) },
  );
}
