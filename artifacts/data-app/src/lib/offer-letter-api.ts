/**
 * Offer Letter Register — the two fixed-term employment offer letters HR
 * issues (Doc No: LENOG-HR-DOC-3).
 *
 * Hand-written client, like every module added since the OpenAPI spec stopped
 * being the source of truth. Same shape as its neighbours: a local
 * `request<T>()`, `credentials: "include"`, interfaces mirroring the server.
 */

export const OFFER_LETTER_TYPES = ["fixed_sor", "support_service_sor"] as const;
export type OfferLetterType = (typeof OFFER_LETTER_TYPES)[number];

export const OFFER_LETTER_TYPE_LABELS: Record<OfferLetterType, string> = {
  fixed_sor: "Fixed SOR",
  support_service_sor: "Support Service SOR",
};

export interface OfferLetter {
  id: number;
  letterType: OfferLetterType;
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
  "id" | "refYear" | "runningNumber" | "ctrNumber" | "createdAt" | "updatedAt"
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
 * `Our Ref` as printed on the letter. Mirrors `offerLetterRefNo` in the
 * Drizzle schema — the parts are stored, the format lives in both places
 * because the server files by it and the letter prints it.
 */
export const offerLetterRefNo = (r: {
  refYear: number;
  runningNumber: number;
}) => `LENOG/HR-OL-ECS/${r.refYear}-${r.runningNumber}`;

export { OfferLetterApiError };
