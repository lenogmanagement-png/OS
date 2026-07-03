import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, scheduleOfRatesTable } from "@workspace/db";

const router: IRouter = Router();

function getRawId(req: { params: { id: string | string[] } }): string {
  return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
}

// List SoR for a contract
router.get("/contracts/:id/sor", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const rows = await db.select().from(scheduleOfRatesTable).where(eq(scheduleOfRatesTable.contractId, contractId)).orderBy(scheduleOfRatesTable.createdAt);
  res.json(rows);
});

// Create SoR entry
router.post("/contracts/:id/sor", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const body = req.body as Record<string, unknown>;
  const [row] = await db.insert(scheduleOfRatesTable).values({ ...body, contractId } as any).returning();
  res.status(201).json(row);
});

// Update SoR entry
router.patch("/sor/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const body = req.body as Record<string, unknown>;
  const [row] = await db.update(scheduleOfRatesTable).set(body as any).where(eq(scheduleOfRatesTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(row);
});

// Delete SoR entry
router.delete("/sor/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [row] = await db.delete(scheduleOfRatesTable).where(eq(scheduleOfRatesTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.sendStatus(204);
});

export default router;
