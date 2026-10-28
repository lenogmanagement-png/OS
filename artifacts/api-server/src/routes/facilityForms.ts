import { Router, type IRouter } from "express";
import { and, eq, desc, gte, isNull, sql } from "drizzle-orm";
import {
  db,
  facilityFormTemplatesTable,
  facilityFormSubmissionsTable,
  insertFacilityFormTemplateSchema,
  insertFacilityFormSubmissionSchema,
  type FormFieldDef,
} from "@workspace/db";
import { validateFormValues, visibleFormValues } from "../../../../lib/db/src/facility-form-rules";
import { enrolFacilitySubmission, facilityRoute, FacilityWorkflowError, facilityRetainsRecord } from "./facilityWorkflow";
import facilityRequestManagementRouter from "./facilityRequestManagement";
import facilityRequestsRouter from "./facilityRequests";
import { requireModule } from "../middlewares/auth";

/**
 * Facility Management → e-form templates (the digital form tool).
 *
 * A template is a list of field definitions; a submission is one filled-in
 * copy. Only `Published` templates accept submissions, so a half-built form
 * can never collect real answers.
 */
import { activeFacilityRequest } from "./facilityRequestArchives";
const router: IRouter = Router();

router.use("/facility/form-templates", requireModule("facility_management"));
router.use("/facility/form-submissions", requireModule("facility_management"));

