import { Router, type IRouter } from "express";
import { eq, asc, desc, sql } from "drizzle-orm";
import {
  db,
  hsePpeItemsTable,
  hsePpeReceiptsTable,
  hsePpeIssuanceTable,
  hseLocationsTable,
  insertHsePpeItemSchema,
  insertHsePpeReceiptSchema,
  insertHsePpeIssuanceSchema,
} from "@workspace/db";
import {
  requireOperationOrSuperAdmin,
  requireHseSuperAdmin,
} from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hse/ppe", requireOperationOrSuperAdmin);

const rowsOf = (r: any) => (r.rows ?? r) as any[];

const asId = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Stock on hand per item, derived as received minus issued.
 *
 * Never stored. A running total that is written on each movement can drift
 * from the movements that produced it the first time an edit or a failed
 * write lands halfway; deriving it means the number on screen can always be
 * traced back to its receipts and issuances.
 *
 * `status` is derived here too, from the item's own thresholds, so the UI has
 * no thresholds of its own to keep in step.
 */
router.get("/hse/ppe/stock", async (req, res): Promise<void> => {
  const locationId = asId(req.query["locationId"]);
  const locFilter = locationId
    ? sql` AND r.location_id = ${locationId}`
    : sql``;
  const issLocFilter = locationId
    ? sql` AND i.location_id = ${locationId}`
    : sql``;

  const rows = rowsOf(
    await db.execute(sql`
      SELECT it.id, it.name, it.unit, it.min_stock, it.reorder_level,
             it.unit_cost, it.sort_order,
             COALESCE(rec.qty, 0)::int  AS received,
             COALESCE(iss.qty, 0)::int  AS issued,
             (COALESCE(rec.qty, 0) - COALESCE(iss.qty, 0))::int AS on_hand,
             COALESCE(rec.cost, 0)::numeric AS total_cost
      FROM hse_ppe_items it
      LEFT JOIN (
        SELECT r.item_id,
               SUM(r.quantity)::int AS qty,
               SUM(COALESCE(r.total_cost, r.quantity * COALESCE(
                 (SELECT unit_cost FROM hse_ppe_items x WHERE x.id = r.item_id), 0
               )))::numeric AS cost
        FROM hse_ppe_receipts r
        WHERE true ${locFilter}
        GROUP BY r.item_id
      ) rec ON rec.item_id = it.id
      LEFT JOIN (
        SELECT i.item_id, SUM(i.quantity)::int AS qty
        FROM hse_ppe_issuance i
        WHERE true ${issLocFilter}
        GROUP BY i.item_id
      ) iss ON iss.item_id = it.id
      WHERE it.active = 1
      ORDER BY it.sort_order, it.name
    `),
  );

  res.json(
    rows.map((r: any) => ({
      ...r,
      // Critical beats reorder — an item below its minimum is also below its
      // reorder level, and the more urgent label is the one that should show.
      status:
        r.on_hand <= r.min_stock
          ? "critical"
          : r.on_hand <= r.reorder_level
            ? "reorder"
            : "ok",
    })),
  );
});

/** Monthly PPE spend, from receipts. */
router.get("/hse/ppe/spend", async (req, res): Promise<void> => {
  const locationId = asId(req.query["locationId"]);
  const rows = rowsOf(
    await db.execute(sql`
      SELECT to_char(date_trunc('month', r.received_date), 'Mon YY') AS month,
             date_trunc('month', r.received_date)                    AS sort_key,
             SUM(COALESCE(r.total_cost, r.quantity * COALESCE(it.unit_cost, 0)))::numeric AS cost,
             SUM(r.quantity)::int AS quantity
      FROM hse_ppe_receipts r
      LEFT JOIN hse_ppe_items it ON it.id = r.item_id
      WHERE r.received_date IS NOT NULL
        ${locationId ? sql` AND r.location_id = ${locationId}` : sql``}
      GROUP BY 1, 2 ORDER BY 2
    `),
  );
  res.json(rows);
});

// ─── Items ─────────────────────────────────────────────────────────────

router.get("/hse/ppe/items", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(hsePpeItemsTable)
    .orderBy(asc(hsePpeItemsTable.sortOrder), asc(hsePpeItemsTable.name));
  res.json(rows);
});

router.post("/hse/ppe/items", async (req, res): Promise<void> => {
  const parsed = insertHsePpeItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const [created] = await db
      .insert(hsePpeItemsTable)
      .values(parsed.data)
      .returning();
    res.status(201).json(created);
  } catch (err: any) {
    if (err?.cause?.code === "23505" || err?.code === "23505") {
      res.status(409).json({ error: "A PPE item with that name already exists." });
      return;
    }
    throw err;
  }
});

