/**
 * Process Ownership + the notification bell.
 *
 * Hand-written client in the same shape as the other post-spec modules
 * (local `request<T>`, credentials included) — none of this is in
 * openapi.yaml.
 */

import type { ModuleKey } from "@workspace/db/permissions";
export { MODULE_KEYS, MODULE_LABELS, type ModuleKey } from "@workspace/db/permissions";

/** Modules with an action-needed probe behind them. */
export const MODULES_WITH_ALERTS: readonly ModuleKey[] = ["contract_management", "system"];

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
