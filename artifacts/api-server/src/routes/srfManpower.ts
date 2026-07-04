import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, srfManpowerTable } from "@workspace/db";

const router: IRouter = Router();

function rawId(req: { params: { id: string | string[] } }): string {
  return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
}
function rawSrfId(req: { params: { srfId: string | string[] } }): string {
  return Array.isArray(req.params.srfId) ? req.params.srfId[0] : req.params.srfId;
}

// List manpower assignments for a contract (all SRFs)
router.get("/contracts/:id/manpower-planner", async (req, res): Promise<void> => {
  const contractId = parseInt(rawId(req));
  if (isNaN(contractId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const rows = await db.select().from(srfManpowerTable).where(eq(srfManpowerTable.contractId, contractId)).orderBy(srfManpowerTable.createdAt);
  res.json(rows);
});

// List manpower assignments for a specific SRF
router.get("/contracts/srfs/:srfId/manpower-planner", async (req, res): Promise<void> => {
  const srfId = parseInt(rawSrfId(req));
  if (isNaN(srfId)) { res.status(400).json({ error: "Invalid srfId" }); return; }
  const rows = await db.select().from(srfManpowerTable).where(eq(srfManpowerTable.srfId, srfId)).orderBy(srfManpowerTable.createdAt);
  res.json(rows);
});

// Create manpower assignment
router.post("/contracts/srfs/:srfId/manpower-planner", async (req, res): Promise<void> => {
  const srfId = parseInt(rawSrfId(req));
  if (isNaN(srfId)) { res.status(400).json({ error: "Invalid srfId" }); return; }
  const body = req.body as Record<string, unknown>;
  const [row] = await db.insert(srfManpowerTable).values({ ...body, srfId } as any).returning();
  res.status(201).json(row);
});

// Update manpower assignment
router.patch("/manpower-planner/:id", async (req, res): Promise<void> => {
  const id = parseInt(rawId(req));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const body = req.body as Record<string, unknown>;
  const [row] = await db.update(srfManpowerTable).set(body as any).where(eq(srfManpowerTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(row);
});

// Delete manpower assignment
router.delete("/manpower-planner/:id", async (req, res): Promise<void> => {
  const id = parseInt(rawId(req));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [row] = await db.delete(srfManpowerTable).where(eq(srfManpowerTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.sendStatus(204);
});

export default router;
