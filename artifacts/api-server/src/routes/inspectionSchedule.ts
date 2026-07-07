import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { db, inspectionScheduleTable, insertInspectionScheduleSchema, contractsTable } from "@workspace/db";
import { requireOperationOrSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hse/inspections", requireOperationOrSuperAdmin);

router.get("/hse/inspections", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: inspectionScheduleTable.id,
      contractId: inspectionScheduleTable.contractId,
      ctrNumber: contractsTable.ctrNumber,
      inspectionDate: inspectionScheduleTable.inspectionDate,
      workActivity: inspectionScheduleTable.workActivity,
      location: inspectionScheduleTable.location,
      inspectedBy: inspectionScheduleTable.inspectedBy,
      finding: inspectionScheduleTable.finding,
      result: inspectionScheduleTable.result,
      correctiveActionImmediate: inspectionScheduleTable.correctiveActionImmediate,
      correctiveActionDueDate: inspectionScheduleTable.correctiveActionDueDate,
      preventiveAction: inspectionScheduleTable.preventiveAction,
      preventiveActionDueDate: inspectionScheduleTable.preventiveActionDueDate,
      createdAt: inspectionScheduleTable.createdAt,
      updatedAt: inspectionScheduleTable.updatedAt,
    })
    .from(inspectionScheduleTable)
    .leftJoin(contractsTable, eq(inspectionScheduleTable.contractId, contractsTable.id))
    .orderBy(desc(inspectionScheduleTable.inspectionDate));
  res.json(rows);
});

// Contract picker for the form — active and inactive both included,
// the frontend filters/labels active ones, mirroring Safe Manhours.
router.get("/hse/inspections/contracts", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: contractsTable.id,
      ctrNumber: contractsTable.ctrNumber,
      plant: contractsTable.plant,
      contractEndDate: contractsTable.contractEndDate,
      cancelled: contractsTable.cancelled,
    })
    .from(contractsTable);
  res.json(rows);
});

router.post("/hse/inspections", async (req, res): Promise<void> => {
  const parsed = insertInspectionScheduleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db.insert(inspectionScheduleTable).values(parsed.data).returning();
  res.status(201).json(created);
});

router.patch("/hse/inspections/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db.select().from(inspectionScheduleTable).where(eq(inspectionScheduleTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  const merged = { ...existing, ...req.body };
  const parsed = insertInspectionScheduleSchema.safeParse(merged);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [updated] = await db
    .update(inspectionScheduleTable)
    .set(parsed.data)
    .where(eq(inspectionScheduleTable.id, id))
    .returning();
  res.json(updated);
});

// No DELETE — same reasoning as UAUC, this carries pass/fail findings
// and corrective/preventive action commitments, not disposable planning data.

export default router;
