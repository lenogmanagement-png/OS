import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, manpowerTable } from "@workspace/db";

const router: IRouter = Router();

function getRawId(req: { params: { id: string | string[] } }): string {
  return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
}

// List manpower for a contract
router.get("/contracts/:id/manpower", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const rows = await db.select().from(manpowerTable).where(eq(manpowerTable.contractId, contractId)).orderBy(manpowerTable.createdAt);
  res.json(rows);
});

// Create manpower record
router.post("/contracts/:id/manpower", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const body = req.body as Record<string, unknown>;
  const [row] = await db.insert(manpowerTable).values({ ...body, contractId } as any).returning();
  res.status(201).json(row);
});

// Update manpower record
router.patch("/manpower/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const body = req.body as Record<string, unknown>;
  const [row] = await db.update(manpowerTable).set(body as any).where(eq(manpowerTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(row);
});

// Delete manpower record
router.delete("/manpower/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [row] = await db.delete(manpowerTable).where(eq(manpowerTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.sendStatus(204);
});

export default router;