router.patch("/hse/ppe/items/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(hsePpeItemsTable)
    .where(eq(hsePpeItemsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "PPE item not found" });
    return;
  }
  const parsed = insertHsePpeItemSchema.safeParse({ ...existing, ...req.body });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [updated] = await db
    .update(hsePpeItemsTable)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(hsePpeItemsTable.id, id))
    .returning();
  res.json(updated);
});

// ─── Receipts ──────────────────────────────────────────────────────────

router.get("/hse/ppe/receipts", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: hsePpeReceiptsTable.id,
      itemId: hsePpeReceiptsTable.itemId,
      itemName: hsePpeItemsTable.name,
      locationId: hsePpeReceiptsTable.locationId,
      locationName: hseLocationsTable.name,
      receivedDate: hsePpeReceiptsTable.receivedDate,
      quantity: hsePpeReceiptsTable.quantity,
      totalCost: hsePpeReceiptsTable.totalCost,
      supplier: hsePpeReceiptsTable.supplier,
      remark: hsePpeReceiptsTable.remark,
    })
    .from(hsePpeReceiptsTable)
    .leftJoin(hsePpeItemsTable, eq(hsePpeReceiptsTable.itemId, hsePpeItemsTable.id))
    .leftJoin(
      hseLocationsTable,
      eq(hsePpeReceiptsTable.locationId, hseLocationsTable.id),
    )
    .orderBy(desc(hsePpeReceiptsTable.receivedDate));
  res.json(rows);
});

router.post("/hse/ppe/receipts", async (req, res): Promise<void> => {
  const parsed = insertHsePpeReceiptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!Number.isInteger(Number(parsed.data.quantity)) || Number(parsed.data.quantity) <= 0) {
    res.status(400).json({ error: "quantity must be a positive integer" });
    return;
  }
  const [created] = await db
    .insert(hsePpeReceiptsTable)
    .values(parsed.data)
    .returning();
  res.status(201).json(created);
});

/**
 * Correct a receipt. On-hand stock is derived from receipts minus issuances,
 * so fixing a mis-keyed quantity or a cost that was not known at the time is
 * done here — there is no stored total to reconcile afterwards.
 */
router.patch("/hse/ppe/receipts/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(hsePpeReceiptsTable)
    .where(eq(hsePpeReceiptsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Receipt not found" });
    return;
  }
  const parsed = insertHsePpeReceiptSchema.safeParse({ ...existing, ...req.body });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  // Same guard as the create path — a zero or negative receipt would make
  // on-hand stock unexplainable by the movements behind it.
  if (!Number.isInteger(Number(parsed.data.quantity)) || Number(parsed.data.quantity) <= 0) {
    res.status(400).json({ error: "quantity must be a positive integer" });
    return;
  }
  const [updated] = await db
    .update(hsePpeReceiptsTable)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(hsePpeReceiptsTable.id, id))
    .returning();
  res.json(updated);
});

// ─── Issuance ──────────────────────────────────────────────────────────

router.get("/hse/ppe/issuance", async (req, res): Promise<void> => {
  const locationId = asId(req.query["locationId"]);
  const q = db
    .select({
      id: hsePpeIssuanceTable.id,
      itemId: hsePpeIssuanceTable.itemId,
      itemName: hsePpeItemsTable.name,
      unit: hsePpeItemsTable.unit,
      locationId: hsePpeIssuanceTable.locationId,
      locationName: hseLocationsTable.name,
      employeeId: hsePpeIssuanceTable.employeeId,
      holderName: hsePpeIssuanceTable.holderName,
      nric: hsePpeIssuanceTable.nric,
      phone: hsePpeIssuanceTable.phone,
      contractAttachedTo: hsePpeIssuanceTable.contractAttachedTo,
      issuedBy: hsePpeIssuanceTable.issuedBy,
      role: hsePpeIssuanceTable.role,
      brand: hsePpeIssuanceTable.brand,
      size: hsePpeIssuanceTable.size,
      issuedDate: hsePpeIssuanceTable.issuedDate,
      quantity: hsePpeIssuanceTable.quantity,
      condition: hsePpeIssuanceTable.condition,
      remark: hsePpeIssuanceTable.remark,
      returned: hsePpeIssuanceTable.returned,
      returnedDate: hsePpeIssuanceTable.returnedDate,
      returnCondition: hsePpeIssuanceTable.returnCondition,
      returnRemark: hsePpeIssuanceTable.returnRemark,
    })
    .from(hsePpeIssuanceTable)
    .leftJoin(hsePpeItemsTable, eq(hsePpeIssuanceTable.itemId, hsePpeItemsTable.id))
    .leftJoin(
      hseLocationsTable,
      eq(hsePpeIssuanceTable.locationId, hseLocationsTable.id),
    )
    .orderBy(desc(hsePpeIssuanceTable.issuedDate));
  const rows = locationId
    ? await q.where(eq(hsePpeIssuanceTable.locationId, locationId))
    : await q;

  // Months held is derived from the issue date rather than stored, so it does
  // not silently go stale the way a written-in "20 months" would.
  const now = new Date();
  res.json(
    rows.map((r: any) => {
      let monthsHeld: number | null = null;
      if (r.issuedDate) {
        const d = new Date(r.issuedDate);
        monthsHeld =
          (now.getFullYear() - d.getFullYear()) * 12 +
          (now.getMonth() - d.getMonth());
      }
      return { ...r, monthsHeld };
    }),
  );
});

