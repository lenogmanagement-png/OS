import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, manpowerTable } from "@workspace/db";

const router: IRouter = Router();

function getRawId(req: { params: { id: string | string[] } }): string {
  return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
}

const toNumOrNull = (v: unknown): number | null =>
  v == null ? null : Number(v);

// Postgres numeric columns come back from the driver as strings (to avoid
// float precision loss) — convert them to real numbers before they ever
// reach the frontend, otherwise arithmetic like Claim Rate (item rate +
// markup) silently does string concatenation instead of addition.
function computeManpower(row: typeof manpowerTable.$inferSelect) {
  return {
    ...row,
    contractItemRate: toNumOrNull(row.contractItemRate),
    claimMarkup: toNumOrNull(row.claimMarkup),
    salary: toNumOrNull(row.salary),
    basicCosting: toNumOrNull(row.basicCosting),
    profitMargin: toNumOrNull(row.profitMargin),
  };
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
    .where(eq(manpowerTable.contractId, contractId))
    .orderBy(manpowerTable.createdAt);
  res.json(rows.map(computeManpower));
});

// Create manpower record
router.post("/contracts/:id/manpower", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const [row] = await db
    .insert(manpowerTable)
    .values({ ...body, contractId } as any)
    .returning();
  res.status(201).json(computeManpower(row));
});

// Update manpower record
router.patch("/manpower/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const [row] = await db
    .update(manpowerTable)
    .set(body as any)
    .where(eq(manpowerTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(computeManpower(row));
});

// Delete manpower record
router.delete("/manpower/:id", async (req, res): Promise<void> => {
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

// Discard all manpower records for a contract
router.delete("/contracts/:id/manpower", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const deleted = await db
    .delete(manpowerTable)
    .where(eq(manpowerTable.contractId, contractId))
    .returning({ id: manpowerTable.id });
  res.json({ deleted: deleted.length });
});

export default router;
