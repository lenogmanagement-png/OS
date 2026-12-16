import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import {
  db,
  contractsTable,
  hrmsEcsPayrollMonthsTable,
  hrmsExternalManpowerTable,
  hrPayrollSummaryLinesTable,
  manpowerTable,
  type HrPayrollAdjustment,
} from "@workspace/db";
import { logger } from "./logger";

/* ── HRMS ECS payroll → Payroll Summary ───────────────────────────────────
   HRMS runs External Contract Staff payroll through its ECS Payroll Review &
   Approval (the SOP): the Infotech payroll summary is uploaded per contract
   and phase (Basic Salary, then OT), and Prepared By → Reviewed By →
   Approved By is signed there. Once a worker's Basic and OT have both passed
   the Reviewer, HRMS sends that worker's month here with the two added
   together, on the same signed channel as the external manpower push
   (event "ecs_payroll_month.upserted", routes/hrmsSync.ts). It sends it again
   when the Approver approves or rejects.

   Agreed with Jason on 16 Dec 2026:
   - CM users no longer key or upload ECS payroll: it arrives from HRMS.
   - Every payroll figure comes across; the CM user picks which month's
     salary goes into an SRF (the MCS cost sheet's payroll picker).
   - The row carries HRMS's tag: Reviewed, Approved or Rejected.
   - The contract is the ODOS master contract HR linked to the ECS contract
     code in HRMS (odosContractId). The Infotech code (C26-015) is Lenog's own
     and never appears in ODOS, which numbers contracts by the client's
     reference; a record without a link falls back to a ctrNumber match.

   The row is written onto the worker's placement on that contract. A
   placement is created when HRMS's person has none there yet. A record whose
   contract is not in ODOS is kept in hrms_ecs_payroll_months and placed on
   the next pull once the contract exists. */

export const ECS_STATUSES = ["reviewed", "approved", "rejected"] as const;
export type EcsStatus = (typeof ECS_STATUSES)[number];

export interface EcsMonthRecord {
  workerMonthId: number;
  seq: number;
  hrmsManpowerId: number;
  code: string;
  name: string;
  year: number;
  month: number;
  contractCode: string;
  contractName: string;
  /** The ODOS master contract HRMS linked this code to. */
  odosContractId: number | null;
  status: EcsStatus;
  basicReference: string;
  otReference: string;
  figures: Record<string, number>;
  raw: Record<string, unknown>;
}

const positiveInt = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;
const text = (v: unknown, max = 250) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const amount = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(typeof v === "string" ? v.trim() : NaN);
  return Number.isFinite(n) && Math.abs(n) < 1e12 ? Math.round(n * 100) / 100 : 0;
};

/** Lenient: HRMS retries anything refused, forever, so only a record with no key is refused. */
export function parseEcsMonthRecord(raw: unknown): EcsMonthRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const workerMonthId = positiveInt(r["workerMonthId"]);
  const seq = r["seq"];
  if (workerMonthId == null || typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0)
    return null;
  const year = positiveInt(r["year"]) ?? 0;
  const month = positiveInt(r["month"]) ?? 0;
  const status = ECS_STATUSES.includes(r["status"] as EcsStatus) ? (r["status"] as EcsStatus) : "reviewed";
  const figuresRaw = (r["figures"] && typeof r["figures"] === "object" ? r["figures"] : {}) as Record<string, unknown>;
  const figures: Record<string, number> = {};
  for (const [k, v] of Object.entries(figuresRaw).slice(0, 60)) figures[k] = amount(v);
  const part = (v: unknown) =>
    text((v && typeof v === "object" ? (v as Record<string, unknown>)["reference"] : "") ?? "", 40);
  return {
    workerMonthId,
    seq,
    hrmsManpowerId: positiveInt(r["hrmsManpowerId"]) ?? 0,
    code: text(r["code"], 60),
    name: text(r["name"]),
    year,
    month,
    contractCode: text(r["contractCode"], 60).toUpperCase(),
    contractName: text(r["contractName"]),
    odosContractId: positiveInt(r["odosContractId"]),
    status,
    basicReference: part(r["basic"]),
    otReference: part(r["ot"]),
    figures,
    raw: r,
  };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const money = (n: number) => n.toFixed(2);

