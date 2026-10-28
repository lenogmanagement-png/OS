import { Router, type IRouter } from "express";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import {
  db,
  BOOKING_STATUSES,
  FORM_CATEGORIES,
  facilityFormSubmissionsTable as submissions,
  facilityFormTemplatesTable as templates,
  insertFacilityFormSubmissionSchema,
} from "@workspace/db";
import { facilityWorkflowReady, enrolFacilitySubmission, employeeFacilityWorkflows, employeeFacilityHistory } from "./facilityWorkflow";
import { FACILITY_REQUEST_STATUSES } from "../../../../lib/db/src/facility-workflow-rules";
import { requireModule } from "../middlewares/auth";
import {
  validateFormValues,
  visibleFormValues,
} from "../../../../lib/db/src/facility-form-rules";

import { activeFacilityRequest } from "./facilityRequestArchives";
const router: IRouter = Router();
router.use("/facility/my-requests", requireModule("facility_management"));

// A reference is an immutable presentation of the existing submission primary key.
export const facilityRequestReference = (id: number) =>
  `FM-${String(id).padStart(6, "0")}`;
// Only existing booking states are exposed. Standalone submissions have no processing status.
const bookingStatus = sql<
  string | null
>`(SELECT b.status FROM facility_bookings b WHERE b.form_submission_id = ${submissions.id} ORDER BY b.id DESC LIMIT 1)`;
const directoryColumns = {
  id: submissions.id,
  templateId: submissions.templateId,
  formName: templates.name,
  category: templates.category,
  createdAt: submissions.createdAt,
  status: bookingStatus,
};
const effectiveRequestStatus = (ready: boolean) => ready
  ? sql<string | null>`COALESCE((SELECT w.status FROM facility_request_workflows w WHERE w.submission_id = ${submissions.id}), ${bookingStatus})`
  : bookingStatus;
const effectiveFormName = (ready: boolean) => ready
  ? sql<string>`COALESCE((SELECT w.form_name FROM facility_request_workflows w WHERE w.submission_id = ${submissions.id}), ${templates.name})`
  : sql<string>`${templates.name}`;
const effectiveCategory = (ready: boolean) => ready
  ? sql<string>`COALESCE((SELECT w.category FROM facility_request_workflows w WHERE w.submission_id = ${submissions.id}), ${templates.category})`
  : sql<string>`${templates.category}`;
const pageNumber = (value: unknown, fallback: number, maximum: number) => {
  if (value === undefined) return fallback;
  return typeof value === "string" &&
    /^[1-9]\d*$/.test(value) &&
    Number.isSafeInteger(Number(value)) &&
    Number(value) <= maximum
    ? Number(value)
    : null;
};

router.get(
  "/facility/my-requests/templates",
  async (_req, res): Promise<void> => {
    const rows = await db
      .select({
        id: templates.id,
        name: templates.name,
        description: templates.description,
        category: templates.category,
        status: templates.status,
        fields: templates.fields,
        updatedAt: templates.updatedAt,
        isBookingForm: templates.isBookingForm,
      })
      .from(templates)
      .where(eq(templates.status, "Published"))
      .orderBy(asc(templates.name), asc(templates.id));
    res.json(rows);
  },
);

