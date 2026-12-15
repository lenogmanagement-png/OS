import { timingSafeEqual } from "node:crypto";
import { inArray, sql } from "drizzle-orm";
import {
  db,
  icpSrfCostsTable,
  type IcpSrfCost,
  type IcpSrfCostGroup,
} from "@workspace/db";
import { logger } from "./logger";

/* ── HRMS Independent Contractor Payroll (ICP) → SRF cost ─────────────────
   HRMS links each ICP payroll group to an SRF and sends the SRF's whole ICP
   total every time it changes, on the same signed channel as the external
   manpower push (event "icp_srf_cost.upserted", routes/hrmsSync.ts). ODOS
   also pulls HRMS's full ICP snapshot with the external manpower pull, which
   repairs anything a sleeping deployment missed.

   HRMS reads two things back, with the same ODOS_SYNC_SECRET as a bearer
   token (routes/hrmsIcp.ts): the contracts and Daily Manpower SRFs for HR's
   picker, and each SRF's revenue and Misc Cost rate for the reviewer's
   margin panel.

   Rules agreed with Jason on 15 Dec 2026:
   - ICP cost sits next to the MCS cost estimate; it never overwrites `cost`.
   - The amount is HRMS's grand total (after adjustments and deductions).
   - The SRF's Misc Cost rate (10% by default) is applied on top of it.
   - Only Approved and Paid count as cost. Keyed but not yet approved is
     shown to HR as "preparing" and counts for nothing.
   - Margin needs the SRF claim: approved invoice, else invoice, else the
     accepted MCS claim. PO value is not used. With none, it is "Not yet
     prepared".
*/

const DEFAULT_MISC = 0.1;

export const ICP_SRF_TYPE = "Daily Manpower";

export function isDailyManpower(type: string | null | undefined): boolean {
  return (type ?? "").trim().toLowerCase() === ICP_SRF_TYPE.toLowerCase();
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/* ── Bearer check for HRMS's reads ───────────────────────────────────── */

export function isHrmsBearer(header: string | undefined): boolean {
  const secret = process.env["ODOS_SYNC_SECRET"]?.trim();
  if (!secret || !header) return false;
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) return false;
  const given = Buffer.from(match[1]);
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/* ── Parsing what HRMS sends ─────────────────────────────────────────── */

export interface IcpSrfCostRecord {
  srfId: number;
  seq: number;
  preparing: string;
  approved: string;
  paid: string;
  workers: number;
  groups: IcpSrfCostGroup[];
}

const positiveInt = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;
const validSeq = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** A 2 dp money string, or "0.00" for anything unreadable. */
function money(v: unknown): string {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  if (!/^-?\d+(\.\d+)?$/.test(s)) return "0.00";
  const n = Number(s);
  return Number.isFinite(n) && Math.abs(n) < 1e13 ? n.toFixed(2) : "0.00";
}

const text = (v: unknown, max = 250) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

function parseGroup(raw: unknown): IcpSrfCostGroup | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  const groupId = positiveInt(g["groupId"]);
  const year = positiveInt(g["year"]);
  const month = positiveInt(g["month"]);
  if (groupId == null || year == null || month == null || month > 12) return null;
  return {
    groupId,
    reference: text(g["reference"]),
    category: text(g["category"]),
    year,
    month,
    workers: positiveInt(g["workers"]) ?? 0,
    preparing: money(g["preparing"]),
    approved: money(g["approved"]),
    paid: money(g["paid"]),
    additional: g["additional"] === true,
  };
}

/**
 * Lenient like the manpower record: HRMS retries anything refused, forever,
 * so only a record that names no SRF or seq is refused.
 */