const displayName = (user?: { firstName?: string; lastName?: string }) =>
  [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();

/** Newest first, each template carrying how many times it has been filled in. */
router.get("/facility/form-templates", async (_req, res): Promise<void> => {
  const templates = await db
    .select()
    .from(facilityFormTemplatesTable)
    .orderBy(desc(facilityFormTemplatesTable.id));
  const submissions = await db
    .select({
      id: facilityFormSubmissionsTable.id,
      templateId: facilityFormSubmissionsTable.templateId,
    })
    .from(facilityFormSubmissionsTable)
    .where(await activeFacilityRequest(facilityFormSubmissionsTable.id));
  const counts = new Map<number, number>();
  for (const s of submissions) {
    counts.set(s.templateId, (counts.get(s.templateId) ?? 0) + 1);
  }
  res.json(
    templates.map((t) => ({
      ...t,
      // Derived per read, never stored — the same rule the rest of the app
      // follows for counts of children.
      submissionCount: counts.get(t.id) ?? 0,
    })),
  );
});

router.post("/facility/form-templates", async (req, res): Promise<void> => {
  const parsed = insertFacilityFormTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { createdBy: _c, createdById: _i, ...data } = parsed.data;
  const [created] = await db
    .insert(facilityFormTemplatesTable)
    .values({
      ...(data as any),
      createdBy: displayName(req.user) || req.user?.email || null,
      createdById: req.user?.id ?? null,
    })
    .returning();
  res.status(201).json({ ...created, submissionCount: 0 });
});

router.patch("/facility/form-templates/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(facilityFormTemplatesTable)
    .where(eq(facilityFormTemplatesTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Template not found" });
    return;
  }
  const parsed = insertFacilityFormTemplateSchema.safeParse({
    ...existing,
    ...req.body,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  // Who built it is a record, not an input — an edit never reassigns it.
  const { createdBy: _c, createdById: _i, ...data } = parsed.data;
  const [updated] = await db
    .update(facilityFormTemplatesTable)
    .set(data as any)
    .where(eq(facilityFormTemplatesTable.id, id))
    .returning();
  res.json(updated);
});

/**
 * Deleting a template cascades to its submissions, so it is restricted to
 * super admins — the same rule the other registers use for rows that are the
 * only record of something. Archiving is the everyday alternative.
 */
router.delete("/facility/form-templates/:id", async (req, res): Promise<void> => {
  if (req.user?.role !== "super_admin") {
    res.status(403).json({
      error:
        "Deleting a form template (and every submission made against it) is restricted to super admins. Archive it instead.",
    });
    return;
  }
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  if (await facilityRetainsRecord(id, "template")) {
    res.status(409).json({error:"Managed requests and configured workflows are retained. Archive this template instead."});
    return;
  }
  const [deleted] = await db
    .delete(facilityFormTemplatesTable)
    .where(eq(facilityFormTemplatesTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Template not found" });
    return;
  }
  res.json({ ok: true });
});

/** Submissions, newest first. `?templateId=` narrows to one form. */
router.get("/facility/form-submissions", async (req, res): Promise<void> => {
  const { templateId } = req.query;
  // The existing module grant permits form access, not access to colleagues' private answers.
  // Super admins retain their existing administrative visibility.
  let where = req.user?.role === "super_admin" ? undefined : eq(facilityFormSubmissionsTable.submittedById, req.user!.id);
  if (templateId !== undefined) {
    const id = Number(templateId);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid templateId" });
      return;
    }
    where = and(where, eq(facilityFormSubmissionsTable.templateId, id));
  }
  const rows = await db
    .select()
    .from(facilityFormSubmissionsTable)
    .where(and(where, await activeFacilityRequest(facilityFormSubmissionsTable.id)))
    .orderBy(desc(facilityFormSubmissionsTable.id));
  res.json(rows);
});

router.post("/facility/form-submissions", facilityRoute(async (req, res): Promise<void> => {
  const parsed = insertFacilityFormSubmissionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const created = await db.transaction(async (tx) => {
  // Share the My Requests intake lock: retries through either entry point reuse
  // the original submission, snapshot and workflow rather than creating copies.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${req.user!.id}::int, ${parsed.data.templateId}::int)`);
  const [template] = await tx
    .select()
    .from(facilityFormTemplatesTable)
    .where(eq(facilityFormTemplatesTable.id, parsed.data.templateId))
    .for("share");
  if (!template) {
    throw new FacilityWorkflowError(404, "Template not found");
  }
  if (template.status !== "Published") {
    throw new FacilityWorkflowError(400, 'Only a published form can be filled in.');
  }

  // Required fields are checked here rather than in the Zod schema because
  // what is required is data (the template), not shape — the schema cannot
  // know it without the template in hand.
  const fields = (template.fields ?? []) as FormFieldDef[];
  const values = parsed.data.values as Record<string, unknown>;
  const fieldErrors = validateFormValues(fields, values);
  if (Object.keys(fieldErrors).length) {
    throw new FacilityWorkflowError(400, 'Please correct the highlighted answers.', fieldErrors);
  }

  const { submittedBy: _s, submittedById: _i, ...data } = parsed.data;
  const visibleValues = visibleFormValues(fields, values);
  const remark = data.remark?.trim() || null;
  const [recent] = await tx.select().from(facilityFormSubmissionsTable).where(and(
    eq(facilityFormSubmissionsTable.submittedById, req.user!.id),
    eq(facilityFormSubmissionsTable.templateId, template.id),
    eq(facilityFormSubmissionsTable.values, visibleValues),
    eq(facilityFormSubmissionsTable.fieldSnapshot, fields),
    remark === null ? isNull(facilityFormSubmissionsTable.remark) : eq(facilityFormSubmissionsTable.remark, remark),
    await activeFacilityRequest(facilityFormSubmissionsTable.id, tx),
    gte(facilityFormSubmissionsTable.createdAt, new Date(Date.now() - 120_000)),
  )).orderBy(desc(facilityFormSubmissionsTable.id)).limit(1);
  if (recent) return { submission: recent, duplicate: true };
  const [created] = await tx
    .insert(facilityFormSubmissionsTable)
    .values({
      ...(data as any),
      // The questions as they stood at submission time. Templates get edited;
      // without this a March answer is re-read against September's labels.
      fieldSnapshot: fields,
      values: visibleValues,
      remark,
      submittedBy: displayName(req.user) || req.user?.email || null,
      submittedById: req.user?.id ?? null,
    })
    .returning();
  await enrolFacilitySubmission(tx, created, template, req.user!, template.isBookingForm ? "booking" : "request");
  return { submission: created, duplicate: false };
  });
  res.status(created.duplicate ? 200 : 201).json(created.submission);
}));

router.delete(
  "/facility/form-submissions/:id",
  async (req, res): Promise<void> => {
    if (req.user?.role !== "super_admin") {
      res.status(403).json({
        error: "Deleting a submission is restricted to super admins.",
      });
      return;
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    if (await facilityRetainsRecord(id, "submission")) {
      res.status(409).json({error:"Managed submissions are retained for request history."});
      return;
    }
    const [deleted] = await db
      .delete(facilityFormSubmissionsTable)
      .where(eq(facilityFormSubmissionsTable.id, id))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: "Submission not found" });
      return;
    }
    res.json({ ok: true });
  },
);

router.use(facilityRequestManagementRouter);
router.use(facilityRequestsRouter);

export default router;
