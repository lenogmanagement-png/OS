export type InspectionResult = "pass" | "fail";

export interface InspectionRecord {
  id: number;
  contractId: number;
  ctrNumber: string | null;
  inspectionDate: string;
  workActivity: string;
  location: string | null;
  inspectedBy: string | null;
  finding: string;
  result: InspectionResult;
  correctiveActionImmediate: string | null;
  correctiveActionDueDate: string | null;
  preventiveAction: string | null;
  preventiveActionDueDate: string | null;
  caseStatus: "open" | "closed" | null;
  caseClosedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InspectionContract {
  id: number;
  ctrNumber: string | null;
  plant: string | null;
  contractEndDate: string | null;
  cancelled: boolean;
}

export type InsertInspection = Omit<InspectionRecord, "id" | "ctrNumber" | "createdAt" | "updatedAt">;

class InspectionApiError extends Error {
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
    throw new InspectionApiError(res.status, body?.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export function listInspections() {
  return request<InspectionRecord[]>("/api/hse/inspections");
}

export function listInspectionContracts() {
  return request<InspectionContract[]>("/api/hse/inspections/contracts");
}

export function createInspection(input: InsertInspection) {
  return request<InspectionRecord>("/api/hse/inspections", { method: "POST", body: JSON.stringify(input) });
}

export function updateInspection(id: number, input: Partial<InsertInspection>) {
  return request<InspectionRecord>(`/api/hse/inspections/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export { InspectionApiError };
