import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { db, safeManhoursTable, insertSafeManhoursSchema, contractsTable } from "@workspace/db";
import { requireOperationOrSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hse/safe-manhours", requireOperationOrSuperAdmin);

// Only the fields the grid actually needs — not the full contract record.
router.get("/hse/safe-manhours/contracts", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: contractsTable.id,
      ctrNumber: contractsTable.ctrNumber,
      plant: contractsTable.plant,
      contractStartDate: contractsTable.contractStartDate,
      contractEndDate: contractsTable.contractEndDate,
      cancelled: contractsTable.cancelled,
    })
    .from(contractsTable);
  res.json(rows);
});

router.get("/hse/safe-manhours", async (_req, res): Promise<void> => {
  const rows = await db.select().from(safeManhoursTable);
  res.json(rows);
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
  const [saved] = await db
    .insert(safeManhoursTable)
    .values(values)
    .onConflictDoUpdate({
      target: [safeManhoursTable.contractId, safeManhoursTable.year, safeManhoursTable.month],
      set: { manhours: values.manhours, updatedAt: sql`now()` },
    })
    .returning();

  res.status(200).json(saved);
});

export default router;
