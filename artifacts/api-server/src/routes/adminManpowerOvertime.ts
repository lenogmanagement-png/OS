import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import {
  db,
  manpowerOvertimeRequestsTable,
  manpowerUsersTable,
} from "@workspace/db";
import { requireAuth, requireModule } from "../middlewares/auth";

const router: IRouter = Router();

router.use(
  "/admin/overtime-requests",
  requireAuth,
  requireModule("hr_administration"),
);

router.get(
  "/admin/overtime-requests/cancellation-requests",
  async (_req, res): Promise<void> => {
    const rows = await db
      .select({
        id: manpowerOvertimeRequestsTable.id,
        manpowerUserId: manpowerOvertimeRequestsTable.manpowerUserId,
        manpowerUserName: manpowerUsersTable.name,
        companyName: manpowerOvertimeRequestsTable.companyName,
        dateOt: manpowerOvertimeRequestsTable.dateOt,
        timeFrom: manpowerOvertimeRequestsTable.timeFrom,
        timeTo: manpowerOvertimeRequestsTable.timeTo,
        purpose: manpowerOvertimeRequestsTable.purpose,
        cancellationRemark: manpowerOvertimeRequestsTable.cancellationRemark,
        dateApplied: manpowerOvertimeRequestsTable.dateApplied,
      })
      .from(manpowerOvertimeRequestsTable)
      .innerJoin(
        manpowerUsersTable,
        eq(manpowerOvertimeRequestsTable.manpowerUserId, manpowerUsersTable.id),
      )
      .where(
        eq(manpowerOvertimeRequestsTable.status, "cancellation_requested"),
      );
    res.json(rows);
  },
);

router.post(
  "/admin/overtime-requests/:id/approve-cancellation",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [reqRow] = await db
      .select()
      .from(manpowerOvertimeRequestsTable)
      .where(
        and(
          eq(manpowerOvertimeRequestsTable.id, id),
          eq(manpowerOvertimeRequestsTable.status, "cancellation_requested"),
        ),
      );
    if (!reqRow) {
      res.status(404).json({ error: "Not found, or not pending cancellation" });
      return;
    }
    await db
      .delete(manpowerOvertimeRequestsTable)
      .where(eq(manpowerOvertimeRequestsTable.id, id));
    res.status(204).end();
  },
);

router.post(
  "/admin/overtime-requests/:id/reject-cancellation",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [reqRow] = await db
      .select()
      .from(manpowerOvertimeRequestsTable)
      .where(
        and(
          eq(manpowerOvertimeRequestsTable.id, id),
          eq(manpowerOvertimeRequestsTable.status, "cancellation_requested"),
        ),
      );
    if (!reqRow) {
      res.status(404).json({ error: "Not found, or not pending cancellation" });
      return;
    }
    const [updated] = await db
      .update(manpowerOvertimeRequestsTable)
      .set({ status: "active" })
      .where(eq(manpowerOvertimeRequestsTable.id, id))
      .returning();
    res.json(updated);
  },
);

export default router;