router.post("/hse/ppe/issuance", async (req, res): Promise<void> => {
  const parsed = insertHsePpeIssuanceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db
    .insert(hsePpeIssuanceTable)
    .values(parsed.data)
    .returning();
  res.status(201).json(created);
});

router.patch("/hse/ppe/issuance/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(hsePpeIssuanceTable)
    .where(eq(hsePpeIssuanceTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Issuance record not found" });
    return;
  }
  const parsed = insertHsePpeIssuanceSchema.safeParse({
    ...existing,
    ...req.body,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [updated] = await db
    .update(hsePpeIssuanceTable)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(hsePpeIssuanceTable.id, id))
    .returning();
  res.json(updated);
});

// ─── PPE Verification ──────────────────────────────────────────────────

/**
 * Damaged PPE, and who is holding it.
 *
 * Derived from the issuance register rather than stored as its own record,
 * the same way on-hand stock and open-action-item `overdue` are: an item's
 * condition already lives on the issuance row, and a second copy of it would
 * start disagreeing the moment someone edited one of them.
 *
 * "Damaged" is a Poor condition on either side of the loan — recorded Poor
 * when issued, or come back Poor. The holder is whoever the row was issued
 * to, which is what makes the link automatic: there is nothing to key in.
 *
 * `needsReplacement` is the actionable half — damaged PPE still out with
 * someone. Once it is back, the damage is a record; while it is out, the
 * person is wearing something that failed verification.
 *
 * HSE super admins only, per the module's own rule. Note this narrows who
 * sees this VIEW; the underlying issuance rows remain readable through
 * GET /hse/ppe/issuance by anyone holding the HSE module, as they always were.
 */
router.get(
  "/hse/ppe/verification",
  requireHseSuperAdmin,
  async (req, res): Promise<void> => {
    const locationId = asId(req.query["locationId"]);
    const q = db
      .select({
        id: hsePpeIssuanceTable.id,
        itemId: hsePpeIssuanceTable.itemId,
        itemName: hsePpeItemsTable.name,
        itemClass: hsePpeItemsTable.itemClass,
        unit: hsePpeItemsTable.unit,
        locationId: hsePpeIssuanceTable.locationId,
        locationName: hseLocationsTable.name,
        employeeId: hsePpeIssuanceTable.employeeId,
        holderName: hsePpeIssuanceTable.holderName,
        nric: hsePpeIssuanceTable.nric,
        phone: hsePpeIssuanceTable.phone,
        contractAttachedTo: hsePpeIssuanceTable.contractAttachedTo,
        issuedBy: hsePpeIssuanceTable.issuedBy,
        issuedDate: hsePpeIssuanceTable.issuedDate,
        quantity: hsePpeIssuanceTable.quantity,
        condition: hsePpeIssuanceTable.condition,
        remark: hsePpeIssuanceTable.remark,
        returned: hsePpeIssuanceTable.returned,
        returnedDate: hsePpeIssuanceTable.returnedDate,
        returnCondition: hsePpeIssuanceTable.returnCondition,
        returnRemark: hsePpeIssuanceTable.returnRemark,
      })
      .from(hsePpeIssuanceTable)
      .leftJoin(hsePpeItemsTable, eq(hsePpeIssuanceTable.itemId, hsePpeItemsTable.id))
      .leftJoin(
        hseLocationsTable,
        eq(hsePpeIssuanceTable.locationId, hseLocationsTable.id),
      )
      .orderBy(desc(hsePpeIssuanceTable.issuedDate));

    const all = locationId
      ? await q.where(eq(hsePpeIssuanceTable.locationId, locationId))
      : await q;

    const damaged = all
      .filter((r) => r.condition === "Poor" || r.returnCondition === "Poor")
      .map((r) => ({
        ...r,
        // Poor on return is the newer fact about the item; Poor only on issue
        // means it went out already damaged.
        damagedAt: r.returnCondition === "Poor" ? "return" : "issue",
        needsReplacement: !r.returned,
      }));

    res.json(damaged);
  },
);

export default router;
