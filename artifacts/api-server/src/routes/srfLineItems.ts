import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, srfLineItemsTable, contractsTable } from "@workspace/db";

const router: IRouter = Router();

function getRawId(req: { params: { id: string | string[] } }): string {
  return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
}

// Roll up quotationValue = SUM(quantity * rate) for the SRF and persist it,
// so dashboards (which read contracts.quotationValue) stay consistent. Done
// server-side to avoid client PATCH drift.
async function recomputeQuotationValue(contractId: number): Promise<void> {
  const items = await db
    .select()
    .from(srfLineItemsTable)
    .where(eq(srfLineItemsTable.contractId, contractId));
  const total = items.reduce((sum, it) => {
    const qty = Number(it.quantity) || 0;
    const rate = Number(it.rate) || 0;
    return sum + qty * rate;
  }, 0);
  await db
    .update(contractsTable)
    .set({ quotationValue: total.toFixed(2), updatedAt: new Date() })
    .where(eq(contractsTable.id, contractId));
}

// List line items for a contract
router.get("/contracts/:id/line-items", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const rows = await db
    .select()
    .from(srfLineItemsTable)
    .where(eq(srfLineItemsTable.contractId, contractId))
    .orderBy(srfLineItemsTable.createdAt);
  res.json(rows);
});

// Create line item
router.post("/contracts/:id/line-items", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) { res.status(400).json({ error: "Invalid id" }); return; }
  const body = req.body as Record<string, unknown>;
  const [row] = await db.insert(srfLineItemsTable).values({ ...body, contractId } as any).returning();
  await recomputeQuotationValue(contractId);
  res.status(201).json(row);
});

// Update line item
router.patch("/line-items/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const body = req.body as Record<string, unknown>;
  const [row] = await db.update(srfLineItemsTable).set(body as any).where(eq(srfLineItemsTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  await recomputeQuotationValue(row.contractId);
  res.json(row);
});

// Delete line item
router.delete("/line-items/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [row] = await db.delete(srfLineItemsTable).where(eq(srfLineItemsTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  await recomputeQuotationValue(row.contractId);
  res.sendStatus(204);
});

export default router;
