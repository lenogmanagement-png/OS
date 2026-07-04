import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, srfLineItemsTable, contractsTable } from "@workspace/db";

const router: IRouter = Router();

function getRawId(req: { params: { id: string | string[] } }): string {
  return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
}

// numeric(18,2) columns are strings in Drizzle/pg — accept a number or numeric
// string from the client, normalise to a 2dp string, and allow null (empty).
// A non-numeric string is rejected rather than silently coerced.
const money = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((v, ctx) => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "string" ? Number(v) : v;
    if (!Number.isFinite(n)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Expected a number" });
      return z.NEVER;
    }
    return n.toFixed(2);
  });

const lineItemCreateSchema = z.object({
  sorId: z.coerce.number().int().nullish().transform((v) => v ?? null),
  description: z.string().default(""),
  unit: z.string().nullish().transform((v) => v ?? null),
  quantity: money,
  rate: money,
});

// PATCH: every field optional; only provided keys are updated.
const lineItemUpdateSchema = z.object({
  sorId: z.coerce.number().int().nullish().transform((v) => v ?? null),
  description: z.string(),
  unit: z.string().nullish().transform((v) => v ?? null),
  quantity: money,
  rate: money,
}).partial();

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
  const parsed = lineItemCreateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid body", details: parsed.error.issues }); return; }
  const [row] = await db.insert(srfLineItemsTable).values({ ...parsed.data, contractId }).returning();
  await recomputeQuotationValue(contractId);
  res.status(201).json(row);
});

// Update line item
router.patch("/line-items/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const parsed = lineItemUpdateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid body", details: parsed.error.issues }); return; }
  const [row] = await db.update(srfLineItemsTable).set(parsed.data).where(eq(srfLineItemsTable.id, id)).returning();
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
