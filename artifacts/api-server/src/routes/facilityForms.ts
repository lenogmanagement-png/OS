import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import {
  db,
  facilityFormTemplatesTable,
  facilityFormSubmissionsTable,
  insertFacilityFormTemplateSchema,
  insertFacilityFormSubmissionSchema,
  type FormFieldDef,
} from "@workspace/db";
import { requireModule } from "../middlewares/auth";

/**
 * Facility Management → e-form templates (the digital form tool).
 *
 * A template is a list of field definitions; a submission is one filled-in
 * copy. Only `Published` templates accept submissions, so a half-built form
 * can never collect real answers.
 */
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
    .from(facilityFormSubmissionsTable);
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
  let where;
  if (templateId !== undefined) {
    const id = Number(templateId);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid templateId" });
      return;
    }
    where = eq(facilityFormSubmissionsTable.templateId, id);
  }
  const rows = await db
    .select()
    .from(facilityFormSubmissionsTable)
    .where(where)
    .orderBy(desc(facilityFormSubmissionsTable.id));
  res.json(rows);
});

router.post("/facility/form-submissions", async (req, res): Promise<void> => {
  const parsed = insertFacilityFormSubmissionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [template] = await db
    .select()
    .from(facilityFormTemplatesTable)
    .where(eq(facilityFormTemplatesTable.id, parsed.data.templateId));
  if (!template) {
    res.status(404).json({ error: "Template not found" });
    return;
  }
  if (template.status !== "Published") {
    res.status(400).json({
      error: `"${template.name}" is ${template.status.toLowerCase()} — only a published form can be filled in.`,
    });
    return;
  }

  // Required fields are checked here rather than in the Zod schema because
  // what is required is data (the template), not shape — the schema cannot
  // know it without the template in hand.
  const fields = (template.fields ?? []) as FormFieldDef[];
  const values = parsed.data.values as Record<string, unknown>;
  const missing = fields
    .filter((f) => {
      if (!f.required) return false;
      const v = values[f.key];
      // An unticked checkbox is a real answer ("no"), not a missing one.
      if (f.type === "checkbox") return v === undefined || v === null;
      return v === undefined || v === null || String(v).trim() === "";
    })
    .map((f) => f.label);
  if (missing.length) {
    res.status(400).json({ error: `Required: ${missing.join(", ")}` });
    return;
  }

  const { submittedBy: _s, submittedById: _i, ...data } = parsed.data;
  const [created] = await db
    .insert(facilityFormSubmissionsTable)
    .values({
      ...(data as any),
      // The questions as they stood at submission time. Templates get edited;
      // without this a March answer is re-read against September's labels.
      fieldSnapshot: fields,
      submittedBy: displayName(req.user) || req.user?.email || null,
      submittedById: req.user?.id ?? null,
    })
    .returning();
  res.status(201).json(created);
});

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

export default router;
