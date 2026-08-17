import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { db, openActionItemsTable, insertOpenActionItemSchema, inspectionScheduleTable, bocReportsTable } from "@workspace/db";
import { requireOperationOrSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hse/open-action-items", requireOperationOrSuperAdmin);

/**
 * Overdue is derived per read, never stored. The effective due date is the
 * item's own `dueDate`, falling back to the corrective date for items created
 * before that column existed; an item with neither cannot be overdue.
 */
function withOverdue<T extends {
  status: string;
  dueDate: string | null;
  correctiveActionDueDate: string | null;
  preventiveActionDueDate: string | null;
}>(row: T) {
  const today = new Date().toISOString().slice(0, 10);
  const effectiveDue = row.dueDate ?? row.correctiveActionDueDate;
  const overdue =
    row.status === "open" &&
    ((effectiveDue != null && effectiveDue < today) ||
      (row.preventiveActionDueDate != null && row.preventiveActionDueDate < today));
  return { ...row, overdue };
}

router.get("/hse/open-action-items", async (_req, res): Promise<void> => {
  const rows = await db.select().from(openActionItemsTable).orderBy(desc(openActionItemsTable.createdAt));
  res.json(rows.map(withOverdue));
});

// Manual entries only — inspection and BOC sourced items are created
// through their own routes (auto-export on fail, explicit action for BOC).
router.post("/hse/open-action-items", async (req, res): Promise<void> => {
  const parsed = insertOpenActionItemSchema.safeParse({ ...req.body, sourceType: "manual" });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db.insert(openActionItemsTable).values(parsed.data).returning();
  res.status(201).json(withOverdue(created));
});

router.patch("/hse/open-action-items/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db.select().from(openActionItemsTable).where(eq(openActionItemsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  // Editing does not touch sourceType/sourceInspectionId/sourceBocId —
  // only the case management fields (title, description, corrective/
  // preventive action and due dates) are editable after creation.
  const merged = {
    ...existing,
    ...req.body,
    sourceType: existing.sourceType,
    sourceInspectionId: existing.sourceInspectionId,
    sourceBocId: existing.sourceBocId,
  };
  const parsed = insertOpenActionItemSchema.safeParse(merged);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [updated] = await db
    .update(openActionItemsTable)
    .set(parsed.data)
    .where(eq(openActionItemsTable.id, id))
    .returning();
  res.json(withOverdue(updated));
});

// Closing is always manual, never automatic on due dates passing.
// Cascades back to the source inspection or BOC record, if any.
router.patch("/hse/open-action-items/:id/close", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db.select().from(openActionItemsTable).where(eq(openActionItemsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Record not found" });
    return;
  }

  const closedAt = new Date();
  const [updated] = await db
    .update(openActionItemsTable)
    .set({ status: "closed", closedAt })
    .where(eq(openActionItemsTable.id, id))
    .returning();

  if (existing.sourceType === "inspection" && existing.sourceInspectionId) {
    await db
      .update(inspectionScheduleTable)
      .set({ caseStatus: "closed", caseClosedAt: closedAt })
      .where(eq(inspectionScheduleTable.id, existing.sourceInspectionId));
  }
  if (existing.sourceType === "boc" && existing.sourceBocId) {
    await db
      .update(bocReportsTable)
      .set({ caseStatus: "closed", caseClosedAt: closedAt })
      .where(eq(bocReportsTable.id, existing.sourceBocId));
  }

  res.json(withOverdue(updated));
});

export default router;
