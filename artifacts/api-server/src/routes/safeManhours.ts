import { Router, type IRouter } from "express";
import { sql, isNull, eq } from "drizzle-orm";
import {
  db,
  safeManhoursTable,
  insertSafeManhoursSchema,
  safeManhoursProjectsTable,
  insertSafeManhoursProjectSchema,
  contractsTable,
} from "@workspace/db";
import {
  requireOperationOrSuperAdmin,
  canDeleteHseRecord,
} from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hse/safe-manhours", requireOperationOrSuperAdmin);

// Only the fields the grid actually needs — not the full contract record.
// The contract list here is the Contract Management list, not a copy of it —
// same `contracts` table, and restricted the same way that module restricts
// it: master contracts only. `contracts` is self-referencing, so an
// unfiltered select also returns every SRF child (the overwhelming majority
// of the table), which is not what "a contract" means to anyone entering
// manhours. Description comes along so rows read the way they do in Contract
// Management, where it is the primary label and the CTR number the fallback.
router.get("/hse/safe-manhours/contracts", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: contractsTable.id,
      ctrNumber: contractsTable.ctrNumber,
      description: contractsTable.description,
      client: contractsTable.client,
      plant: contractsTable.plant,
      contractStartDate: contractsTable.contractStartDate,
      contractEndDate: contractsTable.contractEndDate,
      cancelled: contractsTable.cancelled,
    })
    .from(contractsTable)
    .where(isNull(contractsTable.parentContractId));
  res.json(rows);
});

router.get("/hse/safe-manhours", async (_req, res): Promise<void> => {
  const rows = await db.select().from(safeManhoursTable);
  res.json(rows);
});

// ── Grid rows: HSE annotations on contracts, plus HSE-added contracts ──

router.get("/hse/safe-manhours/projects", async (_req, res): Promise<void> => {
  const rows = await db.select().from(safeManhoursProjectsTable);
  res.json(rows);
});

/**
 * Creates a contract that has no Contract Management record. Linked rows are
 * never created here — they appear the moment someone annotates a contract,
 * through the upsert below.
 */
router.post("/hse/safe-manhours/projects", async (req, res): Promise<void> => {
  const parsed = insertSafeManhoursProjectSchema.safeParse({
    ...req.body,
    contractId: null,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!canDeleteHseRecord(req.user!) && parsed.data.projectStatus) {
    res.status(403).json({
      error: "Setting the project status is restricted to HSE super admins.",
    });
    return;
  }
  const [created] = await db
    .insert(safeManhoursProjectsTable)
    .values(parsed.data)
    .returning();
  res.status(201).json(created);
});

/**
 * Upserts the annotations for one grid row. A row linked to a contract may
 * not exist yet — the first edit creates it — so this is a single upsert
 * keyed on contractId rather than a PATCH against an id the client can't know.
 *
 * projectStatus is the one field with its own gate: it is HSE's statement of
 * whether the work is running, so only an HSE super admin may set it. Sending
 * it as anyone else is refused outright rather than silently dropped, so the
 * client is never told a change was saved when it wasn't.
 */
router.patch("/hse/safe-manhours/projects", async (req, res): Promise<void> => {
  const { contractId, projectId, ...rest } = req.body ?? {};

  if (rest.projectStatus !== undefined && !canDeleteHseRecord(req.user!)) {
    res.status(403).json({
      error: "Editing the project status is restricted to HSE super admins.",
    });
    return;
  }

  const fields = {
    location: rest.location ?? null,
    subLocation: rest.subLocation ?? null,
    remark: rest.remark ?? null,
    ...(rest.projectStatus !== undefined
      ? { projectStatus: rest.projectStatus }
      : {}),
    updatedAt: sql`now()`,
  };

  if (projectId != null) {
    const [updated] = await db
      .update(safeManhoursProjectsTable)
      .set(fields)
      .where(eq(safeManhoursProjectsTable.id, Number(projectId)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "Row not found" });
      return;
    }
    res.json(updated);
    return;
  }

  if (contractId == null) {
    res.status(400).json({ error: "contractId or projectId is required" });
    return;
  }

  const [saved] = await db
    .insert(safeManhoursProjectsTable)
    .values({ contractId: Number(contractId), ...fields } as any)
    .onConflictDoUpdate({
      target: [safeManhoursProjectsTable.contractId],
      set: fields,
    })
    .returning();
  res.json(saved);
});

// Upsert — saving the same contract/year/month again edits the figure
// in place rather than erroring or creating a duplicate row.
router.post("/hse/safe-manhours", async (req, res): Promise<void> => {
  const parsed = insertSafeManhoursSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // Drizzle numeric columns expect string values; coerce before insert.
  const values = { ...parsed.data, manhours: String(parsed.data.manhours) };

  // The conflict target has to match a real unique constraint, and the table
  // has two — one keyed on contractId for Contract Management rows, one on
  // projectId for HSE-added ones. Naming the wrong one raises a Postgres
  // error rather than silently inserting a duplicate, so pick by which key
  // this entry actually carries.
  const target =
    values.projectId != null
      ? [
          safeManhoursTable.projectId,
          safeManhoursTable.year,
          safeManhoursTable.month,
          safeManhoursTable.workforceType,
        ]
      : [
          safeManhoursTable.contractId,
          safeManhoursTable.year,
          safeManhoursTable.month,
          safeManhoursTable.workforceType,
        ];

  const [saved] = await db
    .insert(safeManhoursTable)
    .values(values)
    .onConflictDoUpdate({
      target,
      set: { manhours: values.manhours, updatedAt: sql`now()` },
    })
    .returning();

  res.status(200).json(saved);
});

export default router;
