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
 * number and the wage band it covers. SOCSO and EIS are looked up, not
 * calculated, so showing a percentage here would misdescribe the figure.
 */
export const bandLabel = (band: ContributionBand | null) => {
  if (!band) return "nil (no wages)";
  const n = (v: number) => v.toLocaleString("en-MY");
  return band.upTo === null
    ? `band ${band.no} (above RM${n(band.from)})`
    : `band ${band.no} (RM${n(band.from)}–RM${n(band.upTo)})`;
};

export interface Statutory {
  epf: number;
  socso: number;
  eis: number;
  total: number;
  basic: number;
  ot: number;
  /** Basic + OT after the RM6,000 SOCSO/EIS wage ceiling. */
  cappedWages: number;
  /** EPF is the only one of the three that is a percentage. */
  epfRate: number;
  /** SOCSO category: 1 under 60, 2 from 60 (no Invalidity Scheme). */
  socsoCategory: 1 | 2;
  /** SOCSO and EIS are read off stepped tables, not calculated as a rate. */
  socsoBand: ContributionBand | null;
  eisBand: ContributionBand | null;
  age: number | null;
}

export interface ClaimLine {
  id: number;
  contractId: number;
  workerName: string | null;
  parentPosition: string;
  rateType: string;
  itemCode: string | null;
  unitPrice: number;
  unitQty: number;
  durationUnit: string | null;
  sortOrder: number;
  totalPrice: number;
  /** Present on the Statutory Contribution line only, which is derived. */
  statutory?: Statutory | null;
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
  /** From the claim — not editable here. */
  totSal: number;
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
  /** How the employer contributions above were arrived at. */
  statutory?: Statutory;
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

export function deleteClaimLine(lineId: number) {
  return request<void>(`/api/support-services-claim/${lineId}`, { method: "DELETE" });
}

export function syncClaimToInvoice(contractId: number) {
  return request<{ invoiceAmount: number; lines: number }>(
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
