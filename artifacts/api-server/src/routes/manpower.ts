import { Router, type IRouter } from "express";
import { eq, and, isNull, isNotNull, desc, inArray } from "drizzle-orm";
import {
  db,
  manpowerTable,
  employeesTable,
  manpowerPersonalDetailsTable,
  hrmsExternalManpowerTable,
  HRMS_OWNED_MANPOWER_FIELDS,
  ageFromNric,
  ageFrom,
} from "@workspace/db";
import { requireContractSuperAdmin } from "../middlewares/auth";
import { manpowerContractPeriodError } from "../../../../lib/db/src/manpower-contract-period";
import { todayMyt } from "@workspace/db/manpower-activity";

const router: IRouter = Router();

function getRawId(req: { params: Record<string, string | string[] | undefined> }): string {
  const id = req.params["id"];
  return (Array.isArray(id) ? id[0] : id) ?? "";
}

const toNumOrNull = (v: unknown): number | null =>
  v == null ? null : Number(v);

// Postgres numeric columns come back from the driver as strings (to avoid
// float precision loss) — convert them to real numbers before they ever
// reach the frontend, otherwise arithmetic like Claim Rate (item rate +
// markup) silently does string concatenation instead of addition.
function computeManpower(
  row: typeof manpowerTable.$inferSelect,
  linked?: LinkedIdentity,
  hrms?: Map<number, HrmsLink>,
) {
  return {
    ...row,
    ...manpowerIdentity(row.nric, linked),
    hrmsLink: row.hrmsId == null ? null : (hrms?.get(row.hrmsId) ?? null),
    contractItemRate: toNumOrNull(row.contractItemRate),
    claimMarkup: toNumOrNull(row.claimMarkup),
    salary: toNumOrNull(row.salary),
    basicCosting: toNumOrNull(row.basicCosting),
    profitMargin: toNumOrNull(row.profitMargin),
  };
}

/**
 * The NRIC and age a manpower row shows. Exported so the HR Overall Manpower
 * Database reads a worker's IC exactly as their contract's list does.
 */
export function manpowerIdentity(
  ownNric: string | null,
  linked?: LinkedIdentity,
): { nric: string | null; age: number | null } {
  // The same IC gets recorded in three different places, and the NRIC / Age
  // column has to show it wherever the user actually typed it:
  //   1. `manpower.nric` — the column the Active Manpower row edits directly.
  //   2. the linked `employees` row — what the HRMS link is for; the schema
  //      comment on `manpower.employeeId` already says reads should prefer
  //      the joined employee and fall back to the local column.
  //   3. `manpower_personal_details.ic_passport_no` — the Personal Details
  //      dialog's "IC / Passport No" field.
  // Own value first so an edit made here always wins over an inherited one.
  const nric = firstFilled(ownNric, linked?.employeeNric, linked?.icPassportNo);
  return {
    nric,
    // Derived on every read, never stored — see ageFromNric. A linked
    // employee has a real date of birth, which beats guessing the century
    // from an IC, so it is only used when the IC can't be read (a passport
    // number, for instance).
    age: ageFromNric(nric) ?? ageFrom(linked?.employeeDob ?? null),
  };
}

/**
 * Where a placement stands with HRMS (lib/hrmsSync.ts): "linked" — HRMS owns
 * `HRMS_OWNED_MANPOWER_FIELDS` on it, so the editor shows them read-only —
 * or "removed", HRMS deleted the person and the sync made the row Inactive.
 */
export type HrmsLink = "linked" | "removed";

export async function hrmsLinks(hrmsIds: (number | null)[]): Promise<Map<number, HrmsLink>> {
  const ids = [...new Set(hrmsIds.filter((id): id is number => id != null))];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ hrmsId: hrmsExternalManpowerTable.hrmsId, deletedAt: hrmsExternalManpowerTable.deletedAt })
    .from(hrmsExternalManpowerTable)
    .where(inArray(hrmsExternalManpowerTable.hrmsId, ids));
  return new Map(rows.map((r) => [r.hrmsId, r.deletedAt ? "removed" : "linked"]));
}

export type LinkedIdentity = {
  employeeNric: string | null;
  employeeDob: string | null;
  icPassportNo: string | null;
};

const firstFilled = (...vals: (string | null | undefined)[]): string | null => {
  for (const v of vals) if (v != null && String(v).trim() !== "") return v;
  return null;
};

