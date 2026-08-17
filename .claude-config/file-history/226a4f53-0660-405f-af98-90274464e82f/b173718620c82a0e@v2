import { Router, type IRouter } from "express";
import { eq, asc, desc } from "drizzle-orm";
import path from "path";
import {
  db,
  manpowerUsersTable,
  manpowerTimesheetPeriodsTable,
  manpowerTimesheetEntriesTable,
  manpowerLeaveApplicationsTable,
  manpowerOvertimeRequestsTable,
  manpowerLeaveAttachmentsTable,
  manpowerTimesheetAttachmentsTable,
  manpowerOvertimeAttachmentsTable,
  manpowerClaimSubmissionsTable,
  manpowerClaimAttachmentsTable,
  signaturesTable,
} from "@workspace/db";
import { requireAuth, requireModule } from "../middlewares/auth";
import { uploadDir } from "../lib/paths";
import { withLines } from "./manpowerClaims";

const router: IRouter = Router();

// A super admin looking at someone else's timesheet/leave/OT records —
// deliberately a separate file and a separate auth gate from
// manpowerTimesheets.ts / manpowerOvertime.ts, which use
// requireManpowerAuth (the Manpower account's OWN session). This is the
// opposite direction: staff, authenticated as staff, reading — and, via
// the verify routes below, marking as reviewed — a specific Manpower
// account's records. Everything else here stays read-only; verifying is
// the one write this file is allowed to do.
router.use(
  "/admin/manpower-users",
  requireAuth,
  requireModule("hr_administration"),
);

async function loadManpowerUser(id: number) {
  const [user] = await db
    .select()
    .from(manpowerUsersTable)
    .where(eq(manpowerUsersTable.id, id));
  return user ?? null;
}

router.get(
  "/admin/manpower-users/:id/timesheet-periods",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const user = await loadManpowerUser(id);
    if (!user) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rows = await db
      .select()
      .from(manpowerTimesheetPeriodsTable)
      .where(eq(manpowerTimesheetPeriodsTable.manpowerUserId, id))
      .orderBy(desc(manpowerTimesheetPeriodsTable.dateStart));
    res.json(rows);
  },
);

router.get(
  "/admin/manpower-users/:id/timesheet-periods/:periodId",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const periodId = Number(req.params.periodId);
    if (!Number.isInteger(id) || !Number.isInteger(periodId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [period] = await db
      .select()
      .from(manpowerTimesheetPeriodsTable)
      .where(eq(manpowerTimesheetPeriodsTable.id, periodId));
    // Same ownership check as the Manpower-facing route, just checked
    // against the :id in the URL instead of a session — a staff member
    // can only ever see the periods that actually belong to the account
    // they clicked into, never fetch a periodId belonging to someone else
    // by editing the URL.
    if (!period || period.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const entries = await db
      .select()
      .from(manpowerTimesheetEntriesTable)
      .where(eq(manpowerTimesheetEntriesTable.periodId, periodId))
      .orderBy(asc(manpowerTimesheetEntriesTable.date));
    res.json({ ...period, entries });
  },
);

router.get(
  "/admin/manpower-users/:id/leave-applications",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const user = await loadManpowerUser(id);
    if (!user) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rows = await db
      .select()
      .from(manpowerLeaveApplicationsTable)
      .where(eq(manpowerLeaveApplicationsTable.manpowerUserId, id))
      .orderBy(desc(manpowerLeaveApplicationsTable.dateApplied));
    res.json(rows);
  },
);

router.get(
  "/admin/manpower-users/:id/overtime-requests",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const user = await loadManpowerUser(id);
    if (!user) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rows = await db
      .select()
      .from(manpowerOvertimeRequestsTable)
      .where(eq(manpowerOvertimeRequestsTable.manpowerUserId, id))
      .orderBy(desc(manpowerOvertimeRequestsTable.dateApplied));
    res.json(rows);
  },
);

// All three verify routes take the same shape: toggle-able (the client
// sends the desired state, not just "mark verified"), and each still
// re-checks ownership against the :id in the URL — a staff member can
// never verify a record belonging to a different account, even by
// guessing an id, since the WHERE clause always includes manpowerUserId.