router.get("/facility/my-requests", async (req, res): Promise<void> => {
  const page = pageNumber(req.query.page, 1, 1_000_000);
  const pageSize = pageNumber(req.query.pageSize, 10, 50);
  const search =
    typeof req.query.search === "string" ? req.query.search.trim() : "";
  const category = req.query.category,
    status = req.query.status;
  const sort = req.query.sort ?? "createdAt",
    direction = req.query.direction ?? "desc";
  const columns = {
    id: submissions.id,
    formName: effectiveFormName(false),
    category: effectiveCategory(false),
    createdAt: submissions.createdAt,
    status: bookingStatus,
  };
  if (
    !page ||
    !pageSize ||
    search.length > 200 ||
    (req.query.search !== undefined && typeof req.query.search !== "string") ||
    (category !== undefined &&
      !(FORM_CATEGORIES as readonly unknown[]).includes(category)) ||
    (status !== undefined &&
      status !== "untracked" && status !== "pending" &&
      !([...BOOKING_STATUSES, ...FACILITY_REQUEST_STATUSES] as readonly unknown[]).includes(status)) ||
    typeof sort !== "string" ||
    !Object.hasOwn(columns, sort) ||
    typeof direction !== "string" ||
    !["asc", "desc"].includes(direction)
  ) {
    res
      .status(400)
      .json({ error: "Invalid request directory filters or pagination." });
    return;
  }
  const lifecycleEnabled = await facilityWorkflowReady();
  const requestStatus = effectiveRequestStatus(lifecycleEnabled);
  const formName = effectiveFormName(lifecycleEnabled);
  const formCategory = effectiveCategory(lifecycleEnabled);
  columns.status = requestStatus;
  columns.formName = formName;
  columns.category = formCategory;
  // Ownership is always part of the SQL predicate, including for super admins in My Requests.
  const owner = and(eq(submissions.submittedById, req.user!.id), await activeFacilityRequest(submissions.id))!;
  const predicates = [owner];
  if (category) predicates.push(eq(formCategory, String(category)));
  if (status)
    predicates.push(
      status === "untracked"
        ? isNull(requestStatus)
        : status === "pending" ? sql`${requestStatus} IN ('Submitted','Under Review','Awaiting Approval','Pending')`
        : eq(requestStatus, String(status)),
    );
  if (search) {
    const literal = search.replace(/[\\%_]/g, "\\$&");
    predicates.push(
      or(
        ilike(formName, `%${literal}%`),
        ilike(
          sql<string>`'FM-' || lpad(${submissions.id}::text, greatest(6, length(${submissions.id}::text)), '0')`,
          `%${literal}%`,
        ),
      )!,
    );
  }
  const where = and(...predicates);
  const order = direction === "asc" ? asc : desc;
  const [rows, [filtered], [summary]] = await Promise.all([
    db
      .select({...directoryColumns, formName, category: formCategory, status: requestStatus})
      .from(submissions)
      .innerJoin(templates, eq(templates.id, submissions.templateId))
      .where(where)
      .orderBy(
        order(columns[sort as keyof typeof columns]),
        order(submissions.id),
      )
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ total: count() })
      .from(submissions)
      .innerJoin(templates, eq(templates.id, submissions.templateId))
      .where(where),
    db
      .select({
        total: count(),
        pending: sql<number>`count(*) FILTER (WHERE ${requestStatus} IN ('Pending','Submitted','Under Review','Awaiting Approval'))::int`,
        inProgress: sql<number>`count(*) FILTER (WHERE ${requestStatus} = 'In Progress')::int`,
        closed: sql<number>`count(*) FILTER (WHERE ${requestStatus} = 'Closed')::int`,
        rejected: sql<number>`count(*) FILTER (WHERE ${requestStatus} = 'Rejected')::int`,
        completed: sql<number>`count(*) FILTER (WHERE ${requestStatus} = 'Completed')::int`,
      })
      .from(submissions)
      .where(owner),
  ]);
  const workflowRows = await employeeFacilityWorkflows(rows.map(row => row.id));
  res.json({
    items: rows.map((row) => ({
      ...row,
      reference: facilityRequestReference(row.id),
      workflow: workflowRows.find(w => w.submissionId === row.id) ?? null,
    })),
    total: Number(filtered?.total ?? 0),
    page,
    pageSize,
    lifecycleEnabled,
    summary: {
      total: Number(summary?.total ?? 0),
      pending: Number(summary?.pending ?? 0),
      inProgress: lifecycleEnabled ? Number(summary?.inProgress ?? 0) : null,
      ...(lifecycleEnabled ? { closed: Number(summary?.closed ?? 0), rejected: Number(summary?.rejected ?? 0) } : {}),
      completed: Number(summary?.completed ?? 0),
    },
  });
});

