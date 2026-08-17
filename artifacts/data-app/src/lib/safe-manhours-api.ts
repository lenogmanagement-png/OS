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

/**
 * Workforce split. "full_time" is what the grid labels Internal — the stored
 * value predates the label and is left alone rather than migrated, since
 * nothing but the heading changes.
 */
export const WORKFORCE_TYPES = ["full_time", "contract", "freelance"] as const;
export type WorkforceType = (typeof WORKFORCE_TYPES)[number];

export const WORKFORCE_LABELS: Record<WorkforceType, string> = {
  full_time: "Internal",
  contract: "Contract",
  freelance: "Freelance",
};

export const PROJECT_STATUSES = [
  "ongoing",
  "onhold",
  "cancelled",
  "completed",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  ongoing: "Ongoing",
  onhold: "On Hold",
  cancelled: "Cancelled",
  completed: "Completed",
};

/**
 * HSE's annotations for one grid row. `contractId` set means it decorates a
 * Contract Management contract; `contractId` null means HSE added the
 * contract here and `name` identifies it.
 */
export interface SafeManhoursProject {
  id: number;
  contractId: number | null;
  name: string | null;
  location: string | null;
  subLocation: string | null;
  projectStatus: ProjectStatus;
  remark: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SafeManhoursEntry {
  id: number;
  contractId: number | null;
  projectId: number | null;
  year: number;
  month: number; // 1–12
  workforceType: WorkforceType;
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

export function saveSafeManhours(input: {
  contractId?: number | null;
  projectId?: number | null;
  year: number;
  month: number;
  workforceType: WorkforceType;
  manhours: number;
}) {
  return request<SafeManhoursEntry>("/api/hse/safe-manhours", { method: "POST", body: JSON.stringify(input) });
}

export function listSafeManhoursProjects() {
  return request<SafeManhoursProject[]>("/api/hse/safe-manhours/projects");
}

/** Creates a contract with no Contract Management record. */
export function createSafeManhoursProject(input: {
  name: string;
  location?: string | null;
  subLocation?: string | null;
  remark?: string | null;
}) {
  return request<SafeManhoursProject>("/api/hse/safe-manhours/projects", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/**
 * Upserts a row's annotations. Pass `contractId` for a Contract Management
 * row (the annotation row is created on first edit) or `projectId` for an
 * HSE-added one. Omit `projectStatus` unless the user is an HSE super admin —
 * the server rejects the whole call rather than dropping the field.
 */
export function saveSafeManhoursProjectMeta(input: {
  contractId?: number | null;
  projectId?: number | null;
  location?: string | null;
  subLocation?: string | null;
  remark?: string | null;
  projectStatus?: ProjectStatus;
}) {
  return request<SafeManhoursProject>("/api/hse/safe-manhours/projects", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export { SafeManhoursApiError };

// A contract counts as active for this module's purposes when it has
// not been manually cancelled and its end date, if set, has not passed.
export function isContractActive(c: SafeManhoursContract): boolean {
  if (c.cancelled) return false;
  if (!c.contractEndDate) return true;
  return new Date(c.contractEndDate) >= new Date(new Date().toDateString());
}
