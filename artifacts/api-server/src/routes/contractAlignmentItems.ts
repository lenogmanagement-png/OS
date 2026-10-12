import { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  db,
  contractAlignmentItemsTable as items,
  alignmentItemInputSchema,
  alignmentItemUpdateSchema,
  isAlignmentItemClosed,
  alignmentAgendaInputSchema,
  alignmentAgendaUpdateSchema,
} from "@workspace/db";
import { requireModule } from "../middlewares/auth";

const router: IRouter = Router();
const base = "/contracts/alignment-meeting-items";
router.use(base, requireModule("contract_management"));

router.get(base, async (_req, res): Promise<void> => {
  res.json(await db.select().from(items).orderBy(desc(items.id)));
});

router.post(base, async (req, res): Promise<void> => {
  const parsed = alignmentItemInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const [created] = await db
    .insert(items)
    .values({
      ...parsed.data,
      closedAt: isAlignmentItemClosed(parsed.data.status) ? new Date() : null,
    })
    .returning();
  res.status(201).json(created);
});

router.post(`${base}/parking-lot`, async (req, res): Promise<void> => {
  const parsed = alignmentAgendaInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const [created] = await db
    .insert(items)
    .values({
      ...parsed.data,
      isParkingLot: true,
      status: "Open",
    })
    .returning();
  res.status(201).json(created);
});

router.patch(`${base}/parking-lot/:id`, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid agenda ID" });
    return;
  }
  const parsed = alignmentAgendaUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const { revision, ...values } = parsed.data;
  const [updated] = await db
    .update(items)
    .set({
      ...values,
      revision: sql`${items.revision} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(items.id, id),
        eq(items.isParkingLot, true),
        eq(items.revision, revision),
      ),
    )
    .returning();
  if (!updated) {
    const [existing] = await db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.id, id));
    res
      .status(existing ? 409 : 404)
      .json({
        error: existing
          ? "This agenda was changed or transferred. Refresh and try again."
          : "Agenda not found",
      });
    return;
  }
  res.json(updated);
});

router.post(
  `${base}/parking-lot/transfer`,
  async (_req, res): Promise<void> => {
    // One atomic update moves the entire parking lot. A repeated or concurrent
    // transfer cannot duplicate an agenda because it is the same record.
    const transferred = await db
      .update(items)
      .set({
        isParkingLot: false,
        status: "Open",
        closedAt: null,
        transferredAt: new Date(),
        updatedAt: new Date(),
        revision: sql`${items.revision} + 1`,
      })
      .where(eq(items.isParkingLot, true))
      .returning();
    res.json({ count: transferred.length, items: transferred });
  },
);

router.patch(`${base}/:id`, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid action item ID" });
    return;
  }
  const parsed = alignmentItemUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const { revision, ...values } = parsed.data;
  const [updated] = await db
    .update(items)
    .set({
      ...values,
      // Closed and cancelled items share the closed tab and completion stamp.
      ...(values.status !== undefined
        ? {
            closedAt: isAlignmentItemClosed(values.status)
              ? sql`COALESCE(${items.closedAt}, now())`
              : null,
          }
        : {}),
      revision: sql`${items.revision} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(items.id, id),
        eq(items.isParkingLot, false),
        eq(items.revision, revision),
      ),
    )
    .returning();
  if (!updated) {
    const [existing] = await db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.id, id));
    res.status(existing ? 409 : 404).json({
      error: existing
        ? "This action item was updated by someone else. Refresh and try again."
        : "Action item not found",
    });
    return;
  }
  res.json(updated);
});

export default router;
