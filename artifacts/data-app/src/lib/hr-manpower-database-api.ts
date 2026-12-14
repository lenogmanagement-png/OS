/**
 * HR Contract Administration → Overall Manpower Database.
 *
 * Hand-written client, same shape as hr-payroll-api.ts: a local `request<T>()`,
 * `credentials: "include"`, interfaces mirroring the server
 * (routes/hrManpowerDatabase.ts). Workers themselves are read-only here —
 * they are edited on their contract's Active Manpower list. The one thing HR
 * writes is the remark on the Expiring Soon tab.
 */

/**
 * What HRMS's External Manpower Database holds for a person (the server's
 * lib/hrmsSync.ts receives it). On a linked worker HRMS has already written
 * its position, attached to, contract owner (Contract PIC), contract dates,
 * phone and remark onto the row; name, IC and salary stay ODOS's, and HRMS's
 * are here to show beside them. Money as 2 dp strings, like `salary`.
 */
export interface HrmsPerson {
  hrmsId: number;
  /**
   * "removed": deleted in HRMS — the worker was set Inactive and no longer
   * follows it. "terminated": HRMS recorded a last working day; the worker
   * stays linked and leaves every contract after that day.
   */
  status: "linked" | "terminated" | "removed";
  name: string | null;
  icNumber: string | null;
  phone: string | null;
  position: string | null;
  attachedTo: string | null;
  contractPic: string | null;
  contractTerm: string | null;
  level: string | null;
  age: number | null;
  basicSalary: string | null;
  basicEpf: string | null;
  basicSocso: string | null;
  basicEis: string | null;
  otherAllowances: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
  remark: string | null;
  /** HRMS termination: last working day (YYYY-MM-DD) and reason code. */
  lastWorkingDay: string | null;
  terminationReason: string | null;
}

export interface ManpowerDatabaseRow {
  id: number;
  name: string | null;
  /** Resolved the way the contract's own list resolves it — see the server. */
  nric: string | null;
  age: number | null;
  position: string;
  attachedTo: string | null;
  reportingDepartment: string | null;
  /** Basic salary, RM. A `numeric` column, so a string — see formatMoney. */
  salary: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
  status: string;
  /**
   * The day after the last working day (YYYY-MM-DD). The worker counts as
   * Active Manpower in every month before it. Null when not dated.
   */
  inactiveFrom: string | null;
  /** "hrms_termination" (set by HRMS, changed there) or "manual" (set here). */
  inactiveSource: string | null;
  contractId: number;
  /** False when the contract this worker was registered on no longer exists. */
  contractFound: boolean;
  parentContractId: number | null;
  ctrNumber: string | null;
  runningNumber: string | null;
  plant: string | null;
  subLocation: string | null;
  contractDescription: string | null;
  /**
   * The master contract's start date (YYYY-MM-DD) — All Manpower runs earliest
   * contract first. Workers on closed or cancelled contracts never arrive:
   * the server leaves them out.
   */
  masterContractStartDate: string | null;
  /** HR's free-text note (Expiring Soon tab). Null when there is none. */
  remark: string | null;
  remarkUpdatedBy: string | null;
  remarkUpdatedAt: string | null;
  /** The HRMS person this worker is linked to, or null when not linked. */
  hrms: HrmsPerson | null;
}

export type RemarkState = Pick<
  ManpowerDatabaseRow,
  "remark" | "remarkUpdatedBy" | "remarkUpdatedAt"
>;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as T;
}

export function listManpowerDatabase(): Promise<ManpowerDatabaseRow[]> {
  return request<ManpowerDatabaseRow[]>("/api/hr/manpower-database");
}

/** People in HRMS who are on no ODOS contract. */
export function listHrmsUnplaced(): Promise<HrmsPerson[]> {
  return request<HrmsPerson[]>("/api/hr/manpower-database/hrms-unplaced");
}

/**
 * Sets a worker's last working day in ODOS, or clears it with null. Super
 * admins only; a date HRMS set is refused (change it in HRMS).
 */
export function saveLastWorkingDay(
  manpowerId: number,
  lastWorkingDay: string | null,
): Promise<Pick<ManpowerDatabaseRow, "id" | "status" | "inactiveFrom" | "inactiveSource">> {
  return request(`/api/hr/manpower-database/${manpowerId}/inactive-date`, {
    method: "PUT",
    body: JSON.stringify({ lastWorkingDay }),
  });
}

