// Master contracts from Contract Management — the server filters out SRF
// children, so this is the same set that module's contract pickers show.
export interface SafeManhoursContract {
  id: number;
  ctrNumber: string | null;
  description: string | null;
  client: string | null;
  plant: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
  cancelled: boolean;
}

export interface SafeManhoursEntry {
  id: number;
  contractId: number;
  year: number;
  month: number; // 1–12
  manhours: string; // numeric comes back as string from Postgres
  createdAt: string;
  updatedAt: string;
}

class SafeManhoursApiError extends Error {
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
    throw new SafeManhoursApiError(res.status, body?.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export function listSafeManhoursContracts() {
  return request<SafeManhoursContract[]>("/api/hse/safe-manhours/contracts");
}

export function listSafeManhoursEntries() {
  return request<SafeManhoursEntry[]>("/api/hse/safe-manhours");
}

export function saveSafeManhours(input: { contractId: number; year: number; month: number; manhours: number }) {
  return request<SafeManhoursEntry>("/api/hse/safe-manhours", { method: "POST", body: JSON.stringify(input) });
}

export { SafeManhoursApiError };

// A contract counts as active for this module's purposes when it has
// not been manually cancelled and its end date, if set, has not passed.
export function isContractActive(c: SafeManhoursContract): boolean {
  if (c.cancelled) return false;
  if (!c.contractEndDate) return true;
  return new Date(c.contractEndDate) >= new Date(new Date().toDateString());
}
