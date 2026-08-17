export type UaucStatus = "open" | "closed";

export interface UaucReport {
  id: number;
  observationDate: string;
  company: string;
  reporter: string;
  activityDuringObservation: string;
  location: string;
  observation: string;
  stopWork: boolean;
  correctiveActionImmediate: string | null;
  status: UaucStatus;
  dateReportClosed: string | null;
  createdAt: string;
  updatedAt: string;
}

export type InsertUaucReport = Omit<UaucReport, "id" | "createdAt" | "updatedAt">;

class UaucApiError extends Error {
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
    throw new UaucApiError(res.status, body?.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export function listUaucReports() {
  return request<UaucReport[]>("/api/hse/uauc");
}

export function createUaucReport(input: InsertUaucReport) {
  return request<UaucReport>("/api/hse/uauc", { method: "POST", body: JSON.stringify(input) });
}

export function updateUaucReport(id: number, input: Partial<InsertUaucReport>) {
  return request<UaucReport>(`/api/hse/uauc/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

// Server-side this sits behind requireHseSuperAdmin, so a non-super-admin
// gets a 403 with a readable message even if the button somehow shows.
export function deleteUaucReport(id: number) {
  return request<{ ok: true }>(`/api/hse/uauc/${id}`, { method: "DELETE" });
}

export { UaucApiError };
