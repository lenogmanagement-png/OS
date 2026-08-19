/**
 * Manhours derived from each SRF's invoice line items.
 *
 * Hand-written client, like every module added after openapi.yaml stopped
 * being the source of truth — same shape as its neighbours here.
 */

export interface SrfManhours {
  /** The child SRF's contract id. */
  srfId: number;
  hours: number;
}

async function request<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: "include" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}

/** Manhours per SRF under one master contract. */
export function listContractManhours(
  contractId: number,
): Promise<SrfManhours[]> {
  return request<SrfManhours[]>(`/api/contracts/${contractId}/manhours`);
}