router.get("/facility/my-requests/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) {
    res.status(400).json({ error: "Invalid request ID." });
    return;
  }
  const lifecycleEnabled = await facilityWorkflowReady();
  const [row] = await db
    .select({
      ...directoryColumns,
      formName: effectiveFormName(lifecycleEnabled),
      category: effectiveCategory(lifecycleEnabled),
      status: effectiveRequestStatus(lifecycleEnabled),
      values: submissions.values,
      fieldSnapshot: submissions.fieldSnapshot,
      currentFields: templates.fields,
      remark: submissions.remark,
    })
    .from(submissions)
    .innerJoin(templates, eq(templates.id, submissions.templateId))
    .where(
      and(eq(submissions.id, id), eq(submissions.submittedById, req.user!.id), await activeFacilityRequest(submissions.id)),
    )
    .limit(1);
  // Same response for nonexistent and somebody else's request: no existence leak.
  if (!row) {
    res.status(404).json({ error: "Request not found." });
    return;
  }
  res.json({ ...row, reference: facilityRequestReference(row.id), ...await employeeFacilityHistory(row.id) });
});

router.post("/facility/my-requests", async (req, res): Promise<void> => {
  const parsed = insertFacilityFormSubmissionSchema.safeParse(req.body);
  const templateUpdatedAt = req.body?.templateUpdatedAt;
  const version =
    typeof templateUpdatedAt === "string" ? Date.parse(templateUpdatedAt) : NaN;
  if (
    !Number.isFinite(version) ||
    !parsed.success ||
    !parsed.data ||
    parsed.data.templateId < 1 ||
    parsed.data.templateId > 2147483647
  ) {
    res.status(400).json({ error: "Enter a valid template and form answers." });
    return;
  }
  const user = req.user!;
  const input = parsed.data;
  const result = await db.transaction(async (tx) => {
    // Transaction-scoped lock serializes identical retries across processes, without a new table.
    // This is submission deduplication only; it never creates or changes a booking.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(${user.id}::int, ${input.templateId}::int)`,
    );
    const [template] = await tx
      .select()
      .from(templates)
      .where(eq(templates.id, input.templateId))
      .for("share");
    if (!template)
      return { error: "Template not found.", status: 404 } as const;
    if (template.status !== "Published")
      return {
        error: "Only published forms accept requests.",
        status: 400,
      } as const;
    if (template.updatedAt.getTime() !== version)
      return {
        error:
          "This form changed while you were completing it. Close and reopen the form to review the latest questions.",
        status: 409,
      } as const;
    const fieldErrors = validateFormValues(template.fields ?? [], input.values);
    if (Object.keys(fieldErrors).length)
      return {
        error: "Please correct the highlighted answers.",
        fieldErrors,
        status: 400,
      } as const;
    const values = visibleFormValues(template.fields ?? [], input.values);
    const remark = input.remark?.trim() || null;
    const [recent] = await tx
      .select()
      .from(submissions)
      .where(
        and(
          eq(submissions.submittedById, user.id),
          eq(submissions.templateId, template.id),
          eq(submissions.values, values),
          eq(submissions.fieldSnapshot, template.fields ?? []),
          remark === null
            ? isNull(submissions.remark)
            : eq(submissions.remark, remark),
          await activeFacilityRequest(submissions.id, tx),
          gte(submissions.createdAt, new Date(Date.now() - 120_000)),
        ),
      )
      .orderBy(desc(submissions.id))
      .limit(1);
    if (recent) return { submission: recent, duplicate: true } as const;
    const [created] = await tx
      .insert(submissions)
      .values({
        templateId: template.id,
        values,
        fieldSnapshot: template.fields ?? [],
        remark,
        submittedById: user.id,
        submittedBy:
          [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
          user.email,
      })
      .returning();
    await enrolFacilitySubmission(tx, created, template, user);
    return { submission: created, duplicate: false } as const;
  });
  if ("error" in result) {
    res.status(result.status ?? 400).json({
      error: result.error,
      ...("fieldErrors" in result ? { fieldErrors: result.fieldErrors } : {}),
    });
    return;
  }
  res.status(result.duplicate ? 200 : 201).json({
    submission: {
      ...result.submission,
      reference: facilityRequestReference(result.submission.id),
    },
    duplicate: result.duplicate,
  });
});

export default router;
