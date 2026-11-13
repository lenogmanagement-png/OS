/**
 * Offer Letter Register — the letters HR issues: the two fixed-term
 * employment offer letters (Doc No: LENOG-HR-DOC-3) and the Independent
 * Contractor Contract (Doc No: LENOG-HR-DOC-4).
 *
 * Hand-written client, like every module added since the OpenAPI spec stopped
 * being the source of truth. Same shape as its neighbours: a local
 * `request<T>()`, `credentials: "include"`, interfaces mirroring the server.
 */

export const OFFER_LETTER_TYPES = [
  "fixed_sor",
  "support_service_sor",
  "independent_contractor",
] as const;
export type OfferLetterType = (typeof OFFER_LETTER_TYPES)[number];

export const OFFER_LETTER_TYPE_LABELS: Record<OfferLetterType, string> = {
  fixed_sor: "Fixed SOR",
  support_service_sor: "Support Service SOR",
  independent_contractor: "Independent Contractor",
};

/** Which rate block of the contractor contract is priced. Mirrors the schema. */
export const CONTRACTOR_RATE_PERIODS = ["maintenance", "shutdown"] as const;
export type ContractorRatePeriod = (typeof CONTRACTOR_RATE_PERIODS)[number];

export const CONTRACTOR_RATE_PERIOD_LABELS: Record<ContractorRatePeriod, string> = {
  maintenance: "Normal MTCE Period",
  shutdown: "Shutdown / Turnaround Period",
};

export interface OfferLetter {
  id: number;
  /** Display override for employment letters; NULL preserves the internal reference. */
  manualOurRef?: string | null;
  letterType: OfferLetterType;
  /** ECS for the employment letters, FRE for the contractor contract. */
  refSeries: string;
  refYear: number;
  runningNumber: number;
  letterDate: string;
  employeeName: string;
  nric: string;
  address: string;
  position: string;
  /** numeric column — arrives as a string so no precision is lost in JSON. */
  monthlySalary: string;
  employmentStartDate: string;
  employmentEndDate: string;
  /** Client name printed as Place of Work. */
  placeOfWork: string;
  /**
   * Client name printed in the Reporting to row. Only the name is stored —
   * the "or as directed by Company's Board of Director" that follows it is
   * template wording and lives in the document component.
   */
  reportingTo: string;

  // ── Independent Contractor Contract only; null on employment letters ────
  /** The `Effective Date` row. */
  effectiveDate: string | null;
  /** The `Services to be provided ("Services")` row. */
  servicesProvided: string | null;
  ratePeriod: ContractorRatePeriod | null;
  /**
   * Ringgit per normal hour in the priced period. Overtime, Sunday and Public
   * Holiday rates are not stored — `contractorRates()` derives them.
   */
  hourlyRate: string | null;

  contractId: number | null;
  /** Joined from the contract; null when nothing is attached. */
  ctrNumber?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OfferLetterContract {
  id: number;
  ctrNumber: string | null;
  plant: string | null;
  sorType: string | null;
  cancelled: boolean;
}

export type InsertOfferLetter = Omit<
  OfferLetter,
  | "id"
  | "refSeries"
  | "refYear"
  | "runningNumber"
  | "ctrNumber"
  | "createdAt"
  | "updatedAt"
>;

class OfferLetterApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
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
    throw new OfferLetterApiError(
      res.status,
      body?.error || `Request failed (${res.status})`,
    );
  }
  return body as T;
}

export function listOfferLetters() {
  return request<OfferLetter[]>("/api/hr/offer-letters");
}

export function listOfferLetterContracts() {
  return request<OfferLetterContract[]>("/api/hr/offer-letters/contracts");
}

export function createOfferLetter(input: InsertOfferLetter) {
  return request<OfferLetter>("/api/hr/offer-letters", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateOfferLetter(id: number, input: Partial<InsertOfferLetter>) {
  return request<OfferLetter>(`/api/hr/offer-letters/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

// Server-side this is restricted to super admins, so a non-super-admin gets a
// 403 with a readable message even if the button somehow shows.
export function deleteOfferLetter(id: number) {
  return request<{ ok: true }>(`/api/hr/offer-letters/${id}`, {
    method: "DELETE",
  });
}

/**
 * `Our Ref` as printed on the letter — `LENOG/HR-OL-ECS/2026-001`. Mirrors
 * `offerLetterRefNo` in the Drizzle schema: the parts are stored, the format
 * lives in both places because the server files by it and the letter prints
 * it.
 *
 * The series names the document — FRE for the Independent Contractor
 * Contract, ECS for both employment letters — and each series counts from 001
 * of its own within a year. `refSeries` is stored per row; it is derived from
 * the type only for a record old enough not to carry one.
 */
export const offerLetterRefNo = (r: {
  refYear: number;
  runningNumber: number;
  refSeries?: string | null;
  letterType?: OfferLetterType;
  manualOurRef?: string | null;
}) => {
  if (
    (r.letterType === "fixed_sor" || r.letterType === "support_service_sor") &&
    r.manualOurRef
  ) return r.manualOurRef;
  const series =
    r.refSeries || (r.letterType === "independent_contractor" ? "FRE" : "ECS");
  return `LENOG/HR-OL-${series}/${r.refYear}-${String(r.runningNumber).padStart(3, "0")}`;
};

/**
 * The four rates the contractor contract prints for the priced period. Only
 * the normal rate is stored; the rest are multiples of it, on the same scheme
 * the employment letters state in their Overtime cell (1.5x overtime, 2.0x
 * Sundays and gazetted Public Holidays).
 *
 * Returns null when there is no rate to derive from, which is every letter
 * that is not an Independent Contractor Contract.
 */
export const CONTRACTOR_RATE_MULTIPLIERS = {
  overtime: 1.5,
  sunday: 2,
  publicHoliday: 2,
} as const;

export interface ContractorRates {
  normal: number;
  overtime: number;
  sunday: number;
  publicHoliday: number;
}

export function contractorRates(letter: {
  hourlyRate?: string | null;
}): ContractorRates | null {
  const normal = Number(letter.hourlyRate);
  if (!Number.isFinite(normal) || normal <= 0) return null;
  return {
    normal,
    overtime: normal * CONTRACTOR_RATE_MULTIPLIERS.overtime,
    sunday: normal * CONTRACTOR_RATE_MULTIPLIERS.sunday,
    publicHoliday: normal * CONTRACTOR_RATE_MULTIPLIERS.publicHoliday,
  };
}

export { OfferLetterApiError };
