import { Router, type IRouter } from "express";
import { eq, desc, asc } from "drizzle-orm";
import {
  db,
  initialQuotationsTable,
  insertInitialQuotationSchema,
  initialQuotationLineItemsTable,
  insertInitialQuotationLineItemSchema,
  scheduleOfRatesTable,
} from "@workspace/db";
import { requireOperationOrSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/initial-quotations", requireOperationOrSuperAdmin);

// ── Header ──────────────────────────────────────────────────────────
router.get("/initial-quotations", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(initialQuotationsTable)
    .orderBy(desc(initialQuotationsTable.createdAt));
  res.json(rows);
});

router.get("/initial-quotations/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [header] = await db
    .select()
    .from(initialQuotationsTable)
    .where(eq(initialQuotationsTable.id, id));
  if (!header) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const lineItems = await db
    .select()
    .from(initialQuotationLineItemsTable)
    .where(eq(initialQuotationLineItemsTable.initialQuotationId, id))
    .orderBy(asc(initialQuotationLineItemsTable.sortOrder));
  res.json({ ...header, lineItems });
});

router.post("/initial-quotations", async (req, res): Promise<void> => {
  const parsed = insertInitialQuotationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db
    .insert(initialQuotationsTable)
    .values(parsed.data)
    .returning();
  res.status(201).json(created);
});

router.patch("/initial-quotations/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(initialQuotationsTable)
    .where(eq(initialQuotationsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const merged = { ...existing, ...req.body };
  const parsed = insertInitialQuotationSchema.safeParse(merged);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const status =
    req.body.status === "final"
      ? "final"
      : req.body.status === "draft"
        ? "draft"
        : existing.status;
  const [updated] = await db
    .update(initialQuotationsTable)
    .set({ ...parsed.data, status })
    .where(eq(initialQuotationsTable.id, id))
    .returning();
  res.json(updated);
});

router.delete("/initial-quotations/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  await db
    .delete(initialQuotationLineItemsTable)
    .where(eq(initialQuotationLineItemsTable.initialQuotationId, id));
  await db
    .delete(initialQuotationsTable)
    .where(eq(initialQuotationsTable.id, id));
  res.status(204).end();
});

// ── Line items ──────────────────────────────────────────────────────
router.post(
  "/initial-quotations/:id/line-items",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const parsed = insertInitialQuotationLineItemSchema.safeParse({
      ...req.body,
      initialQuotationId: id,
    });
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const [created] = await db
      .insert(initialQuotationLineItemsTable)
      .values(parsed.data)
      .returning();
    res.status(201).json(created);
  },
);

router.patch(
  "/initial-quotations/line-items/:lineId",
  async (req, res): Promise<void> => {
    const lineId = Number(req.params.lineId);
    if (!Number.isInteger(lineId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [existing] = await db
      .select()
      .from(initialQuotationLineItemsTable)
      .where(eq(initialQuotationLineItemsTable.id, lineId));
    if (!existing) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const merged = { ...existing, ...req.body };
    const parsed = insertInitialQuotationLineItemSchema.safeParse(merged);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const [updated] = await db
      .update(initialQuotationLineItemsTable)
      .set(parsed.data)
      .where(eq(initialQuotationLineItemsTable.id, lineId))
      .returning();
    res.json(updated);
  },
);

router.delete(
  "/initial-quotations/line-items/:lineId",
  async (req, res): Promise<void> => {
    const lineId = Number(req.params.lineId);
    if (!Number.isInteger(lineId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    await db
      .delete(initialQuotationLineItemsTable)
      .where(eq(initialQuotationLineItemsTable.id, lineId));
    res.status(204).end();
  },
);

// ── Schedule of Rates lookup, for "sor" mode's line-item picker ──────
// Returns each position with whichever rate variants it actually has set,
// so the picker only offers ones with a real number behind them.
router.get(
  "/initial-quotations/sor-options/:contractId",
  async (req, res): Promise<void> => {
    const contractId = Number(req.params.contractId);
    if (!Number.isInteger(contractId)) {
      res.status(400).json({ error: "Invalid contract id" });
      return;
    }
    const rows = await db
      .select()
      .from(scheduleOfRatesTable)
      .where(eq(scheduleOfRatesTable.contractId, contractId));
    const options = rows.map((r) => ({
      sorId: r.id,
      position: r.itemDescription,
      variants: [
        r.monthlyRate != null && {
          label: "Monthly Rate",
          rate: Number(r.monthlyRate),
          uom: "Month",
          code: r.monthlyRateCode,
        },
        r.dailyNormal != null && {
          label: "Daily Normal",
          rate: Number(r.dailyNormal),
          uom: "Day",
          code: r.dailyNormalCode,
        },
        r.hourlyNormal != null && {
          label: "Hourly Normal",
          rate: Number(r.hourlyNormal),
          uom: "Hour",
          code: r.hourlyNormalCode,
        },
        r.otHourlyNormal != null && {
          label: "OT Hourly Normal",
          rate: Number(r.otHourlyNormal),
          uom: "Hour",
          code: r.otHourlyNormalCode,
        },
        r.otHourlySunday != null && {
          label: "OT Hourly Sun/PH",
          rate: Number(r.otHourlySunday),
          uom: "Hour",
          code: r.otHourlySundayCode,
        },
      ].filter(Boolean),
    }));
    res.json(options);
  },
);

export default router;
