/**
 * SRF Submission Transmittals.
 *
 * Number format: `Lenog-TRS-MP-<CTR Reference>-MMYY-XXX`. Because the CTR
 * reference sits inside the number, the sequence is per contract, and it
 * restarts each January — the same annual reset the Quotation Running Number
 * register uses.
 */

export const TRANSMITTAL_MAX_ROWS = 20;

export interface TransmittalItem {
  id: number;
  transmittalId: number;
  /** The SRF row this came from. Null once that SRF has been deleted. */
  srfContractId: number | null;
  sortOrder: number;
  // Snapshot of what was printed — not joined live off the SRF, so a sheet
  // already handed over cannot be restated by a later edit.
  ctrNumber: string | null;
  srfReference: string | null;
  srfDate: string | null;
  poNo: string | null;
  poValue: string | null;
  poDate: string | null;
  invoiceNo: string | null;
  invoiceAmount: string | null;
  /** Null on sheets issued before the Section column existed. */
  section: string | null;
  createdAt: string;
}

export interface Transmittal {
  id: number;
  contractId: number;
  transmittalNo: string;
  runningNumber: number;
  /** "0126" — month first, then 2-digit year. */
  monthYear: string;
  seriesYear: number;
  ctrReference: string | null;
  issuedDate: string;
  remark: string | null;
  createdBy: string | null;
  createdById: number | null;
  createdAt: string;
  updatedAt: string;
  items: TransmittalItem[];
  /** Only present on search results, which cross contracts. */
  contract?: { id: number; ctrNumber: string | null; description: string | null } | null;
}

export interface NewTransmittalItem {
  srfContractId: number | null;
  sortOrder: number;
  ctrNumber: string | null;
  srfReference: string | null;
  srfDate: string | null;
  poNo: string | null;
  poValue: number | null;
  poDate: string | null;
  invoiceNo: string | null;
  invoiceAmount: number | null;
  section: string | null;
}

class TransmittalApiError extends Error {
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
    throw new TransmittalApiError(
      res.status,
      body?.error || `Request failed (${res.status})`,
    );
  }
  return body as T;
}

export function listTransmittals(contractId: number) {
  return request<Transmittal[]>(`/api/contracts/${contractId}/transmittals`);
}

/** Which transmittals carry this SRF — across every contract, not just this one. */
export function searchTransmittals(term: string) {
  return request<Transmittal[]>(
    `/api/transmittals/search?srf=${encodeURIComponent(term)}`,
  );
}

export function createTransmittal(
  contractId: number,
  input: { issuedDate: string; remark?: string | null; items: NewTransmittalItem[] },
) {
  return request<Transmittal>(`/api/contracts/${contractId}/transmittals`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateTransmittal(id: number, input: { remark?: string | null }) {
  return request<Transmittal>(`/api/transmittals/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteTransmittal(id: number) {
  return request<{ ok: true }>(`/api/transmittals/${id}`, { method: "DELETE" });
}

/** A stored numeric column comes back as a string; blank stays blank. */
export const numOrNull = (v: string | number | null | undefined): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export const transmittalTotals = (t: Transmittal) => ({
  po: t.items.reduce((s, i) => s + (numOrNull(i.poValue) ?? 0), 0),
  invoice: t.items.reduce((s, i) => s + (numOrNull(i.invoiceAmount) ?? 0), 0),
});

export { TransmittalApiError };
