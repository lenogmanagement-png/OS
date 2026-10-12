export const ALIGNMENT_STATUSES = [
  "Open",
  "Closed",
  "On Hold",
  "Cancelled",
] as const;
export type AlignmentStatus = (typeof ALIGNMENT_STATUSES)[number];

export const isAlignmentItemClosed = (status: AlignmentStatus): boolean =>
  status === "Closed" || status === "Cancelled";

export interface AlignmentItemInput {
  actionItem: string;
  description: string;
  status: AlignmentStatus;
  dueDate: string | null;
  assignedPersonnel: string;
}

export interface AlignmentItem extends AlignmentItemInput {
  id: number;
  revision: number;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isParkingLot: boolean;
  transferredAt: string | null;
}

export type AlignmentAgendaInput = Omit<AlignmentItemInput, "status">;

const base = "/api/contracts/alignment-meeting-items";
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    throw new Error(body?.error || `Request failed (${response.status})`);
  }
  return body as T;
}

export const listAlignmentItems = () => request<AlignmentItem[]>(base);
export const createAlignmentItem = (value: AlignmentItemInput) =>
  request<AlignmentItem>(base, { method: "POST", body: JSON.stringify(value) });
export const updateAlignmentItem = (
  id: number,
  value: Partial<AlignmentItemInput> & { revision: number },
) =>
  request<AlignmentItem>(`${base}/${id}`, {
    method: "PATCH",
    body: JSON.stringify(value),
  });

export const createAlignmentAgenda = (value: AlignmentAgendaInput) =>
  request<AlignmentItem>(`${base}/parking-lot`, {
    method: "POST",
    body: JSON.stringify(value),
  });
export const updateAlignmentAgenda = (
  id: number,
  value: AlignmentAgendaInput & { revision: number },
) =>
  request<AlignmentItem>(`${base}/parking-lot/${id}`, {
    method: "PATCH",
    body: JSON.stringify(value),
  });
export const transferAlignmentAgendas = () =>
  request<{ count: number; items: AlignmentItem[] }>(
    `${base}/parking-lot/transfer`,
    { method: "POST" },
  );