router.patch(
  "/admin/manpower-users/:id/timesheet-periods/:periodId/verify",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const periodId = Number(req.params.periodId);
    const verified = req.body?.verified;
    if (!Number.isInteger(id) || !Number.isInteger(periodId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    if (typeof verified !== "boolean") {
      res.status(400).json({ error: "verified must be a boolean" });
      return;
    }
    const [period] = await db
      .select()
      .from(manpowerTimesheetPeriodsTable)
      .where(eq(manpowerTimesheetPeriodsTable.id, periodId));
    if (!period || period.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const [updated] = await db
      .update(manpowerTimesheetPeriodsTable)
      .set({ verified })
      .where(eq(manpowerTimesheetPeriodsTable.id, periodId))
      .returning();
    res.json(updated);
  },
);

router.patch(
  "/admin/manpower-users/:id/leave-applications/:appId/verify",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const appId = Number(req.params.appId);
    const verified = req.body?.verified;
    if (!Number.isInteger(id) || !Number.isInteger(appId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    if (typeof verified !== "boolean") {
      res.status(400).json({ error: "verified must be a boolean" });
      return;
    }
    const [app] = await db
      .select()
      .from(manpowerLeaveApplicationsTable)
      .where(eq(manpowerLeaveApplicationsTable.id, appId));
    if (!app || app.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const [updated] = await db
      .update(manpowerLeaveApplicationsTable)
      .set({ verified })
      .where(eq(manpowerLeaveApplicationsTable.id, appId))
      .returning();
    res.json(updated);
  },
);

router.patch(
  "/admin/manpower-users/:id/overtime-requests/:reqId/verify",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const reqId = Number(req.params.reqId);
    const verified = req.body?.verified;
    if (!Number.isInteger(id) || !Number.isInteger(reqId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    if (typeof verified !== "boolean") {
      res.status(400).json({ error: "verified must be a boolean" });
      return;
    }
    const [otRequest] = await db
      .select()
      .from(manpowerOvertimeRequestsTable)
      .where(eq(manpowerOvertimeRequestsTable.id, reqId));
    if (!otRequest || otRequest.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const [updated] = await db
      .update(manpowerOvertimeRequestsTable)
      .set({ verified })
      .where(eq(manpowerOvertimeRequestsTable.id, reqId))
      .returning();
    res.json(updated);
  },
);

// ── Attachments (staff view-only — uploading happens only from the
// Manpower side, see manpowerLeaveAttachments.ts / manpowerTimesheet-
// Attachments.ts / manpowerOvertimeAttachments.ts). Every route below
// re-verifies the record actually belongs to the :id in the URL before
// listing or serving anything, same ownership discipline as the rest of
// this file.

const LEAVE_UPLOADS_DIR = uploadDir("uploads-leave");
const TIMESHEET_UPLOADS_DIR = uploadDir("uploads-timesheet");
const OVERTIME_UPLOADS_DIR = uploadDir("uploads-overtime");

router.get(
  "/admin/manpower-users/:id/timesheet-periods/:periodId/attachments",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const periodId = Number(req.params.periodId);
    if (!Number.isInteger(id) || !Number.isInteger(periodId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [period] = await db
      .select()
      .from(manpowerTimesheetPeriodsTable)
      .where(eq(manpowerTimesheetPeriodsTable.id, periodId));
    if (!period || period.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rows = await db
      .select()
      .from(manpowerTimesheetAttachmentsTable)
      .where(eq(manpowerTimesheetAttachmentsTable.periodId, periodId))
      .orderBy(manpowerTimesheetAttachmentsTable.createdAt);
    res.json(rows);
  },
);

router.get(
  "/admin/manpower-users/:id/timesheet-attachments/:attachmentId/file",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const attachmentId = Number(req.params.attachmentId);
    if (!Number.isInteger(id) || !Number.isInteger(attachmentId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [row] = await db
      .select()
      .from(manpowerTimesheetAttachmentsTable)
      .where(eq(manpowerTimesheetAttachmentsTable.id, attachmentId));
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const [period] = await db
      .select()
      .from(manpowerTimesheetPeriodsTable)
      .where(eq(manpowerTimesheetPeriodsTable.id, row.periodId));
    if (!period || period.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${row.originalName}"`,
    );
    res.sendFile(path.join(TIMESHEET_UPLOADS_DIR, row.filename));
  },
);

router.get(
  "/admin/manpower-users/:id/leave-applications/:appId/attachments",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const appId = Number(req.params.appId);
    if (!Number.isInteger(id) || !Number.isInteger(appId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [app] = await db
      .select()
      .from(manpowerLeaveApplicationsTable)
      .where(eq(manpowerLeaveApplicationsTable.id, appId));
    if (!app || app.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rows = await db
      .select()
      .from(manpowerLeaveAttachmentsTable)
      .where(eq(manpowerLeaveAttachmentsTable.leaveApplicationId, appId))
      .orderBy(manpowerLeaveAttachmentsTable.createdAt);
    res.json(rows);
  },
);

router.get(
  "/admin/manpower-users/:id/leave-attachments/:attachmentId/file",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const attachmentId = Number(req.params.attachmentId);
    if (!Number.isInteger(id) || !Number.isInteger(attachmentId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [row] = await db
      .select()
      .from(manpowerLeaveAttachmentsTable)
      .where(eq(manpowerLeaveAttachmentsTable.id, attachmentId));
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const [app] = await db
      .select()
      .from(manpowerLeaveApplicationsTable)
      .where(eq(manpowerLeaveApplicationsTable.id, row.leaveApplicationId));
    if (!app || app.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${row.originalName}"`,
    );
    res.sendFile(path.join(LEAVE_UPLOADS_DIR, row.filename));
  },
);

router.get(
  "/admin/manpower-users/:id/overtime-requests/:reqId/attachments",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const reqId = Number(req.params.reqId);
    if (!Number.isInteger(id) || !Number.isInteger(reqId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [otRequest] = await db
      .select()
      .from(manpowerOvertimeRequestsTable)
      .where(eq(manpowerOvertimeRequestsTable.id, reqId));
    if (!otRequest || otRequest.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rows = await db
      .select()
      .from(manpowerOvertimeAttachmentsTable)
      .where(eq(manpowerOvertimeAttachmentsTable.overtimeRequestId, reqId))
      .orderBy(manpowerOvertimeAttachmentsTable.createdAt);
    res.json(rows);
  },
);

router.get(
  "/admin/manpower-users/:id/overtime-attachments/:attachmentId/file",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const attachmentId = Number(req.params.attachmentId);
    if (!Number.isInteger(id) || !Number.isInteger(attachmentId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [row] = await db
      .select()
      .from(manpowerOvertimeAttachmentsTable)
      .where(eq(manpowerOvertimeAttachmentsTable.id, attachmentId));
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const [otRequest] = await db
      .select()
      .from(manpowerOvertimeRequestsTable)
      .where(eq(manpowerOvertimeRequestsTable.id, row.overtimeRequestId));
    if (!otRequest || otRequest.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${row.originalName}"`,
    );
    res.sendFile(path.join(OVERTIME_UPLOADS_DIR, row.filename));
  },
);

// ── Expense claims ──────────────────────────────────────────────────────
// Same discipline as everything above: reads are scoped to the :id in the
// URL, and the only writes are verifying and signing.

const CLAIM_UPLOADS_DIR = uploadDir("uploads-claims");

router.get(
  "/admin/manpower-users/:id/claims",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const user = await loadManpowerUser(id);
    if (!user) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rows = await db
      .select()
      .from(manpowerClaimSubmissionsTable)
      .where(eq(manpowerClaimSubmissionsTable.manpowerUserId, id))
      .orderBy(desc(manpowerClaimSubmissionsTable.dateApplied));
    res.json(await withLines(rows));
  },
);

router.patch(
  "/admin/manpower-users/:id/claims/:claimId/verify",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const claimId = Number(req.params.claimId);
    const verified = req.body?.verified;
    if (!Number.isInteger(id) || !Number.isInteger(claimId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    if (typeof verified !== "boolean") {
      res.status(400).json({ error: "verified must be a boolean" });
      return;
    }
    const [claim] = await db
      .select()
      .from(manpowerClaimSubmissionsTable)
      .where(eq(manpowerClaimSubmissionsTable.id, claimId));
    if (!claim || claim.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const [updated] = await db
      .update(manpowerClaimSubmissionsTable)
      .set({ verified })
      .where(eq(manpowerClaimSubmissionsTable.id, claimId))
      .returning();
    res.json(updated);
  },
);

// Sign the claim as HR. The signer is always the session user — there is no
// userId in the body — so this can only ever apply your own signature.
// Signing also marks the claim verified: putting your signature on it is a
// stronger statement than the checkbox, so leaving the two out of step would
// be misleading on the review screen.
router.post(
  "/admin/manpower-users/:id/claims/:claimId/sign",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const claimId = Number(req.params.claimId);
    if (!Number.isInteger(id) || !Number.isInteger(claimId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const user = req.user!;
    const [claim] = await db
      .select()
      .from(manpowerClaimSubmissionsTable)
      .where(eq(manpowerClaimSubmissionsTable.id, claimId));
    if (!claim || claim.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    // Refuse rather than sign with nothing to show — the point is placing a
    // real signature on the printed claim form.
    const [signature] = await db
      .select()
      .from(signaturesTable)
      .where(eq(signaturesTable.userId, user.id));
    if (!signature) {
      res.status(400).json({
        error:
          "You don't have a signature on file — upload one on your Account Profile first.",
      });
      return;
    }

    const [updated] = await db
      .update(manpowerClaimSubmissionsTable)
      .set({
        verified: true,
        verifiedByUserId: user.id,
        verifiedByName: `${user.firstName} ${user.lastName}`.trim(),
        verifiedByPosition: user.position ?? null,
        verifiedSignedAt: new Date(),
      })
      .where(eq(manpowerClaimSubmissionsTable.id, claimId))
      .returning();
    res.json(updated);
  },
);

// Restricted to whoever signed and to super admins — nobody else gets to
// strip someone's signature off a claim, but the signer must be able to undo
// an accidental press. `verified` is left alone: unsigning withdraws the
// signature, not the fact that the claim was looked at.
router.delete(
  "/admin/manpower-users/:id/claims/:claimId/sign",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const claimId = Number(req.params.claimId);
    if (!Number.isInteger(id) || !Number.isInteger(claimId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const user = req.user!;
    const [claim] = await db
      .select()
      .from(manpowerClaimSubmissionsTable)
      .where(eq(manpowerClaimSubmissionsTable.id, claimId));
    if (!claim || claim.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (!claim.verifiedByUserId) {
      res.json(claim);
      return;
    }
    if (claim.verifiedByUserId !== user.id && user.role !== "super_admin") {
      res
        .status(403)
        .json({ error: "Only the person who signed this claim can remove it." });
      return;
    }
    const [updated] = await db
      .update(manpowerClaimSubmissionsTable)
      .set({
        verifiedByUserId: null,
        verifiedByName: null,
        verifiedByPosition: null,
        verifiedSignedAt: null,
      })
      .where(eq(manpowerClaimSubmissionsTable.id, claimId))
      .returning();
    res.json(updated);
  },
);

router.get(
  "/admin/manpower-users/:id/claims/:claimId/attachments",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const claimId = Number(req.params.claimId);
    if (!Number.isInteger(id) || !Number.isInteger(claimId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [claim] = await db
      .select()
      .from(manpowerClaimSubmissionsTable)
      .where(eq(manpowerClaimSubmissionsTable.id, claimId));
    if (!claim || claim.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rows = await db
      .select()
      .from(manpowerClaimAttachmentsTable)
      .where(eq(manpowerClaimAttachmentsTable.claimId, claimId))
      .orderBy(manpowerClaimAttachmentsTable.createdAt);
    res.json(rows);
  },
);

router.get(
  "/admin/manpower-users/:id/claim-attachments/:attachmentId/file",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    const attachmentId = Number(req.params.attachmentId);
    if (!Number.isInteger(id) || !Number.isInteger(attachmentId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [row] = await db
      .select()
      .from(manpowerClaimAttachmentsTable)
      .where(eq(manpowerClaimAttachmentsTable.id, attachmentId));
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const [claim] = await db
      .select()
      .from(manpowerClaimSubmissionsTable)
      .where(eq(manpowerClaimSubmissionsTable.id, row.claimId));
    if (!claim || claim.manpowerUserId !== id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${row.originalName}"`,
    );
    res.sendFile(path.join(CLAIM_UPLOADS_DIR, row.filename));
  },
);

export default router;
