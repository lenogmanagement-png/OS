import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, scheduleOfRatesTable } from "@workspace/db";
import { requireContractSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function getRawId(req: { params: Record<string, string | string[] | undefined> }): string {
  const id = req.params["id"];
  return (Array.isArray(id) ? id[0] : id) ?? "";
}

const toNumOrNull = (v: unknown): number | null =>
  v == null ? null : Number(v);

// Same fix as manpower.ts — Postgres numeric columns come back as strings.
function computeSor(row: typeof scheduleOfRatesTable.$inferSelect) {
  return {
    ...row,
    hourlyNormal: toNumOrNull(row.hourlyNormal),
    dailyNormal: toNumOrNull(row.dailyNormal),
    monthlyRate: toNumOrNull(row.monthlyRate),
    otHourlyNormal: toNumOrNull(row.otHourlyNormal),
    otHourlySunday: toNumOrNull(row.otHourlySunday),
  };
}

// List SoR for a contract
router.get("/contracts/:id/sor", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const rows = await db
    .select()
    .from(scheduleOfRatesTable)
    .where(eq(scheduleOfRatesTable.contractId, contractId))
    .orderBy(scheduleOfRatesTable.createdAt);
  res.json(rows.map(computeSor));
});

// Create SoR entry
router.post("/contracts/:id/sor", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const [row] = await db
    .insert(scheduleOfRatesTable)
    .values({ ...body, contractId } as any)
    .returning();
  res.status(201).json(computeSor(row));
});

// Update SoR entry
router.patch("/sor/:id", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const [row] = await db
    .update(scheduleOfRatesTable)
    .set(body as any)
    .where(eq(scheduleOfRatesTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(computeSor(row));
});

// Delete SoR entry
router.delete("/sor/:id", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [row] = await db
    .delete(scheduleOfRatesTable)
    .where(eq(scheduleOfRatesTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.sendStatus(204);
});

// Discard all SoR entries for a contract
router.delete("/contracts/:id/sor", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const deleted = await db
    .delete(scheduleOfRatesTable)
    .where(eq(scheduleOfRatesTable.contractId, contractId))
    .returning({ id: scheduleOfRatesTable.id });
  res.json({ deleted: deleted.length });
});

export default router;
