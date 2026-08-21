import { Router, type IRouter } from "express";
import fs from "fs";
import path from "path";
import { eq, and, desc } from "drizzle-orm";
import {
  db,
  inspectionScheduleTable,
  insertInspectionScheduleSchema,
  contractsTable,
  openActionItemsTable,
  ppeInspectionManpowerTable,
  ppeInspectionItemsTable,
  siteInspectionFindingsTable,
  siteInspectionFindingPhotosTable,
} from "@workspace/db";
import {
  requireOperationOrSuperAdmin,
  requireHseSuperAdmin,
} from "../middlewares/auth";
import { uploadDir } from "../lib/paths";

// Same two directories the wizards upload into — resolved through uploadDir so
// this agrees with ppeInspections.ts and siteInspections.ts wherever the
// server was started from.
const PPE_UPLOADS_DIR = uploadDir("uploads-ppe");
const SITE_UPLOADS_DIR = uploadDir("uploads-site-inspection");

const router: IRouter = Router();

router.use("/hse/inspections", requireOperationOrSuperAdmin);

router.get("/hse/inspections", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: inspectionScheduleTable.id,
      contractId: inspectionScheduleTable.contractId,
      ctrNumber: contractsTable.ctrNumber,
      inspectionDate: inspectionScheduleTable.inspectionDate,
      // These three were added after this select was written and have to be
      // listed explicitly — an omitted column here reads as missing data on
      // the client even though it is stored correctly.
      inspectionTime: inspectionScheduleTable.inspectionTime,
      inspectionType: inspectionScheduleTable.inspectionType,
      ledBy: inspectionScheduleTable.ledBy,
      preparedBy: inspectionScheduleTable.preparedBy,
      refNo: inspectionScheduleTable.refNo,
      type: inspectionScheduleTable.type,
      workActivity: inspectionScheduleTable.workActivity,
      location: inspectionScheduleTable.location,
      inspectedBy: inspectionScheduleTable.inspectedBy,
      finding: inspectionScheduleTable.finding,
      result: inspectionScheduleTable.result,
      correctiveActionImmediate: inspectionScheduleTable.correctiveActionImmediate,
      correctiveActionDueDate: inspectionScheduleTable.correctiveActionDueDate,
      preventiveAction: inspectionScheduleTable.preventiveAction,
      preventiveActionDueDate: inspectionScheduleTable.preventiveActionDueDate,
      caseStatus: inspectionScheduleTable.caseStatus,
      caseClosedAt: inspectionScheduleTable.caseClosedAt,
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

  const values = parsed.data.result === "fail" ? { ...parsed.data, caseStatus: "open" as const } : parsed.data;
  const [created] = await db.insert(inspectionScheduleTable).values(values).returning();

  // Auto-export to Open Action Item on fail — corrective/preventive
  // fields are copied in at creation time, this does not sync further.
  if (created.result === "fail") {
    await db.insert(openActionItemsTable).values({
      sourceType: "inspection",
      sourceInspectionId: created.id,
      title: `Inspection failed — ${created.workActivity}`,
      description: created.finding,
      correctiveAction: created.correctiveActionImmediate!,
      correctiveActionDueDate: created.correctiveActionDueDate!,
      preventiveAction: created.preventiveAction,
      preventiveActionDueDate: created.preventiveActionDueDate,
      // Also filled into the fields the action item list now works from, so
      // an auto-created item reads the same as a hand-entered one.
      itemAction: created.correctiveActionImmediate,
      dueDate: created.correctiveActionDueDate,
    });
  }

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

  // refNo is server-managed too: it has its own endpoint below, so the edit
  // form cannot change the number printed on a controlled document.
  // caseStatus is server-managed: never overwritten by the edit form.
  // A pass-to-fail transition with no existing case opens one and
  // exports it, same as a brand-new failed inspection would.
  const values = {
    ...parsed.data,
    refNo: existing.refNo,
    caseStatus: existing.caseStatus,
    caseClosedAt: existing.caseClosedAt,
  };
  if (parsed.data.result === "fail" && !existing.caseStatus) {
    values.caseStatus = "open";
  }

  const [updated] = await db
    .update(inspectionScheduleTable)
    .set(values)
    .where(eq(inspectionScheduleTable.id, id))
    .returning();

  if (updated.result === "fail" && !existing.caseStatus) {
    await db.insert(openActionItemsTable).values({
      sourceType: "inspection",
      sourceInspectionId: updated.id,
      title: `Inspection failed — ${updated.workActivity}`,
      description: updated.finding,
      correctiveAction: updated.correctiveActionImmediate!,
      correctiveActionDueDate: updated.correctiveActionDueDate!,
      preventiveAction: updated.preventiveAction,
      preventiveActionDueDate: updated.preventiveActionDueDate,
      itemAction: updated.correctiveActionImmediate,
      dueDate: updated.correctiveActionDueDate,
    });
  }

  res.json(updated);
});