/** The Payroll Summary columns for one ECS month, from Infotech's. */
export function ecsLineValues(r: EcsMonthRecord) {
  const f = (k: string) => r.figures[k] ?? 0;
  const additions: HrPayrollAdjustment[] = [
    { label: "Shift Allowance", amount: f("shift") },
    { label: "Allowance", amount: f("allowanceAdd") },
    { label: "Bonus", amount: f("bonus") },
  ].filter((a) => a.amount !== 0);
  const deductions: HrPayrollAdjustment[] = [{ label: "No Pay", amount: f("noPay") }].filter(
    (a) => a.amount !== 0,
  );
  return {
    empCode: r.code || null,
    basicSalary: money(f("totSal")),
    otNormal: money(f("otAmt")),
    otSunPh: money(f("restPh")),
    empEpf: money(f("epfEmp")),
    empSocso: money(f("socsoEmp")),
    empEis: money(f("eisEmp")),
    pcb: money(f("pcbEmp")),
    emplyrEpf: money(f("epfEmplyr")),
    emplyrSocso: money(f("socsoEmplyr")),
    emplyrEis: money(f("eisEmplyr")),
    hrdf: money(f("hrdf")),
    otherDeduction: money(f("ded")),
    skbbk: money(f("skbbk")),
    zakat: money(f("zakat")),
    cp38: money(f("cp38")),
    additions,
    deductions,
    ecsWorkerMonthId: r.workerMonthId,
    ecsStatus: r.status,
    ecsSource: {
      code: r.code,
      name: r.name,
      contractCode: r.contractCode,
      contractName: r.contractName,
      basicReference: r.basicReference,
      otReference: r.otReference,
      status: r.status,
      seq: r.seq,
      infotech: r.figures,
    },
    importedAt: new Date(),
    importedFrom: `HRMS ECS payroll ${[r.basicReference, r.otReference].filter(Boolean).join(" + ")}`.slice(0, 200),
  };
}

/** The linked master contract, else the master contract whose ctrNumber is this code. */
async function contractFor(tx: Tx, code: string, odosContractId: number | null) {
  if (odosContractId) {
    const [linked] = await tx
      .select({ id: contractsTable.id })
      .from(contractsTable)
      .where(and(eq(contractsTable.id, odosContractId), isNull(contractsTable.parentContractId)));
    if (linked) return linked;
  }
  if (!code) return null;
  const [c] = await tx
    .select({ id: contractsTable.id })
    .from(contractsTable)
    .where(
      and(
        isNull(contractsTable.parentContractId),
        sql`upper(trim(${contractsTable.ctrNumber})) = ${code}`,
      ),
    )
    .orderBy(asc(contractsTable.id))
    .limit(1);
  return c ?? null;
}

/** The worker's placement on that contract, created when HRMS's person has none there. */
async function placementFor(tx: Tx, r: EcsMonthRecord, contractId: number): Promise<number> {
  const existing = await tx
    .select({ id: manpowerTable.id, status: manpowerTable.status })
    .from(manpowerTable)
    .where(
      and(
        eq(manpowerTable.hrmsId, r.hrmsManpowerId),
        eq(manpowerTable.contractId, contractId),
        isNull(manpowerTable.discardedAt),
      ),
    )
    .orderBy(asc(manpowerTable.id));
  const live = existing.find((p) => p.status === "Active") ?? existing[0];
  if (live) return live.id;
  const [person] = await tx
    .select()
    .from(hrmsExternalManpowerTable)
    .where(eq(hrmsExternalManpowerTable.hrmsId, r.hrmsManpowerId));
  const [created] = await tx
    .insert(manpowerTable)
    .values({
      contractId,
      name: person?.name || r.name || null,
      nric: person?.icNumber || null,
      position: person?.position || "External Contract Staff",
      attachedTo: person?.attachedToName ?? null,
      contractOwner: person?.contractPic ?? null,
      status: "Active",
      hrmsId: r.hrmsManpowerId,
    })
    .returning({ id: manpowerTable.id });
  logger.info({ manpowerId: created.id, contractId, hrmsId: r.hrmsManpowerId }, "ECS payroll placement created");
  return created.id;
}

/** Writes the month onto its placement. Returns the placement, or why it could not. */
async function place(
  tx: Tx,
  r: EcsMonthRecord,
  previous: { manpowerId: number | null; periodYear: number | null; periodMonth: number | null } | null,
): Promise<{ manpowerId: number | null; problem: string | null }> {
  if (!r.hrmsManpowerId || !r.year || r.month < 1 || r.month > 12)
    return { manpowerId: null, problem: "The record names no worker or month." };
  const contract = await contractFor(tx, r.contractCode, r.odosContractId);
  if (!contract)
    return {
      manpowerId: null,
      problem: r.odosContractId
        ? `The contract linked to ${r.contractCode || "(none)"} (ODOS id ${r.odosContractId}) is not a master contract in Contract Management.`
        : `Contract ${r.contractCode || "(none)"} is not linked to a Contract Management contract in HRMS.`,
    };
  const manpowerId = await placementFor(tx, r, contract.id);
  // Moved to another placement or month: take the old copy away, but only
  // the one this record wrote.
  if (
    previous?.manpowerId &&
    (previous.manpowerId !== manpowerId ||
      previous.periodYear !== r.year ||
      previous.periodMonth !== r.month)
  )
    await tx
      .delete(hrPayrollSummaryLinesTable)
      .where(
        and(
          eq(hrPayrollSummaryLinesTable.manpowerId, previous.manpowerId),
          eq(hrPayrollSummaryLinesTable.ecsWorkerMonthId, r.workerMonthId),
        ),
      );
  const values = ecsLineValues(r);
  await tx
    .insert(hrPayrollSummaryLinesTable)
    .values({ periodYear: r.year, periodMonth: r.month, manpowerId, ...values })
    .onConflictDoUpdate({
      target: [
        hrPayrollSummaryLinesTable.periodYear,
        hrPayrollSummaryLinesTable.periodMonth,
        hrPayrollSummaryLinesTable.manpowerId,
      ],
      set: values,
    });
  return { manpowerId, problem: null };
}

