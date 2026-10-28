import type { Request, Response, NextFunction } from "express";
import { and, eq, sql, inArray } from "drizzle-orm";
import {
  db,
  facilityRequestStaffTable as staff,
  facilityRequestWorkflowsTable as workflows,
  facilityRequestEventsTable as events,
  facilityFormWorkflowPoliciesTable as policies,
  facilityFormSubmissionsTable as submissions,
  facilityBookingsTable as bookings,
  usersTable,
  facilityRequestApproversTable as approvers,
  facilityApprovalConfigurationAuthoritiesTable as authorities,
  type PublicUser,
  type FacilityFormSubmission,
  type FacilityFormTemplate,
} from "@workspace/db";
import { hasModuleAccess, canWriteModule } from "@workspace/db/permissions";
import {
  facilityTransitionError,
  type FacilityRequestStatus,
} from "../../../../lib/db/src/facility-workflow-rules";
import { requireActiveFacilityRequest } from "./facilityRequestArchives";
export type FacilityExecutor = Pick<
  typeof db,
  "execute" | "select" | "insert" | "update"
>;
export class FacilityWorkflowError extends Error {
  constructor(
    public status: number,
    message: string,
    public fieldErrors?: Record<string, string>,
  ) {
    super(message);
  }
}
export const facilityRoute =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch((err) => {
      if (err instanceof FacilityWorkflowError)
        res
          .status(err.status)
          .json({
            error: err.message,
            ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
          });
      else next(err);
    });
// Backwards-compatible before the additive migration is applied. No cache or startup schema writes.
export async function facilityWorkflowReady(tx: FacilityExecutor = db) {
  const result = await tx.execute(
    sql`SELECT to_regclass('public.facility_request_workflows') IS NOT NULL AND to_regclass('public.facility_request_events') IS NOT NULL AND to_regclass('public.facility_request_staff') IS NOT NULL AND to_regclass('public.facility_form_workflow_policies') IS NOT NULL AND to_regclass('public.facility_request_config_events') IS NOT NULL AND to_regclass('public.facility_request_approvers') IS NOT NULL AND to_regclass('public.facility_approval_configuration_authorities') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='facility_request_workflows' AND column_name='approval_decision') AS ready`,
  );
  return result?.rows?.[0]?.ready === true;
}
export const actorName = (u: PublicUser) =>
  [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email;
export async function facilityEvent(
  tx: FacilityExecutor,
  submissionId: number,
  actor: PublicUser,
  type: string,
  remarks: string,
  metadata: Record<string, unknown> = {},
  visibility: "employee" | "internal" = "employee",
) {
  await tx
    .insert(events)
    .values({
      submissionId,
      actorId: actor.id,
      actorName: actorName(actor),
      type,
      remarks,
      metadata,
      visibility,
    });
}
export async function enrolFacilitySubmission(
  tx: FacilityExecutor,
  submission: FacilityFormSubmission,
  template: FacilityFormTemplate,
  actor: PublicUser,
  intakeChannel: "request" | "booking" = "request",
) {
  if (!(await facilityWorkflowReady(tx))) return;
  const [policy] = await tx
    .select()
    .from(policies)
    .where(eq(policies.templateId, template.id));
  const registered = await tx
    .insert(workflows)
    .values({
      submissionId: submission.id,
      formName: template.name,
      category: template.category,
      approvalRequired: policy?.approvalRequired ?? false,
      intakeChannel,
    })
    .onConflictDoNothing({ target: workflows.submissionId })
    .returning({ submissionId: workflows.submissionId });
  // A retry must preserve the first policy snapshot and its single submission event.
  if (!registered.length) return;
  await facilityEvent(
    tx,
    submission.id,
    actor,
    "submitted",
    "Request submitted.",
  );
}
export async function facilityStaffFor(tx: FacilityExecutor, user: PublicUser) {
  if (!hasModuleAccess(user, "facility_management")) return undefined;
  const [mapping] = await tx
    .select()
    .from(staff)
    .where(eq(staff.userId, user.id));
  return mapping && (mapping.coordinate || mapping.process || mapping.close)
    ? mapping
    : undefined;
}
export async function requireFacilityStaff(
  tx: FacilityExecutor,
  user: PublicUser,
  category: string,
  capability?: "coordinate" | "process" | "close",
  assigneeId?: number | null,
) {
  const mapping = await facilityStaffFor(tx, user);
  if (
    !mapping ||
    !mapping.categories.includes(category) ||
    (capability &&
      (!canWriteModule(user, "facility_management") || !mapping[capability])) ||
    (capability === "process" && !mapping.coordinate && assigneeId !== user.id)
  )
    throw new FacilityWorkflowError(
      403,
      "This Facility action requires an explicit staff mapping for this category.",
    );
  return mapping;
}
export async function facilityWorkflowFor(
  tx: FacilityExecutor,
  submissionId: number,
  lock = false,
) {
  if (!(await facilityWorkflowReady(tx))) return undefined;
  const query = tx
    .select()
    .from(workflows)
    .where(eq(workflows.submissionId, submissionId));
  const [row] = await (lock ? query.for("update") : query);
  return row;
}
export async function employeeFacilityWorkflows(ids: number[]) {
  if (!ids.length || !(await facilityWorkflowReady())) return [];
  return db
    .select()
    .from(workflows)
    .where(inArray(workflows.submissionId, ids));
}
export async function employeeFacilityHistory(submissionId: number) {
  if (!(await facilityWorkflowReady())) return { workflow: null, history: [] };
  const workflow = await facilityWorkflowFor(db, submissionId);
  const history = workflow
    ? await db
        .select()
        .from(events)
        .where(
          and(
            eq(events.submissionId, submissionId),
            eq(events.visibility, "employee"),
          ),
        )
        .orderBy(events.id)
    : [];
  return { workflow: workflow ?? null, history };
}
export async function transitionFacilityRequest(
  tx: FacilityExecutor,
  actor: PublicUser,
  id: number,
  revision: number,
  next: FacilityRequestStatus,
  remarks: string,
) {
  const current = await facilityWorkflowFor(tx, id, true);
  if (!current)
    throw new FacilityWorkflowError(404, "Managed request not found.");
  await requireActiveFacilityRequest(tx, id);
  const isDecision = current.status === "Awaiting Approval" && (next === "In Progress" || next === "Rejected");
  if (next === "Rejected" || isDecision) {
    const mapping = await facilityApproverFor(tx, actor);
    if (!mapping?.categories.includes(current.category))
      throw new FacilityWorkflowError(403, "An explicit Facility approver mapping for this category is required.");
  } else {
    const capability = next === "Closed" ? "close" : next === "Completed" ? "process" : "coordinate";
    await requireFacilityStaff(tx, actor, current.category, capability, current.assigneeId);
  }
  if (current.revision !== revision)
    throw new FacilityWorkflowError(
      409,
      "Request changed. Refresh before trying again.",
    );
  const error = facilityTransitionError(
    current.status as FacilityRequestStatus,
    next,
    current.approvalRequired,
    remarks,
  );
  if (error)
    throw new FacilityWorkflowError(409, error);
  if (next === "In Progress") {
    if (!current.assigneeId)
      throw new FacilityWorkflowError(
        409,
        "Assign an authorized processor before starting work.",
      );
    const [assignee] = await tx
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, current.assigneeId));
    if (!assignee || !canWriteModule(assignee, "facility_management"))
      throw new FacilityWorkflowError(
        409,
        "The assigned processor is unavailable. Reassign this request.",
      );
    await requireFacilityStaff(
      tx,
      assignee,
      current.category,
      "process",
      assignee.id,
    );
  }
  if (next === "Completed" && current.primaryBookingId) {
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, current.primaryBookingId))
      .for("update");
    if (booking && ["Pending", "Approved"].includes(booking.status)) {
      if (
        `${booking.endDate}T${booking.endTime}` >
        new Date().toISOString().slice(0, 16)
      )
        throw new FacilityWorkflowError(
          409,
          "The reservation has not ended. Complete it after the booked time.",
        );
      await tx
        .update(bookings)
        .set({ status: "Completed" })
        .where(eq(bookings.id, booking.id));
    }
  }
  const [updated] = await tx
    .update(workflows)
    .set({
      status: next,
      revision: current.revision + 1,
      updatedAt: new Date(),
      ...(next === "Completed" ? { completionRemarks: remarks } : {}),
      ...(next === "Closed" ? { closureRemarks: remarks } : {}),
      ...(isDecision ? {
        approvalDecision: next === "Rejected" ? "rejected" : "approved",
        decidedById: actor.id, decidedAt: new Date(), decisionRemarks: remarks,
        ...(next === "Rejected" ? { rejectionRemarks: remarks } : {}),
      } : {}),
    })
    .where(eq(workflows.submissionId, id))
    .returning();
  await facilityEvent(
    tx,
    id,
    actor,
    isDecision ? "decision" : "status",
    remarks || `Status changed to ${next}.`,
    { from: current.status, to: next },
  );
  return updated;
}