export function parseIcpSrfCostRecord(raw: unknown): IcpSrfCostRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const srfId = positiveInt(r["srfId"]);
  if (srfId == null || !validSeq(r["seq"])) return null;
  const groups = Array.isArray(r["groups"])
    ? r["groups"].map(parseGroup).filter((g): g is IcpSrfCostGroup => g != null)
    : [];
  return {
    srfId,
    seq: r["seq"],
    preparing: money(r["preparing"]),
    approved: money(r["approved"]),
    paid: money(r["paid"]),
    workers: positiveInt(r["workers"]) ?? 0,
    groups: groups.slice(0, 500),
  };
}

/** Applies a record when its seq is newer than the stored one. */
export async function applyIcpSrfCost(r: IcpSrfCostRecord): Promise<"applied" | "stale"> {
  const values = {
    srfId: r.srfId,
    seq: r.seq,
    preparingTotal: r.preparing,
    approvedTotal: r.approved,
    paidTotal: r.paid,
    workers: r.workers,
    groups: r.groups,
    receivedAt: new Date(),
  };
  const rows = await db
    .insert(icpSrfCostsTable)
    .values(values)
    .onConflictDoUpdate({
      target: icpSrfCostsTable.srfId,
      set: values,
      setWhere: sql`${icpSrfCostsTable.seq} < ${r.seq}`,
    })
    .returning({ srfId: icpSrfCostsTable.srfId });
  return rows.length ? "applied" : "stale";
}

/* ── Deriving cost, margin and status for an SRF ─────────────────────── */

export type RevenueSource = "approved_invoice" | "invoice" | "mcs_claim";

/** What a margin is measured against: the SRF's claim, never its PO. */
export function revenueBasis(row: {
  approvedInvoiceAmount?: unknown;
  invoiceAmount?: unknown;
  mcsClaimValue?: unknown;
}): { revenue: number; source: RevenueSource } | null {
  const candidates: [unknown, RevenueSource][] = [
    [row.approvedInvoiceAmount, "approved_invoice"],
    [row.invoiceAmount, "invoice"],
    [row.mcsClaimValue, "mcs_claim"],
  ];
  for (const [value, source] of candidates) {
    const n = numOrNull(value);
    if (n != null && n > 0) return { revenue: round2(n), source };
  }
  return null;
}

/** The SRF's own Misc Cost rate as a fraction, defaulting to 10%. */
export function miscRateOf(miscCost: unknown): number {
  const n = numOrNull(miscCost);
  return n == null || n < 0 ? DEFAULT_MISC : n;
}

export type ContractorPayrollStatus =
  | "Not started"
  | "In preparation"
  | "Approved"
  | "Partly paid"
  | "Paid";

export function contractorPayrollStatus(t: {
  preparing: number;
  approved: number;
  paid: number;
}): ContractorPayrollStatus {
  if (t.paid > 0 && t.approved <= 0 && t.preparing <= 0) return "Paid";
  if (t.paid > 0) return "Partly paid";
  if (t.approved > 0) return "Approved";
  if (t.preparing > 0) return "In preparation";
  return "Not started";
}

export interface IcpPayroll {
  /** Grand totals from HRMS, RM. */
  preparing: number;
  approved: number;
  paid: number;
  /** approved + paid: what counts as cost. */
  payrollCost: number;
  miscRate: number;
  /** payrollCost with the Misc Cost on top. */
  actualTotalCost: number;
  revenue: number | null;
  revenueSource: RevenueSource | null;
  actualProfit: number | null;
  actualMargin: number | null;
  status: ContractorPayrollStatus;
  workers: number;
  groups: IcpSrfCostGroup[];
  receivedAt: string;
}

