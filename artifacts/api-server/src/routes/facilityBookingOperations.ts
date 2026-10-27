import { eq, sql, inArray } from "drizzle-orm";
import {
  db,
  facilityBookingsTable as bookings,
  facilityResourcesTable as resources,
  facilityRequestWorkflowsTable as workflows,
  facilityFormSubmissionsTable as submissions,
  insertFacilityBookingSchema,
  bookingsOverlap,
  bookingBlocks,
  type PublicUser,
} from "@workspace/db";
import type { z } from "zod/v4";
import {
  facilityWorkflowFor,
  requireFacilityStaff,
  facilityEvent,
  FacilityWorkflowError,
} from "./facilityWorkflow";
type Input = z.infer<typeof insertFacilityBookingSchema>;
const name = (u: PublicUser) =>
  [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email;
/** All Facility booking writes serialize the clash check with the resource write. */
export async function saveFacilityBooking(
  actor: PublicUser,
  body: unknown,
  bookingId?: number,
) {
  return db.transaction(async (tx) => {
    if (bookingId)
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73112, ${bookingId})`);
    const [existing] = bookingId
      ? await tx.select().from(bookings).where(eq(bookings.id, bookingId))
      : [];
    if (bookingId && !existing)
      throw new FacilityWorkflowError(404, "Booking not found");
    if (existing?.status === "Completed")
      throw new FacilityWorkflowError(409, "Completed reservations are retained and cannot be changed.");
    const parsed = insertFacilityBookingSchema.safeParse(
      existing ? { ...existing, ...(body as object) } : body,
    );
    if (!parsed.success)
      throw new FacilityWorkflowError(400, parsed.error.message);
    const input: Input = parsed.data;
    if (
      existing?.formSubmissionId &&
      input.formSubmissionId !== existing.formSubmissionId
    ) {
      const original = await facilityWorkflowFor(
        tx,
        existing.formSubmissionId,
        true,
      );
      if (original)
        throw new FacilityWorkflowError(
          409,
          "A managed reservation cannot be detached or moved to another request.",
        );
    }
    const workflow = input.formSubmissionId
      ? await facilityWorkflowFor(tx, input.formSubmissionId, true)
      : undefined;
    if (workflow) {
      const [submission] = await tx.select().from(submissions).where(eq(submissions.id, workflow.submissionId));
      // Existing Booking System intake can reserve a slot before operational review.
      // This is reservation state only; approval-required work remains unconfirmed.
      const bookingIntake = workflow.intakeChannel === "booking" && ["Submitted", "Under Review", "Awaiting Approval"].includes(workflow.status);
      const ownerIntake = bookingIntake && submission?.submittedById === actor.id;
      if (!ownerIntake) {
        const mapping = await requireFacilityStaff(tx, actor, workflow.category);
        if (!mapping.coordinate)
          await requireFacilityStaff(tx, actor, workflow.category, "process", workflow.assigneeId);
      }
      if (workflow.approvalRequired && workflow.approvalDecision !== "approved" && input.status !== "Pending")
        throw new FacilityWorkflowError(409, "Approval is required before confirming or fulfilling this reservation.");
      if (workflow.status === "Completed")
        throw new FacilityWorkflowError(
          409,
          "This request is completed. Its reservation is retained and cannot be changed.",
        );
      if (workflow.status !== "In Progress" && !bookingIntake)
        throw new FacilityWorkflowError(
          409,
          "Start processing this request before managing its reservation.",
        );
      if (input.status === "Rejected")
        throw new FacilityWorkflowError(
          403,
          "Reject the request through Request Management with an authorized decision and reason.",
        );
      if (input.status === "Completed")
        throw new FacilityWorkflowError(
          409,
          "Complete this request through Request Management so completion remarks and history are recorded.",
        );
      if (!bookingId && workflow.primaryBookingId) {
        const [primary] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, workflow.primaryBookingId));
        // Identical retries are safe; a different reservation must be an explicit edit.
        if (
          primary &&
          primary.resourceId === input.resourceId &&
          primary.startDate === input.startDate &&
          primary.startTime === input.startTime &&
          primary.endDate === input.endDate &&
          primary.endTime === input.endTime
        )
          return { booking: primary, duplicate: true };
        throw new FacilityWorkflowError(
          409,
          "This request already has a primary reservation. Edit the existing reservation.",
        );
      }
      if (bookingId && workflow.primaryBookingId !== bookingId)
        throw new FacilityWorkflowError(
          409,
          "A managed request can have only one primary reservation.",
        );
    }
    const resourceIds = [
      ...new Set([
        input.resourceId,
        ...(existing ? [existing.resourceId] : []),
      ]),
    ].sort((a, b) => a - b);
    const locked = await tx
      .select()
      .from(resources)
      .where(
        resourceIds.length === 1
          ? eq(resources.id, input.resourceId)
          : inArray(resources.id, resourceIds),
      )
      .orderBy(resources.id)
      .for("update");
    const resource = locked.find((r) => r.id === input.resourceId);
    if (!resource) throw new FacilityWorkflowError(404, "Resource not found");
    if (
      !resource.active &&
      (!existing || existing.resourceId !== input.resourceId)
    )
      throw new FacilityWorkflowError(
        400,
        "This resource is retired and cannot take new bookings.",
      );
    if (bookingBlocks(input.status)) {
      const candidates = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.resourceId, input.resourceId));
      if (
        candidates.some(
          (b) =>
            b.id !== bookingId &&
            bookingBlocks(b.status) &&
            bookingsOverlap(b, input),
        )
      )
        throw new FacilityWorkflowError(
          409,
          `${resource.name} is already booked during this interval.`,
        );
    }
    const {
      requestedBy: _r,
      requestedById: _ri,
      decidedBy: _d,
      decidedById: _di,
      decidedAt: _da,
      ...data
    } = input;
    const decided =
      existing &&
      input.status !== existing.status &&
      ["Approved", "Rejected"].includes(input.status)
        ? {
            decidedBy: name(actor),
            decidedById: actor.id,
            decidedAt: new Date(),
          }
        : input.status === "Pending"
          ? { decidedBy: null, decidedById: null, decidedAt: null }
          : existing
            ? {
                decidedBy: existing.decidedBy,
                decidedById: existing.decidedById,
                decidedAt: existing.decidedAt,
              }
            : {};
    const [saved] = existing
      ? await tx
          .update(bookings)
          .set({ ...data, ...decided })
          .where(eq(bookings.id, existing.id))
          .returning()
      : await tx
          .insert(bookings)
          .values({
            ...data,
            requestedBy: name(actor),
            requestedById: actor.id,
          })
          .returning();
    if (workflow) {
      await tx
        .update(workflows)
        .set({
          primaryBookingId: saved.id,
          revision: workflow.revision + 1,
          updatedAt: new Date(),
        })
        .where(eq(workflows.submissionId, workflow.submissionId));
      await facilityEvent(
        tx,
        workflow.submissionId,
        actor,
        existing ? "reservation_updated" : "reservation_created",
        existing ? "Reservation updated." : "Primary reservation created.",
        { bookingId: saved.id, status: saved.status },
      );
    }
    return { booking: saved, duplicate: false };
  });
}
