import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { and, eq, inArray, isNotNull, isNull, lte, ne, not, or, sql, type SQL } from "drizzle-orm";
import {
  db,
  manpowerTable,
  hrmsExternalManpowerTable,
  manpowerPersonalDetailsTable,
  hrManpowerRemarksTable,
  HRMS_OWNED_MANPOWER_FIELDS,
} from "@workspace/db";
import {
  inactiveFromFor,
  statusForInactiveFrom,
  todayMyt,
} from "@workspace/db/manpower-activity";
import { logger } from "./logger";
import { pullIcpSnapshot } from "./icpSrfCosts";
import { pullEcsSnapshot } from "./ecsPayroll";
import { linkedIdentities, manpowerIdentity } from "../routes/manpower";

/* ── HRMS → ODOS: External Manpower sync ──────────────────────────────────
   HRMS (its own Replit project) is the only editor of its External Manpower
   Database. ODOS receives it two ways, both landing in
   `hrms_external_manpower` and then on the linked `manpower` placements:

   - push: HRMS POSTs each change, signed with HMAC-SHA256 over the raw body
     (routes/hrmsSync.ts), and retries anything but a 2xx;
   - pull: ODOS fetches HRMS's full snapshot every 15 minutes in production,
     and on a super admin's "Pull now" — the repair path for anything a
     sleeping HRMS deployment hasn't retried yet.

   Both carry HRMS's `seq`. A record is applied only when its seq is above the
   stored one, so retries, out-of-order delivery and push/pull overlap are all
   no-ops. ODOS_SYNC_SECRET (the same value in both projects' Secrets) signs
   pushes and authorizes pulls; nothing works without it.

   What HRMS owns on a linked placement is HRMS_OWNED_MANPOWER_FIELDS
   (schema/manpower.ts), plus its phone and HR remark. Every other `manpower`
   column stays ODOS's — name, IC and salary included, because the contract
   side matches and calculates on them — and HRMS's values for those are kept
   here to show beside ODOS's.

   Records carry NRICs and salaries: log ids and seqs only, never a record.
*/

const SIGNATURE_WINDOW_S = 300;
const PULL_INTERVAL_MS = 15 * 60 * 1000;
const PULL_TIMEOUT_MS = 30 * 1000;
// A snapshot that omits more linked people than this at once is treated as
// HRMS being wrong rather than HR deleting them: every one of them would be
// made Inactive. A real mass removal goes through as pushes.
const MASS_DELETE_MIN = 5;
const MASS_DELETE_SHARE = 0.25;

export const HRMS_PUSH_PATH = "/api/integrations/hrms/v1/external-manpower";
// HRMS's published snapshot endpoint.
const PUBLISHED_SNAPSHOT_URL =
  "https://hrms-visual-identity.replit.app/api/integrations/odos/v1/external-manpower";

function syncSecret(): string | null {
  const secret = process.env["ODOS_SYNC_SECRET"]?.trim();
  return secret ? secret : null;
}

/**
 * Where to pull from. The published HRMS by default, but only in production:
 * its records name production placement ids, which in the workspace database
 * belong to other rows (or none). A workspace pull needs HRMS_SNAPSHOT_URL
 * set explicitly — to HRMS's own development server.
 */
export function snapshotUrl(): string | null {
  const configured = process.env["HRMS_SNAPSHOT_URL"]?.trim();
  if (configured) return configured;
  return process.env["NODE_ENV"] === "production" ? PUBLISHED_SNAPSHOT_URL : null;
}

export function syncConfigured(): boolean {
  return syncSecret() !== null;
}

/* ── Signature ────────────────────────────────────────────────────────── */

/** Set by the JSON parser in app.ts for the push path only. */
export type RawBodyRequest = Request & { rawBody?: Buffer };

export type SignatureCheck =
  | { ok: true }
  | { ok: false; status: number; error: string };