/**
 * The identity columns a manpower row can inherit, keyed by manpower id.
 *
 * Deliberately narrow: `manpower_personal_details` holds bank details and
 * emergency contacts that the Active Manpower list has no business fetching
 * (see the comment on that table), so only the one IC column is read.
 *
 * Without a contract id it covers every contract — the HR Overall Manpower
 * Database's case.
 */
export async function linkedIdentities(
  contractId?: number,
): Promise<Map<number, LinkedIdentity>> {
  const rows = await db
    .select({
      id: manpowerTable.id,
      employeeNric: employeesTable.nric,
      employeeDob: employeesTable.dateOfBirth,
      icPassportNo: manpowerPersonalDetailsTable.icPassportNo,
    })
    .from(manpowerTable)
    .leftJoin(employeesTable, eq(employeesTable.id, manpowerTable.employeeId))
    .leftJoin(
      manpowerPersonalDetailsTable,
      eq(manpowerPersonalDetailsTable.manpowerId, manpowerTable.id),
    )
    .where(
      contractId == null ? undefined : eq(manpowerTable.contractId, contractId),
    );

  return new Map(
    rows.map((r) => [
      r.id,
      {
        employeeNric: r.employeeNric,
        employeeDob: r.employeeDob,
        icPassportNo: r.icPassportNo,
      },
    ]),
  );
}

// List manpower for a contract
router.get("/contracts/:id/manpower", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const rows = await db
    .select()
    .from(manpowerTable)
    .where(
      and(
        eq(manpowerTable.contractId, contractId),
        isNull(manpowerTable.discardedAt),
      ),
    )
    .orderBy(manpowerTable.createdAt);
  const [linked, hrms] = await Promise.all([
    linkedIdentities(contractId),
    hrmsLinks(rows.map((r) => r.hrmsId)),
  ]);
  res.json(rows.map((r) => computeManpower(r, linked.get(r.id), hrms)));
});

// Create manpower record
router.post("/contracts/:id/manpower", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { discardedAt: _discardedAt, hrmsId: _hrmsId, ...body } = req.body as Record<string, unknown>;
  const [row] = await db
    .insert(manpowerTable)
    .values({ ...body, contractId } as any)
    .returning();
  res.status(201).json(computeManpower(row));
});