export async function facilityRetainsRecord(
  id: number,
  kind: "submission" | "template",
) {
  if (!(await facilityWorkflowReady())) return false;
  const rows =
    kind === "submission"
      ? await db
          .select({ id: workflows.submissionId })
          .from(workflows)
          .where(eq(workflows.submissionId, id))
          .limit(1)
      : await db
          .select({ id: workflows.submissionId })
          .from(workflows)
          .innerJoin(submissions, eq(submissions.id, workflows.submissionId))
          .where(eq(submissions.templateId, id))
          .limit(1);
  if (rows.length) return true;
  if (kind === "template")
    return (
      (
        await db
          .select()
          .from(policies)
          .where(eq(policies.templateId, id))
          .limit(1)
      ).length > 0
    );
  return false;
}

export async function facilityApproverFor(tx: FacilityExecutor, user: PublicUser) {
  if (!canWriteModule(user, "facility_management")) return undefined;
  const [mapping] = await tx.select().from(approvers).where(and(eq(approvers.userId, user.id), eq(approvers.enabled, true))).for("share");
  return mapping;
}
/** No role, display name, department, or notification ownership can bootstrap this evidence. */
export async function canManageFacilityApprovers(tx: FacilityExecutor, user: PublicUser) {
  if (!canWriteModule(user, "facility_management")) return false;
  const [authority] = await tx.select().from(authorities).where(and(eq(authorities.userId, user.id), eq(authorities.enabled, true))).for("share");
  return !!authority && authority.userId !== authority.verifiedById && !!authority.authorityReference.trim();
}
