/**
 * Process Ownership + the notification bell.
 *
 * Hand-written client in the same shape as the other post-spec modules
 * (local `request<T>`, credentials included) — none of this is in
 * openapi.yaml.
 */

export type ModuleKey =
  | "contract_management"
  | "hse"
  | "system"
  | "hr_administration"
  | "hrms"
  | "oebt"
  | "operation_report"
  | "facility_management";

export const MODULE_KEYS: ModuleKey[] = [
  "contract_management",
  "hse",
  "system",
  "hr_administration",
  "hrms",
  "oebt",
  "operation_report",
  "facility_management",
];

export const MODULE_LABELS: Record<ModuleKey, string> = {
  contract_management: "Contract Management",
  hse: "HSE",
  system: "System",
  hr_administration: "HR Contract Administration",
  hrms: "HRMS",
  oebt: "OEBT",
  operation_report: "Operation Report",
  facility_management: "Facility Management",
};

/** Modules with an action-needed probe behind them. */
export const MODULES_WITH_ALERTS: ModuleKey[] = [
  "contract_management",
  "hse",
  "system",
  "hr_administration",
  "hrms",
];

export interface ProcessOwner {
  id: number;
  moduleKey: string;
  userId: number;
  assignedAt: string;
  firstName: string;
  lastName: string;
  email: string;
  position: string | null;
  department: string | null;
}

export interface OwnerCandidate {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  position: string | null;
  department: string | null;
}

export interface NotificationItem {
  id: string;
  moduleKey: string;
  moduleLabel: string;
  severity: "critical" | "warning";
  title: string;
  detail: string;
  /** Null when the page that fixes it is super-admin-only and you aren't one. */
  href: string | null;
  count: number;
}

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

export function listProcessOwners() {
  return request<ProcessOwner[]>("/api/admin/process-owners");
}

export function listOwnerCandidates() {
  return request<OwnerCandidate[]>("/api/admin/process-owners/candidates");
}

export function assignProcessOwner(moduleKey: string, userId: number) {
  return request<unknown>("/api/admin/process-owners", {
    method: "POST",
    body: JSON.stringify({ moduleKey, userId }),
  });
}

export function removeProcessOwner(id: number) {
  return request<void>(`/api/admin/process-owners/${id}`, { method: "DELETE" });
}

export function listNotifications() {
  return request<{ items: NotificationItem[]; modules: string[] }>("/api/notifications");
}