/** IC numbers compared the way the sync links them: letters and digits only. */
export function sameIc(a: string | null, b: string | null): boolean {
  const key = (v: string | null) => (v ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  return key(a) === key(b);
}

/** Saves a worker's remark; a blank one clears it. */
export function saveManpowerRemark(
  manpowerId: number,
  remark: string,
): Promise<RemarkState> {
  return request<RemarkState>(`/api/hr/manpower-database/${manpowerId}/remark`, {
    method: "PUT",
    body: JSON.stringify({ remark }),
  });
}

/* ── Expiring Soon ─────────────────────────────────────────────────────
   One definition, used by the tab, its count and the All Manpower tints, so
   they can never disagree about who is expiring. */

/** How far ahead "expiring soon" looks. */
export const EXPIRING_WITHIN_MONTHS = 2;

/** Local calendar day as YYYY-MM-DD — not toISOString(), which is UTC. */
function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Today, and the last day `months` calendar months on — inclusive. */
export function expiryWindow(
  now = new Date(),
  months = EXPIRING_WITHIN_MONTHS,
): { today: string; until: string } {
  const until = new Date(now);
  const day = until.getDate();
  until.setMonth(until.getMonth() + months);
  // 31 Dec + 2 months must land on 28/29 Feb, not roll on into March.
  if (until.getDate() !== day) until.setDate(0);
  return { today: isoDay(now), until: isoDay(until) };
}

/**
 * Where an Active worker's contract stands against today. Inactive workers
 * have already left, and a worker with no end date can't expire, so both
 * read as "ok".
 */
export function expiryState(
  row: Pick<ManpowerDatabaseRow, "status" | "contractEndDate">,
  window: { today: string; until: string },
): "ended" | "expiring" | "ok" {
  const end = row.contractEndDate?.slice(0, 10);
  if (row.status !== "Active" || !end) return "ok";
  if (end < window.today) return "ended";
  if (end <= window.until) return "expiring";
  return "ok";
}

/** Whole days from today to the end date; negative once it has passed. */
export function daysLeft(endDate: string | null, today: string): number | null {
  if (!endDate) return null;
  const [y, m, d] = endDate.slice(0, 10).split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  if (!y || !m || !d) return null;
  return Math.round(
    (Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86_400_000,
  );
}

/**
 * What the Contract column shows, for the HR registers: each contract's
 * description, which is what people know a job by — the code is the fallback
 * for one with no description. Two contracts sharing a description get their
 * code in brackets (and the id after that, if even the code is shared), so a
 * header filter can never merge two contracts under one name.
 */
export function contractDisplayNames(
  contracts: { id: number; description: string | null; code: string }[],
): Map<number, string> {
  const names = new Map<number, string>();
  const codes = new Map<number, string>();
  for (const c of contracts) {
    if (names.has(c.id)) continue;
    names.set(c.id, c.description?.trim() || c.code);
    codes.set(c.id, c.code);
  }
  const dedupe = (suffix: (id: number) => string) => {
    const seen = new Map<string, number>();
    for (const n of names.values()) seen.set(n, (seen.get(n) ?? 0) + 1);
    for (const [id, n] of names) if ((seen.get(n) ?? 0) > 1) names.set(id, `${n} (${suffix(id)})`);
  };
  dedupe((id) => codes.get(id) ?? `#${id}`);
  dedupe((id) => `#${id}`);
  return names;
}

/**
 * A worker's contract by its code — the same parts, in the same order, as
 * Payroll Summary's contract picker. The Contract column shows the
 * description (see contractDisplayNames); this is its fallback, its tooltip
 * and the Contract No. column.
 */
export function contractLabel(row: ManpowerDatabaseRow): string {
  if (!row.contractFound) return "Contract removed";
  const isSrf = row.parentContractId != null;
  const parts = [
    row.ctrNumber,
    isSrf && row.runningNumber ? `SRF ${row.runningNumber}` : null,
    row.plant,
    row.subLocation,
  ].filter((v): v is string => typeof v === "string" && v.trim() !== "");
  return parts.length
    ? parts.join(" · ")
    : `${isSrf ? "SRF" : "Contract"} #${row.contractId}`;
}

/**
 * Where a worker is edited. A master contract opens on its Active Manpower
 * tab; an SRF opens as a record over its parent. Null when the contract is
 * gone and there is nowhere to send anyone.
 */
export function contractHref(row: ManpowerDatabaseRow): string | null {
  if (!row.contractFound) return null;
  return row.parentContractId != null
    ? `/contracts/${row.parentContractId}?srf=${row.contractId}`
    : `/contracts/${row.contractId}#manpower`;
}
