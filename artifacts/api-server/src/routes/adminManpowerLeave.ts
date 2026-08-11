import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import {
  db,
  manpowerLeaveApplicationsTable,
  manpowerUsersTable,
} from "@workspace/db";
import { requireAuth, requireModule } from "../middlewares/auth";

const router: IRouter = Router();

router.use(
  "/admin/leave-applications",
  requireAuth,
  requireModule("hr_administration"),
);

// Only pending cancellation requests — this is HR's review queue, not a
// general list of every leave application ever made.
router.get(
  "/admin/leave-applications/cancellation-requests",
  async (_req, res): Promise<void> => {
    const rows = await db
      .select({
        id: manpowerLeaveApplicationsTable.id,
        manpowerUserId: manpowerLeaveApplicationsTable.manpowerUserId,
        manpowerUserName: manpowerUsersTable.name,
        leaveType: manpowerLeaveApplicationsTable.leaveType,
        dateFrom: manpowerLeaveApplicationsTable.dateFrom,
        dateTo: manpowerLeaveApplicationsTable.dateTo,
        totalDays: manpowerLeaveApplicationsTable.totalDays,
        remark: manpowerLeaveApplicationsTable.remark,
        cancellationRemark: manpowerLeaveApplicationsTable.cancellationRemark,
        dateApplied: manpowerLeaveApplicationsTable.dateApplied,
      })
      .from(manpowerLeaveApplicationsTable)
      .innerJoin(
        manpowerUsersTable,
        eq(
          manpowerLeaveApplicationsTable.manpowerUserId,
          manpowerUsersTable.id,
        ),
      )
      .where(
        eq(manpowerLeaveApplicationsTable.status, "cancellation_requested"),
      );
    res.json(rows);
  },
);

// Approving a cancellation deletes the application outright — balance is
// derived from remaining rows, so deleting this one is what restores it.
// Nothing else needs to change.
router.post(
  "/admin/leave-applications/:id/approve-cancellation",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [app] = await db
      .select()
      .from(manpowerLeaveApplicationsTable)
      .where(
        and(
          eq(manpowerLeaveApplicationsTable.id, id),
          eq(manpowerLeaveApplicationsTable.status, "cancellation_requested"),
        ),
      );
    if (!app) {
      res.status(404).json({ error: "Not found, or not pending cancellation" });
      return;
    }
    await db
      .delete(manpowerLeaveApplicationsTable)
      .where(eq(manpowerLeaveApplicationsTable.id, id));
    res.status(204).end();
  },
);

// Rejecting a cancellation just puts the application back to "active" —
// HR decided the leave should stand, nothing about the balance changes
// since it was never restored in the first place.
router.post(
  "/admin/leave-applications/:id/reject-cancellation",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [app] = await db
      .select()
      .from(manpowerLeaveApplicationsTable)
      .where(
        and(
          eq(manpowerLeaveApplicationsTable.id, id),
          eq(manpowerLeaveApplicationsTable.status, "cancellation_requested"),
        ),
      );
    if (!app) {
      res.status(404).json({ error: "Not found, or not pending cancellation" });
      return;
    }
    const [updated] = await db
      .update(manpowerLeaveApplicationsTable)
      .set({ status: "active" })
      .where(eq(manpowerLeaveApplicationsTable.id, id))
      .returning();
    res.json(updated);
  },
);

export default router;
