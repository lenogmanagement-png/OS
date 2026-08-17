export type OaiSourceType = "inspection" | "boc" | "toolbox_meeting" | "manual";
export type OaiStatus = "open" | "closed";

export interface OpenActionItem {
  id: number;
  sourceType: OaiSourceType;
  sourceInspectionId: number | null;
  sourceBocId: number | null;
  title: string;
  description: string | null;
  /** What has to be done, who owns it, by when — the fields the list works from. */
  itemAction: string | null;
  pic: string | null;
  dueDate: string | null;
  /**
   * Still written by the inspection and BOC creation paths, since those
   * records carry corrective and preventive actions of their own, but no
   * longer asked for when entering an item by hand.
   */
  correctiveAction: string | null;
  correctiveActionDueDate: string | null;
  preventiveAction: string | null;
  preventiveActionDueDate: string | null;
  status: OaiStatus;
  closedAt: string | null;
  overdue: boolean;
  createdAt: string;
  updatedAt: string;
}

export type InsertManualOpenActionItem = {
  title: string;
  description?: string | null;
  itemAction: string;
  pic?: string | null;
  dueDate: string;
};

/** The date an item is actually judged against — see withOverdue on the server. */
export function effectiveDueDate(i: OpenActionItem): string | null {
  return i.dueDate ?? i.correctiveActionDueDate;
}

class OaiApiError extends Error {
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
    throw new OaiApiError(res.status, body?.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export function listOpenActionItems() {
  return request<OpenActionItem[]>("/api/hse/open-action-items");
}

export function createOpenActionItem(input: InsertManualOpenActionItem) {
  return request<OpenActionItem>("/api/hse/open-action-items", { method: "POST", body: JSON.stringify(input) });
}

export function updateOpenActionItem(id: number, input: Partial<InsertManualOpenActionItem>) {
  return request<OpenActionItem>(`/api/hse/open-action-items/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function closeOpenActionItem(id: number) {
  return request<OpenActionItem>(`/api/hse/open-action-items/${id}/close`, { method: "PATCH" });
}

export { OaiApiError };