// Update manpower record
router.patch("/manpower/:id", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  // These handlers spread the body straight through, so the only guard
  // against an ordinary edit hiding a record (or linking it to HRMS) is to
  // drop the key here.
  const {
    discardedAt: _discardedAt,
    hrmsId: _hrmsId,
    inactiveFrom: _inactiveFrom,
    inactiveSource: _inactiveSource,
    ...body
  } = req.body as Record<string, unknown>;
  const [existing] = await db
    .select({
      hrmsId: manpowerTable.hrmsId,
      contractStartDate: manpowerTable.contractStartDate,
      contractEndDate: manpowerTable.contractEndDate,
      status: manpowerTable.status,
      inactiveFrom: manpowerTable.inactiveFrom,
      inactiveSource: manpowerTable.inactiveSource,
    })
    .from(manpowerTable)
    .where(eq(manpowerTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  // On a row HRMS holds, its fields come from HRMS alone: the next sync
  // would overwrite an edit made here, so it is not taken. The editor shows
  // them read-only; this covers anything that sends the whole row anyway.
  const hrms = await hrmsLinks([existing.hrmsId]);
  if (existing.hrmsId != null && hrms.get(existing.hrmsId) === "linked")
    for (const field of HRMS_OWNED_MANPOWER_FIELDS) delete body[field];

  // Status carries a date since 2026-12-14 (lib/db/src/manpowerActivity.ts).
  const wasActive = (existing.status || "Active") === "Active";
  if (body["status"] === "Active" && !wasActive) {
    // A termination HRMS made is undone in HRMS; the next sync would undo an
    // undo made here.
    if (existing.inactiveSource === "hrms_termination") {
      res.status(409).json({
        error: "This worker was terminated in HRMS. Undo the termination there.",
      });
      return;
    }
    body["inactiveFrom"] = null;
    body["inactiveSource"] = null;
  } else if (body["status"] === "Inactive" && wasActive && !existing.inactiveFrom) {
    // Made Inactive by hand today: they stay in this month and leave from the
    // next. A super admin can correct the date in the Overall Manpower
    // Database.
    body["inactiveFrom"] = todayMyt();
    body["inactiveSource"] = "manual";
  }
  if ("contractStartDate" in body || "contractEndDate" in body) {
    const error = manpowerContractPeriodError(
      "contractStartDate" in body ? body.contractStartDate : existing.contractStartDate,
      "contractEndDate" in body ? body.contractEndDate : existing.contractEndDate,
    );
    if (error) {
      res.status(400).json({ error });
      return;
    }
  }
  if (Object.keys(body).length === 0) {
    const [row] = await db.select().from(manpowerTable).where(eq(manpowerTable.id, id));
    res.json(computeManpower(row, undefined, hrms));
    return;
  }
  const [row] = await db
    .update(manpowerTable)
    .set(body as any)
    .where(eq(manpowerTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(computeManpower(row, undefined, hrms));
});

// Delete manpower record
router.delete("/manpower/:id", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [row] = await db
    .delete(manpowerTable)
    .where(eq(manpowerTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.sendStatus(204);
});

/**
 * Discard all manpower records for a contract.
 *
 * Soft, not a DELETE: every row in the batch gets the same `discardedAt`
 * stamp, which both hides it from the list and gives the undo something to
 * restore. Ids survive, so a Manpower Account still resolves its
 * `linkedManpowerId` after a restore.
 */
router.delete("/contracts/:id/manpower", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  // One shared timestamp for the whole batch — computed here, not per row,
  // so it identifies exactly this discard when restoring.
  const discardedAt = new Date();
  const discarded = await db
    .update(manpowerTable)
    .set({ discardedAt })
    .where(
      and(
        eq(manpowerTable.contractId, contractId),
        isNull(manpowerTable.discardedAt),
      ),
    )
    .returning({ id: manpowerTable.id });
  res.json({
    deleted: discarded.length,
    discardedAt: discardedAt.toISOString(),
  });
});

/**
 * Every discard still available to undo, newest first.
 *
 * All of them, not just the last one: a discard does not expire, so one made
 * an hour or a month ago is still restorable, and the UI needs the list to
 * offer them. `discardedAt`/`count` at the top level describe the most
 * recent batch, which is what the one-click undo restores.
 */
router.get("/contracts/:id/manpower/discarded", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const rows = await db
    .select({ discardedAt: manpowerTable.discardedAt })
    .from(manpowerTable)
    .where(
      and(
        eq(manpowerTable.contractId, contractId),
        isNotNull(manpowerTable.discardedAt),
      ),
    )
    .orderBy(desc(manpowerTable.discardedAt));

  const byBatch = new Map<string, number>();
  for (const r of rows) {
    const iso = r.discardedAt!.toISOString();
    byBatch.set(iso, (byBatch.get(iso) ?? 0) + 1);
  }
  const batches = [...byBatch].map(([discardedAt, count]) => ({ discardedAt, count }));

  res.json({
    batches,
    discardedAt: batches[0]?.discardedAt ?? null,
    count: batches[0]?.count ?? 0,
    totalDiscarded: rows.length,
  });
});

/**
 * Undo a discard. Restores one batch — the one named by `discardedAt`, or
 * the most recent if none is given. Restoring by batch rather than "every
 * discarded row" means undoing today's discard can't silently resurrect one
 * from last month.
 */
router.post("/contracts/:id/manpower/restore", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }

  const raw = (req.body ?? {}).discardedAt;
  let batch: Date;
  if (raw != null) {
    batch = new Date(String(raw));
    if (Number.isNaN(batch.getTime())) {
      res.status(400).json({ error: "discardedAt is not a valid timestamp" });
      return;
    }
  } else {
    const [latest] = await db
      .select({ discardedAt: manpowerTable.discardedAt })
      .from(manpowerTable)
      .where(
        and(
          eq(manpowerTable.contractId, contractId),
          isNotNull(manpowerTable.discardedAt),
        ),
      )
      .orderBy(desc(manpowerTable.discardedAt))
      .limit(1);
    if (!latest?.discardedAt) {
      res.status(404).json({ error: "There is nothing to restore." });
      return;
    }
    batch = latest.discardedAt;
  }

  const restored = await db
    .update(manpowerTable)
    .set({ discardedAt: null })
    .where(
      and(
        eq(manpowerTable.contractId, contractId),
        eq(manpowerTable.discardedAt, batch),
      ),
    )
    .returning({ id: manpowerTable.id });

  if (restored.length === 0) {
    res.status(404).json({ error: "That discard has already been restored." });
    return;
  }
  res.json({ restored: restored.length });
});

export default router;
