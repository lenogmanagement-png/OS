import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { z } from "zod";
import { db, bocReportsTable, insertBocReportSchema, openActionItemsTable } from "@workspace/db";
import { requireOperationOrSuperAdmin } from "../middlewares/auth";

function isValidDate(v: string): boolean {
  const [y, m, d] = v.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

function validDateMsg() {
  return z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD").refine(
    isValidDate,
    { message: "Date must be a valid calendar date" }
  );
}

const createActionItemSchema = z.object({
  correctiveAction: z.string().min(1, "Corrective action is required"),
  correctiveActionDueDate: validDateMsg(),
  preventiveAction: z.string().optional(),
  preventiveActionDueDate: validDateMsg().optional(),
});

const router: IRouter = Router();

router.use("/hse/boc", requireOperationOrSuperAdmin);

router.get("/hse/boc", async (_req, res): Promise<void> => {
  const rows = await db.select().from(bocReportsTable).orderBy(desc(bocReportsTable.bocDate));
  res.json(rows);
});

router.post("/hse/boc", async (req, res): Promise<void> => {
  const parsed = insertBocReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db.insert(bocReportsTable).values(parsed.data).returning();
  res.status(201).json(created);
});

router.patch("/hse/boc/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db.select().from(bocReportsTable).where(eq(bocReportsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  const merged = { ...existing, ...req.body };
  const parsed = insertBocReportSchema.safeParse(merged);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [updated] = await db
    .update(bocReportsTable)
    .set(parsed.data)
    .where(eq(bocReportsTable.id, id))
    .returning();
  res.json(updated);
});

// Explicit action, not automatic — BOC does not carry corrective/
// preventive fields itself, they are supplied here at creation time.
router.post("/hse/boc/:id/create-action-item", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [boc] = await db.select().from(bocReportsTable).where(eq(bocReportsTable.id, id));
  if (!boc) {
    res.status(404).json({ error: "BOC record not found" });
    return;
  }
  if (boc.caseStatus) {
    res.status(400).json({ error: "An Open Action Item already exists for this BOC record" });
    return;
  }

  const parsedBody = createActionItemSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: parsedBody.error.errors.map((e) => e.message).join("; ") });
    return;
  }
  const { correctiveAction, correctiveActionDueDate, preventiveAction, preventiveActionDueDate } = parsedBody.data;

  const [created] = await db.insert(openActionItemsTable).values({
    sourceType: "boc",
    sourceBocId: boc.id,
    title: `BOC — ${boc.workerName} (${boc.category})`,
    description: `${boc.behaviour === "undesired" ? "Undesired" : "Desired"} behaviour observed at ${boc.location}, ${boc.area} / ${boc.unit}.`,
    correctiveAction,
    correctiveActionDueDate,
    preventiveAction: preventiveAction ?? null,
    preventiveActionDueDate: preventiveActionDueDate ?? null,
  }).returning();

  await db.update(bocReportsTable).set({ caseStatus: "open" }).where(eq(bocReportsTable.id, id));

  res.status(201).json(created);
});

export default router;