export function verifyHrmsSignature(req: RawBodyRequest): SignatureCheck {
  const secret = syncSecret();
  // 503, not 401: the fault is ODOS's configuration, and HRMS should keep
  // the event until it is fixed.
  if (!secret) return { ok: false, status: 503, error: "not_configured" };
  if (!req.rawBody) return { ok: false, status: 400, error: "expected_json_body" };

  const timestamp = req.get("X-HRMS-Timestamp") ?? "";
  const signature = req.get("X-HRMS-Signature") ?? "";
  const seconds = /^\d{1,12}$/.test(timestamp) ? Number(timestamp) : NaN;
  if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > SIGNATURE_WINDOW_S)
    return { ok: false, status: 401, error: "bad_timestamp" };

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.`)
    .update(req.rawBody)
    .digest();
  const match = /^sha256=([0-9a-f]{64})$/i.exec(signature);
  const given = match ? Buffer.from(match[1], "hex") : null;
  if (!given || !timingSafeEqual(given, expected))
    return { ok: false, status: 401, error: "bad_signature" };
  return { ok: true };
}

/* ── Record parsing ───────────────────────────────────────────────────── */

export interface HrmsRecord {
  hrmsId: number;
  seq: number;
  name: string | null;
  attachedToHrmsId: number | null;
  attachedToName: string | null;
  contractPic: string | null;
  contractTerm: string | null;
  icNumber: string | null;
  age: number | null;
  phone: string | null;
  position: string | null;
  level: string | null;
  basicSalary: string | null;
  basicEpf: string | null;
  basicSocso: string | null;
  basicEis: string | null;
  otherAllowances: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
  remark: string | null;
  odosManpowerIds: number[];
  hrmsUpdatedAt: Date | null;
  /** HRMS termination: last working day and reason, null while employed. */
  lastWorkingDay: string | null;
  terminationReason: string | null;
  /** Start of the current engagement after a rehire, else null. */
  rehiredOn: string | null;
}

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

const positiveInt = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;

export const validSeq = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Money as a 2 dp decimal string — a string or a number in, null for anything else. */
function money(v: unknown): string | null {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && Math.abs(n) < 1e15 ? n.toFixed(2) : null;
}

/** YYYY-MM-DD that is a real calendar date, else null. */
function isoDate(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

/**
 * Lenient on purpose: HRMS retries anything ODOS refuses, forever, so only a
 * record ODOS cannot key (no hrmsId or seq) is refused. A field ODOS can't
 * read becomes null; unknown fields are ignored.
 */
export function parseHrmsRecord(raw: unknown): HrmsRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const hrmsId = positiveInt(r["hrmsId"]);
  if (hrmsId == null || !validSeq(r["seq"])) return null;
  const attached = r["attachedTo"] as Record<string, unknown> | null | undefined;
  const age = r["age"];
  const updatedAt = typeof r["updatedAt"] === "string" ? new Date(r["updatedAt"]) : null;
  // Added 2026-12-14. An HRMS that predates it sends neither, which reads as
  // "employed", exactly what ODOS assumed before.
  const termination = r["termination"] as Record<string, unknown> | null | undefined;
  const lastWorkingDay =
    termination && typeof termination === "object" ? isoDate(termination["lastWorkingDay"]) : null;
  return {
    hrmsId,
    seq: r["seq"],
    name: text(r["name"]),
    attachedToHrmsId: attached && typeof attached === "object" ? positiveInt(attached["hrmsId"]) : null,
    attachedToName: attached && typeof attached === "object" ? text(attached["name"]) : null,
    contractPic: text(r["contractPic"]),
    contractTerm: text(r["contractTerm"]),
    icNumber: text(r["icNumber"]),
    age: typeof age === "number" && Number.isInteger(age) && age >= 0 && age < 150 ? age : null,
    phone: text(r["phone"]),
    position: text(r["position"]),
    level: text(r["level"]),
    basicSalary: money(r["basicSalary"]),
    basicEpf: money(r["basicEpf"]),
    basicSocso: money(r["basicSocso"]),
    basicEis: money(r["basicEis"]),
    otherAllowances: money(r["otherAllowances"]),
    contractStartDate: isoDate(r["contractStartDate"]),
    contractEndDate: isoDate(r["contractEndDate"]),
    remark: text(r["remark"]),
    odosManpowerIds: Array.isArray(r["odosManpowerIds"])
      ? [...new Set(r["odosManpowerIds"].map(positiveInt).filter((id): id is number => id != null))]
      : [],
    hrmsUpdatedAt: updatedAt && !Number.isNaN(updatedAt.getTime()) ? updatedAt : null,
    lastWorkingDay,
    terminationReason:
      lastWorkingDay && termination ? text(termination["reason"])?.slice(0, 60) ?? null : null,
    rehiredOn: isoDate(r["rehiredOn"]),
  };
}

/**
 * An IC or passport number reduced to what identifies it: letters and digits,
 * upper case, so "880101-10-1234" and "880101101234" match. Too short to be
 * an identity document → no key, and nothing is matched on it.
 */
export function identityKey(ic: string | null | undefined): string | null {
  const key = (ic ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  return key.length >= 6 ? key : null;
}

/* ── Applying ─────────────────────────────────────────────────────────── */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * What HRMS writes onto a linked placement — `HRMS_OWNED_MANPOWER_FIELDS`
 * (schema/manpower.ts, which says why name, IC and salary are not among
 * them). Position is never blanked: the column is NOT NULL.
 */
function placementValues(r: HrmsRecord) {
  return {
    ...(r.position ? { position: r.position } : {}),
    attachedTo: r.attachedToName,
    contractOwner: r.contractPic,
    // Contract dates are maintained on the ODOS placement by its admins.
  } satisfies Partial<Record<(typeof HRMS_OWNED_MANPOWER_FIELDS)[number], string | null>>;
}

function recordColumns(r: HrmsRecord) {
  const { hrmsUpdatedAt, ...fields } = r;
  return { ...fields, hrmsUpdatedAt, deletedAt: null, receivedAt: new Date() };
}

/** HRMS ids of every person HRMS still has. */
async function liveHrmsIds(tx: Tx | typeof db): Promise<Set<number>> {
  const rows = await tx
    .select({ hrmsId: hrmsExternalManpowerTable.hrmsId })
    .from(hrmsExternalManpowerTable)
    .where(isNull(hrmsExternalManpowerTable.deletedAt));
  return new Set(rows.map((r) => r.hrmsId));
}

/**
 * Writes the record's fields onto every placement linked to it: the
 * `manpower` columns, the phone in `manpower_personal_details`, and the
 * remark in `hr_manpower_remarks` (attributed to "HRMS", and only rewritten
 * when it changed, so its date means something).
 */
async function overwritePlacements(tx: Tx, r: HrmsRecord): Promise<number[]> {
  const linked = await tx
    .update(manpowerTable)
    .set(placementValues(r))
    .where(and(eq(manpowerTable.hrmsId, r.hrmsId), not(earlierEngagement(r))))
    .returning({ id: manpowerTable.id });
  const ids = linked.map((p) => p.id);
  if (ids.length === 0) return ids;

  // Phone: only touch a details row that exists, or create one to hold a
  // phone — never create an empty one just to store "no phone".
  if (r.phone) {
    await tx
      .insert(manpowerPersonalDetailsTable)
      .values(ids.map((manpowerId) => ({ manpowerId, telephoneNumber: r.phone })))
      .onConflictDoUpdate({
        target: manpowerPersonalDetailsTable.manpowerId,
        set: { telephoneNumber: r.phone, updatedAt: new Date() },
      });
  } else {
    await tx
      .update(manpowerPersonalDetailsTable)
      .set({ telephoneNumber: null })
      .where(inArray(manpowerPersonalDetailsTable.manpowerId, ids));
  }

  if (r.remark) {
    await tx
      .insert(hrManpowerRemarksTable)
      .values(ids.map((manpowerId) => ({ manpowerId, remark: r.remark!, updatedByName: "HRMS" })))
      .onConflictDoUpdate({
        target: hrManpowerRemarksTable.manpowerId,
        set: { remark: r.remark, updatedByName: "HRMS", updatedAt: new Date() },
        setWhere: ne(hrManpowerRemarksTable.remark, r.remark),
      });
  } else {
    await tx
      .delete(hrManpowerRemarksTable)
      .where(inArray(hrManpowerRemarksTable.manpowerId, ids));
  }
  return ids;
}

/**
 * Links placements to `r`, by id for the people HRMS imported from ODOS and
 * by IC for everyone else. Only placements not already linked to someone HRMS
 * still has are taken by IC — a link, once made, stays — and only when no
 * other person in HRMS carries the same IC. An id HRMS lists always wins:
 * that is the exact record of where the person came from.
 */
async function linkPlacements(tx: Tx, r: HrmsRecord, live: Set<number>): Promise<void> {
  if (r.odosManpowerIds.length > 0) {
    await tx
      .update(manpowerTable)
      .set({ hrmsId: r.hrmsId })
      .where(
        and(
          inArray(manpowerTable.id, r.odosManpowerIds),
          sql`${manpowerTable.hrmsId} is distinct from ${r.hrmsId}`,
        ),
      );
  }
  // A placement added in ODOS after someone's termination is not theirs to
  // take: it would be made Inactive the moment it linked. It links once HRMS
  // rehires them.
  if (r.lastWorkingDay) return;
  const key = identityKey(r.icNumber);
  if (!key) return;

  const others = await tx
    .select({ hrmsId: hrmsExternalManpowerTable.hrmsId, ic: hrmsExternalManpowerTable.icNumber })
    .from(hrmsExternalManpowerTable)
    .where(and(isNull(hrmsExternalManpowerTable.deletedAt), ne(hrmsExternalManpowerTable.hrmsId, r.hrmsId)));
  if (others.some((o) => identityKey(o.ic) === key)) return;

  const ids = (await unheldPlacementsByKey(tx, live)).get(key) ?? [];
  if (ids.length > 0)
    await tx.update(manpowerTable).set({ hrmsId: r.hrmsId }).where(inArray(manpowerTable.id, ids));
}

/**
 * Placements no live HRMS person holds, grouped by IC key. The IC is read the
 * way the Active Manpower list shows it (`manpowerIdentity`), so a placement
 * whose IC was only typed into Personal Details still matches.
 */
async function unheldPlacementsByKey(
  tx: Tx | typeof db,
  live: Set<number>,
): Promise<Map<string, number[]>> {
  const [rows, identities] = await Promise.all([
    tx
      .select({ id: manpowerTable.id, nric: manpowerTable.nric, hrmsId: manpowerTable.hrmsId })
      .from(manpowerTable),
    linkedIdentities(),
  ]);
  const byKey = new Map<string, number[]>();
  for (const p of rows) {
    if (p.hrmsId != null && live.has(p.hrmsId)) continue;
    const key = identityKey(manpowerIdentity(p.nric, identities.get(p.id)).nric);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), p.id]);
  }
  return byKey;
}

export type ApplyOutcome = "applied" | "stale";

/** `external_manpower.upserted`, or one record of a pull. */
export async function applyHrmsUpsert(r: HrmsRecord): Promise<ApplyOutcome> {
  return db.transaction(async (tx) => {
    const values = recordColumns(r);
    const [stored] = await tx
      .insert(hrmsExternalManpowerTable)
      .values(values)
      .onConflictDoUpdate({
        target: hrmsExternalManpowerTable.hrmsId,
        set: values,
        setWhere: sql`${hrmsExternalManpowerTable.seq} < excluded.seq`,
      })
      .returning({ id: hrmsExternalManpowerTable.id });
    if (!stored) return "stale";
    await linkPlacements(tx, r, await liveHrmsIds(tx));
    await overwritePlacements(tx, r);
    await applyTermination(tx, r);
    return "applied";
  });
}

/**
 * Placements of an engagement that ended before HRMS rehired the person:
 * terminated by HRMS with an inactive date on or before the rehire. They keep
 * their date and status and no longer follow HRMS, so a rehire never brings
 * last year's placement back.
 */
function earlierEngagement(r: Pick<HrmsRecord, "rehiredOn">): SQL {
  if (!r.rehiredOn) return sql`false`;
  return and(
    eq(manpowerTable.inactiveSource, "hrms_termination"),
    isNotNull(manpowerTable.inactiveFrom),
    lte(manpowerTable.inactiveFrom, r.rehiredOn),
  )!;
}

/**
 * Carries HRMS's termination onto the person's current placements (the
 * user's rules, 2026-12-14):
 *
 * - Terminated: every current placement gets `inactive_from` = the day after
 *   the last working day, marked as HRMS's, and `status` Inactive once that
 *   day is reached. A placement already made Inactive or dated in ODOS by
 *   hand keeps its own date (moved earlier only if HRMS's is earlier): the
 *   person can leave one contract in ODOS and stay on another.
 * - Not terminated: placements HRMS terminated in this engagement are made
 *   Active again (HRMS undid the termination). Placements from an earlier
 *   engagement stay as they are (HRMS rehired; see `earlierEngagement`).
 *
 * Stateless: it derives everything from the record, so a pull repairs a lost
 * push and running it twice changes nothing.
 */
async function applyTermination(tx: Tx, r: HrmsRecord): Promise<void> {
  const current = and(eq(manpowerTable.hrmsId, r.hrmsId), not(earlierEngagement(r)));
  if (r.lastWorkingDay) {
    const inactiveFrom = inactiveFromFor(r.lastWorkingDay);
    await tx
      .update(manpowerTable)
      .set({
        inactiveFrom,
        inactiveSource: "hrms_termination",
        status: statusForInactiveFrom(inactiveFrom),
      })
      .where(
        and(
          current,
          or(
            and(eq(manpowerTable.status, "Active"), isNull(manpowerTable.inactiveSource)),
            eq(manpowerTable.inactiveSource, "hrms_termination"),
          ),
        ),
      );
    // A placement ODOS already dated by hand keeps its own date, unless that
    // date falls after the person stopped working altogether.
    await tx
      .update(manpowerTable)
      .set({ inactiveFrom, status: statusForInactiveFrom(inactiveFrom) })
      .where(
        and(
          current,
          eq(manpowerTable.inactiveSource, "manual"),
          sql`${manpowerTable.inactiveFrom} > ${inactiveFrom}`,
        ),
      );
    return;
  }
  await tx
    .update(manpowerTable)
    .set({ inactiveFrom: null, inactiveSource: null, status: "Active" })
    .where(and(current, eq(manpowerTable.inactiveSource, "hrms_termination")));
}

/**
 * Flips `status` to Inactive on every placement whose inactive date has
 * arrived. A termination recorded in advance (notice period) is saved with
 * a future date and the person stays Active until then; this is what ends
 * it. Run at start, hourly, and needs no HRMS.
 */
export async function sweepInactiveDates(): Promise<number> {
  const rows = await db
    .update(manpowerTable)
    .set({ status: "Inactive" })
    .where(
      and(
        isNotNull(manpowerTable.inactiveFrom),
        lte(manpowerTable.inactiveFrom, todayMyt()),
        ne(manpowerTable.status, "Inactive"),
      ),
    )
    .returning({ id: manpowerTable.id });
  return rows.length;
}

let sweepTimer: NodeJS.Timeout | null = null;

export function startInactiveDateSweep(): void {
  if (sweepTimer) return;
  const run = () => {
    sweepInactiveDates()
      .then((n) => {
        if (n > 0) logger.info({ placements: n }, "Inactive dates reached");
      })
      .catch((err) => logger.error({ err }, "Inactive date sweep failed"));
  };
  setTimeout(run, 20 * 1000).unref();
  sweepTimer = setInterval(run, 60 * 60 * 1000);
  sweepTimer.unref();
}

/**
 * `external_manpower.deleted`, or a linked person missing from a pull. The
 * user's rule (2026-10-30): the placements are made Inactive and stop
 * following HRMS, but stay — they carry payroll history. `manpower.hrms_id`
 * keeps pointing at the tombstone so the register can say "Removed in HRMS".
 */
export async function applyHrmsDelete(hrmsId: number, seq: number): Promise<ApplyOutcome> {
  return db.transaction(async (tx) => {
    const now = new Date();
    const [stored] = await tx
      .insert(hrmsExternalManpowerTable)
      .values({ hrmsId, seq, deletedAt: now })
      .onConflictDoUpdate({
        target: hrmsExternalManpowerTable.hrmsId,
        set: { seq, deletedAt: now, receivedAt: now },
        setWhere: sql`${hrmsExternalManpowerTable.seq} < excluded.seq`,
      })
      .returning({ id: hrmsExternalManpowerTable.id });
    if (!stored) return "stale";
    await tx
      .update(manpowerTable)
      .set({ status: "Inactive" })
      .where(and(eq(manpowerTable.hrmsId, hrmsId), ne(manpowerTable.status, "Inactive")));
    return "applied";
  });
}

/**
 * Links placements added in ODOS after their person reached it — a worker put
 * on a second contract, or entered with an IC HRMS already has. Run after
 * every pull, so such a placement follows HRMS within one pull interval.
 */
async function linkNewPlacementsByIc(): Promise<number> {
  const people = await db
    .select()
    .from(hrmsExternalManpowerTable)
    .where(isNull(hrmsExternalManpowerTable.deletedAt));
  const byKey = new Map<string, (typeof people)[number][]>();
  for (const p of people) {
    const key = identityKey(p.icNumber);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), p]);
  }
  // As in linkPlacements: nobody links to a terminated person by IC.
  for (const [key, matches] of byKey)
    if (matches.some((p) => p.lastWorkingDay)) byKey.delete(key);
  const unheld = await unheldPlacementsByKey(db, new Set(people.map((p) => p.hrmsId)));
  let linked = 0;
  for (const [key, matches] of byKey) {
    if (matches.length !== 1) continue;
    const ids = unheld.get(key) ?? [];
    if (ids.length === 0) continue;
    const person = matches[0];
    await db.transaction(async (tx) => {
      await tx.update(manpowerTable).set({ hrmsId: person.hrmsId }).where(inArray(manpowerTable.id, ids));
      await overwritePlacements(tx, storedToRecord(person));
    });
    linked += ids.length;
  }
  return linked;
}

function storedToRecord(p: typeof hrmsExternalManpowerTable.$inferSelect): HrmsRecord {
  const { id: _id, deletedAt: _deletedAt, receivedAt: _receivedAt, ...fields } = p;
  return fields;
}

/* ── Pull ─────────────────────────────────────────────────────────────── */

export type PullResult =
  | {
      ok: true;
      seq: number;
      received: number;
      applied: number;
      unreadable: number;
      deleted: number;
      linkedByIc: number;
      /** Set when the snapshot left out too many people to believe. */
      deletionsWithheld: number;
      /** HRMS Independent Contractor Payroll costs per SRF (lib/icpSrfCosts.ts). */
      icp?: { ok: boolean; received: number; applied: number; error?: string };
      /** HRMS ECS payroll per worker month (lib/ecsPayroll.ts). */
      ecs?: { ok: boolean; received: number; applied: number; waiting: number; error?: string };
      finishedAt: string;
    }
  | { ok: false; error: string; message: string; finishedAt: string };

const PULL_MESSAGES: Record<string, string> = {
  not_configured: "ODOS_SYNC_SECRET is not set in this project's Secrets.",
  no_snapshot_url:
    "The workspace does not pull from the published HRMS (its placement ids are production's). Set HRMS_SNAPSHOT_URL to HRMS's development server to test here.",
  unreachable: "Could not reach HRMS.",
  unauthorized: "HRMS refused ODOS's secret. Check ODOS_SYNC_SECRET is the same in both projects.",
  unexpected_response: "HRMS answered, but not with a snapshot.",
  already_running: "A pull is already running.",
};

function pullFailure(error: string, status?: number): PullResult {
  return {
    ok: false,
    error,
    message: PULL_MESSAGES[error] ?? `HRMS answered ${status ?? "unexpectedly"}.`,
    finishedAt: new Date().toISOString(),
  };
}

let pullRunning = false;

export async function pullFromHrms(): Promise<PullResult> {
  const secret = syncSecret();
  if (!secret) return record(pullFailure("not_configured"));
  const url = snapshotUrl();
  if (!url) return record(pullFailure("no_snapshot_url"));
  if (pullRunning) return pullFailure("already_running");
  pullRunning = true;
  try {
    return record(await pull(url, secret));
  } finally {
    pullRunning = false;
  }
}

async function pull(url: string, secret: string): Promise<PullResult> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${secret}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(PULL_TIMEOUT_MS),
    });
  } catch (err) {
    logger.warn({ err }, "HRMS snapshot request failed");
    return pullFailure("unreachable");
  }
  if (response.status === 401 || response.status === 403) return pullFailure("unauthorized");
  const body = (await response.json().catch(() => null)) as {
    seq?: unknown;
    records?: unknown;
  } | null;
  if (!response.ok || !body || !validSeq(body.seq) || !Array.isArray(body.records)) {
    logger.warn({ status: response.status }, "HRMS snapshot answered unexpectedly");
    return response.ok ? pullFailure("unexpected_response") : pullFailure("http", response.status);
  }
  const seq = body.seq;

  let applied = 0;
  let unreadable = 0;
  const present = new Set<number>();
  for (const raw of body.records) {
    const r = parseHrmsRecord(raw);
    if (!r) {
      unreadable++;
      continue;
    }
    present.add(r.hrmsId);
    if ((await applyHrmsUpsert(r)) === "applied") applied++;
  }

  // A person ODOS has that the snapshot doesn't was deleted in HRMS — unless
  // the snapshot is missing so many that HRMS is more likely broken.
  // Unreadable records can't be told apart from deleted ones, so a snapshot
  // with any is not trusted for deletions either.
  const live = await db
    .select({ hrmsId: hrmsExternalManpowerTable.hrmsId, seq: hrmsExternalManpowerTable.seq })
    .from(hrmsExternalManpowerTable)
    .where(isNull(hrmsExternalManpowerTable.deletedAt));
  const missing = live.filter((p) => !present.has(p.hrmsId) && p.seq < seq);
  const limit = Math.max(MASS_DELETE_MIN, Math.floor(live.length * MASS_DELETE_SHARE));
  let deleted = 0;
  let deletionsWithheld = 0;
  // An empty snapshot while ODOS holds people is HRMS failing, whatever the
  // count — HR deleting everyone would arrive as pushes.
  const emptied = body.records.length === 0 && live.length > 0;
  if (unreadable > 0 || emptied || missing.length > limit) {
    deletionsWithheld = missing.length;
    if (missing.length > 0)
      logger.warn(
        { missing: missing.length, live: live.length, unreadable },
        "HRMS snapshot deletions withheld",
      );
  } else {
    for (const p of missing)
      if ((await applyHrmsDelete(p.hrmsId, seq)) === "applied") deleted++;
  }

  const linkedByIc = await linkNewPlacementsByIc();
  // The ICP costs ride on the same pull, so a missed push is repaired with
  // everything else. Its failure is reported, never fatal to the manpower pull.
  const icp = await pullIcpSnapshot(url, secret, PULL_TIMEOUT_MS).catch((err) => {
    logger.warn({ err }, "HRMS ICP snapshot failed");
    return { ok: false, received: 0, applied: 0, error: "failed" };
  });
  const ecs = await pullEcsSnapshot(url, secret, PULL_TIMEOUT_MS).catch((err) => {
    logger.warn({ err }, "HRMS ECS payroll snapshot failed");
    return { ok: false, received: 0, applied: 0, waiting: 0, error: "failed" };
  });
  logger.info(
    { seq, received: body.records.length, applied, unreadable, deleted, linkedByIc, deletionsWithheld },
    "HRMS snapshot applied",
  );
  return {
    ok: true,
    seq,
    received: body.records.length,
    applied,
    unreadable,
    deleted,
    linkedByIc,
    deletionsWithheld,
    icp,
    ecs,
    finishedAt: new Date().toISOString(),
  };
}

/* ── State for the settings panel ─────────────────────────────────────── */

// In memory, like the realtime locks: a restart forgets it, and the next
// push or pull fills it in again.
export const hrmsSyncState: {
  lastPush: { event: string; outcome: string; at: string } | null;
  lastPull: PullResult | null;
} = { lastPush: null, lastPull: null };

function record(result: PullResult): PullResult {
  hrmsSyncState.lastPull = result;
  return result;
}

let timer: NodeJS.Timeout | null = null;

/**
 * Pulls on a timer — production only. The workspace database is not the
 * published one, and HRMS's snapshot names production placement ids; pulled
 * into the workspace they would link the wrong rows.
 */
export function startHrmsPullTimer(): void {
  if (timer || process.env["NODE_ENV"] !== "production" || !syncConfigured()) return;
  const run = () => {
    pullFromHrms().catch((err) => logger.error({ err }, "HRMS pull failed"));
  };
  setTimeout(run, 60 * 1000).unref();
  timer = setInterval(run, PULL_INTERVAL_MS);
  timer.unref();
}
