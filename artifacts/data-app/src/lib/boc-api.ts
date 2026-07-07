export type BocBehaviour = "desired" | "undesired";
export const BOC_CATEGORIES = [
  "General HSE", "PPE", "WAH", "PTW", "Regulatory Non-Compliance",
  "HSE Incident Investigation", "Behaviour Safety", "Prohibited items",
  "Ignition Source Control", "Process Safety",
] as const;
export type BocCategory = typeof BOC_CATEGORIES[number];

export interface BocReport {
  id: number;
  bocDate: string;
  workerName: string;
  workerIc: string;
  area: string;
  unit: string;
  location: string;
  bocTime: string;
  behaviour: BocBehaviour;
  category: BocCategory;
  caseStatus: "open" | "closed" | null;
  caseClosedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type InsertBocReport = Omit<BocReport, "id" | "caseStatus" | "caseClosedAt" | "createdAt" | "updatedAt">;

class BocApiError extends Error {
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
    throw new BocApiError(res.status, body?.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export function listBocReports() {
  return request<BocReport[]>("/api/hse/boc");
}

export function createBocReport(input: InsertBocReport) {
  return request<BocReport>("/api/hse/boc", { method: "POST", body: JSON.stringify(input) });
}

export function updateBocReport(id: number, input: Partial<InsertBocReport>) {
  return request<BocReport>(`/api/hse/boc/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function createActionItemFromBoc(id: number, input: { correctiveAction: string; correctiveActionDueDate: string; preventiveAction?: string; preventiveActionDueDate?: string }) {
  return request(`/api/hse/boc/${id}/create-action-item`, { method: "POST", body: JSON.stringify(input) });
}

export { BocApiError };