/** Applies a record when its seq is newer than the stored one. */
export async function applyEcsMonth(r: EcsMonthRecord): Promise<"applied" | "stale" | "unplaced"> {
  return db.transaction(async (tx) => {
    const [previous] = await tx
      .select()
      .from(hrmsEcsPayrollMonthsTable)
      .where(eq(hrmsEcsPayrollMonthsTable.workerMonthId, r.workerMonthId))
      .for("update");
    if (previous && previous.seq >= r.seq) return "stale";
    const placed = await place(tx, r, previous ?? null);
    const values = {
      workerMonthId: r.workerMonthId,
      seq: r.seq,
      record: r.raw,
      manpowerId: placed.manpowerId,
      periodYear: r.year || null,
      periodMonth: r.month || null,
      problem: placed.problem,
      receivedAt: new Date(),
    };
    await tx
      .insert(hrmsEcsPayrollMonthsTable)
      .values(values)
      .onConflictDoUpdate({ target: hrmsEcsPayrollMonthsTable.workerMonthId, set: values });
    if (placed.problem)
      logger.warn({ workerMonthId: r.workerMonthId, problem: placed.problem }, "ECS payroll month not placed");
    return placed.problem ? "unplaced" : "applied";
  });
}

/** Tries again every record that could not be placed (say, its contract was added since). */
export async function placeWaitingEcsMonths(): Promise<number> {
  const waiting = await db
    .select()
    .from(hrmsEcsPayrollMonthsTable)
    .where(isNotNull(hrmsEcsPayrollMonthsTable.problem));
  let placed = 0;
  for (const w of waiting) {
    const r = parseEcsMonthRecord({ ...w.record, seq: w.seq });
    if (!r) continue;
    const done = await db.transaction(async (tx) => {
      const result = await place(tx, r, null);
      await tx
        .update(hrmsEcsPayrollMonthsTable)
        .set({ manpowerId: result.manpowerId, problem: result.problem })
        .where(
          and(
            eq(hrmsEcsPayrollMonthsTable.workerMonthId, w.workerMonthId),
            eq(hrmsEcsPayrollMonthsTable.seq, w.seq),
          ),
        );
      return !result.problem;
    });
    if (done) placed++;
  }
  return placed;
}

/** The ECS snapshot sits beside the external manpower one on HRMS. */
export function ecsSnapshotUrl(manpowerSnapshotUrl: string): string | null {
  return /\/external-manpower\/?$/.test(manpowerSnapshotUrl)
    ? manpowerSnapshotUrl.replace(/external-manpower\/?$/, "ecs-payroll-months")
    : null;
}

export async function pullEcsSnapshot(
  manpowerSnapshotUrl: string,
  secret: string,
  timeoutMs: number,
): Promise<{ ok: boolean; received: number; applied: number; waiting: number; error?: string }> {
  const url = ecsSnapshotUrl(manpowerSnapshotUrl);
  if (!url) return { ok: false, received: 0, applied: 0, waiting: 0, error: "no_ecs_url" };
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${secret}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    logger.warn({ err }, "HRMS ECS payroll snapshot request failed");
    return { ok: false, received: 0, applied: 0, waiting: 0, error: "unreachable" };
  }
  // An HRMS that predates ECS payroll approval answers 404: nothing to apply.
  if (response.status === 404) return { ok: true, received: 0, applied: 0, waiting: 0 };
  const body = (await response.json().catch(() => null)) as { records?: unknown } | null;
  if (!response.ok || !body || !Array.isArray(body.records))
    return { ok: false, received: 0, applied: 0, waiting: 0, error: `http_${response.status}` };
  let applied = 0;
  for (const raw of body.records) {
    const r = parseEcsMonthRecord(raw);
    if (r && (await applyEcsMonth(r)) === "applied") applied++;
  }
  applied += await placeWaitingEcsMonths();
  const [w] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(hrmsEcsPayrollMonthsTable)
    .where(isNotNull(hrmsEcsPayrollMonthsTable.problem));
  return { ok: true, received: body.records.length, applied, waiting: w?.n ?? 0 };
}

/** For the settings panel: how many months arrived, and which are waiting. */
export async function ecsPayrollStatus() {
  try {
    const rows = await db
      .select({
        total: sql<number>`count(*)::int`,
        waiting: sql<number>`(count(*) filter (where ${hrmsEcsPayrollMonthsTable.problem} is not null))::int`,
      })
      .from(hrmsEcsPayrollMonthsTable);
    const problems = await db
      .select({ problem: hrmsEcsPayrollMonthsTable.problem })
      .from(hrmsEcsPayrollMonthsTable)
      .where(isNotNull(hrmsEcsPayrollMonthsTable.problem))
      .limit(5);
    return {
      received: rows[0]?.total ?? 0,
      waiting: rows[0]?.waiting ?? 0,
      problems: [...new Set(problems.map((p) => p.problem!))],
    };
  } catch {
    return null;
  }
}