export function deriveIcpPayroll(
  cost: Pick<IcpSrfCost, "preparingTotal" | "approvedTotal" | "paidTotal" | "workers" | "groups" | "receivedAt">,
  srf: {
    miscCost?: unknown;
    approvedInvoiceAmount?: unknown;
    invoiceAmount?: unknown;
    mcsClaimValue?: unknown;
  },
): IcpPayroll {
  const preparing = round2(num(cost.preparingTotal));
  const approved = round2(num(cost.approvedTotal));
  const paid = round2(num(cost.paidTotal));
  const payrollCost = round2(approved + paid);
  const miscRate = miscRateOf(srf.miscCost);
  const actualTotalCost = round2(payrollCost * (1 + miscRate));
  const basis = revenueBasis(srf);
  const actualProfit =
    basis && payrollCost > 0 ? round2(basis.revenue - actualTotalCost) : null;
  const actualMargin =
    basis && actualProfit != null ? +(actualProfit / basis.revenue).toFixed(6) : null;
  return {
    preparing,
    approved,
    paid,
    payrollCost,
    miscRate,
    actualTotalCost,
    revenue: basis?.revenue ?? null,
    revenueSource: basis?.source ?? null,
    actualProfit,
    actualMargin,
    status: contractorPayrollStatus({ preparing, approved, paid }),
    workers: cost.workers,
    groups: cost.groups ?? [],
    receivedAt:
      cost.receivedAt instanceof Date ? cost.receivedAt.toISOString() : String(cost.receivedAt),
  };
}

/** The ICP figures for these SRF rows, keyed by SRF id. Rows with none are left out. */
export async function loadIcpPayroll<
  R extends {
    id: number;
    miscCost?: unknown;
    approvedInvoiceAmount?: unknown;
    invoiceAmount?: unknown;
    mcsClaimValue?: unknown;
  },
>(rows: R[]): Promise<Map<number, IcpPayroll>> {
  const out = new Map<number, IcpPayroll>();
  const ids = rows.map((r) => r.id);
  if (!ids.length) return out;
  let costs: IcpSrfCost[];
  try {
    costs = await db
      .select()
      .from(icpSrfCostsTable)
      .where(inArray(icpSrfCostsTable.srfId, ids));
  } catch (err) {
    // A database that has not had the table pushed yet must not take the
    // SRF list down with it: the figures are simply absent until it has.
    logger.warn({ err }, "ICP SRF costs unavailable");
    return out;
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const c of costs) {
    const srf = byId.get(c.srfId);
    if (srf) out.set(c.srfId, deriveIcpPayroll(c, srf));
  }
  return out;
}

/* ── Pull: HRMS's full ICP snapshot ──────────────────────────────────── */

/**
 * The ICP snapshot sits beside the external manpower one on HRMS. Null when
 * the manpower URL is not HRMS's usual path, since then there is nothing to
 * derive it from.
 */
export function icpSnapshotUrl(manpowerSnapshotUrl: string): string | null {
  return /\/external-manpower\/?$/.test(manpowerSnapshotUrl)
    ? manpowerSnapshotUrl.replace(/external-manpower\/?$/, "icp-srf-costs")
    : null;
}

export async function pullIcpSnapshot(
  manpowerSnapshotUrl: string,
  secret: string,
  timeoutMs: number,
): Promise<{ ok: boolean; received: number; applied: number; error?: string }> {
  const url = icpSnapshotUrl(manpowerSnapshotUrl);
  if (!url) return { ok: false, received: 0, applied: 0, error: "no_icp_url" };
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${secret}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    logger.warn({ err }, "HRMS ICP snapshot request failed");
    return { ok: false, received: 0, applied: 0, error: "unreachable" };
  }
  // An HRMS that predates the ICP link answers 404: nothing to apply.
  if (response.status === 404) return { ok: true, received: 0, applied: 0 };
  const body = (await response.json().catch(() => null)) as { records?: unknown } | null;
  if (!response.ok || !body || !Array.isArray(body.records))
    return { ok: false, received: 0, applied: 0, error: `http_${response.status}` };
  let applied = 0;
  for (const raw of body.records) {
    const r = parseIcpSrfCostRecord(raw);
    if (r && (await applyIcpSrfCost(r)) === "applied") applied++;
  }
  return { ok: true, received: body.records.length, applied };
}