/**
 * Overrides the reference number on a controlled form. Restricted to the two
 * super admin roles: the number identifies the document in the ISO filing
 * system, so changing it is a records decision, not an edit.
 *
 * An empty string clears the override and the derived number takes over again.
 */
router.patch(
  "/hse/inspections/:id/ref-no",
  requireHseSuperAdmin,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const refNo = typeof req.body?.refNo === "string" ? req.body.refNo.trim() : "";
    const [updated] = await db
      .update(inspectionScheduleTable)
      .set({ refNo: refNo || null })
      .where(eq(inspectionScheduleTable.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "Record not found" });
      return;
    }
    res.json(updated);
  },
);

/**
 * Removes a register entry whole. Like UAUC, an inspection is a documentation
 * trail — it carries a pass/fail finding and corrective/preventive action
 * commitments — so deletion is for genuine mistakes (a duplicate, a test row)
 * rather than part of the workflow, and sits behind requireHseSuperAdmin on
 * top of the module check the whole router already has.
 */
router.delete(
  "/hse/inspections/:id",
  requireHseSuperAdmin,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }

    // The checklist tables cascade off inspection_schedule, so their photo
    // rows are gone the moment the register row is — read the file names
    // first or nothing is left pointing at the files on disk.
    const ppePhotos = await db
      .select({ fileName: ppeInspectionItemsTable.photoFileName })
      .from(ppeInspectionItemsTable)
      .innerJoin(
        ppeInspectionManpowerTable,
        eq(ppeInspectionItemsTable.manpowerId, ppeInspectionManpowerTable.id),
      )
      .where(eq(ppeInspectionManpowerTable.inspectionId, id));
    const sitePhotos = await db
      .select({ fileName: siteInspectionFindingPhotosTable.fileName })
      .from(siteInspectionFindingPhotosTable)
      .innerJoin(
        siteInspectionFindingsTable,
        eq(
          siteInspectionFindingPhotosTable.findingId,
          siteInspectionFindingsTable.id,
        ),
      )
      .where(eq(siteInspectionFindingsTable.inspectionId, id));

    const [deleted] = await db
      .delete(inspectionScheduleTable)
      .where(eq(inspectionScheduleTable.id, id))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: "Record not found" });
      return;
    }

    // open_action_items points at the inspection with a plain integer and no
    // foreign key, so the item auto-exported on a fail has to be removed here
    // or it would outlive the record it describes.
    await db
      .delete(openActionItemsTable)
      .where(
        and(
          eq(openActionItemsTable.sourceType, "inspection"),
          eq(openActionItemsTable.sourceInspectionId, id),
        ),
      );

    removeUploads(PPE_UPLOADS_DIR, ppePhotos);
    removeUploads(SITE_UPLOADS_DIR, sitePhotos);

    res.json({ ok: true });
  },
);

/**
 * Best-effort cleanup of the snapshots behind a deleted inspection. The rows
 * are already gone by the time this runs, so a failure here leaves an orphan
 * file, not a broken record — it must not fail the request.
 */
function removeUploads(dir: string, rows: { fileName: string | null }[]): void {
  for (const { fileName } of rows) {
    if (!fileName) continue;
    try {
      fs.unlinkSync(path.join(dir, path.basename(fileName)));
    } catch {
      // Already gone, or never written — nothing to do either way.
    }
  }
}

export default router;
