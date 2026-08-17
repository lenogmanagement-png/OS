import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import {
  db,
  manpowerClaimSubmissionsTable,
  manpowerUsersTable,
} from "@workspace/db";
import { requireAuth, requireModule } from "../middlewares/auth";
import { withLines } from "./manpowerClaims";

const router: IRouter = Router();

router.use("/admin/claims", requireAuth, requireModule("hr_administration"));

router.get(
  "/admin/claims/cancellation-requests",
  async (_req, res): Promise<void> => {
    const rows = await db
      .select({
        id: manpowerClaimSubmissionsTable.id,
        manpowerUserId: manpowerClaimSubmissionsTable.manpowerUserId,
        manpowerUserName: manpowerUsersTable.name,
        companyName: manpowerClaimSubmissionsTable.companyName,
        purpose: manpowerClaimSubmissionsTable.purpose,
        verified: manpowerClaimSubmissionsTable.verified,
        verifiedByName: manpowerClaimSubmissionsTable.verifiedByName,
        cancellationRemark: manpowerClaimSubmissionsTable.cancellationRemark,
        dateApplied: manpowerClaimSubmissionsTable.dateApplied,
      })
      .from(manpowerClaimSubmissionsTable)
      .innerJoin(
        manpowerUsersTable,
        eq(manpowerClaimSubmissionsTable.manpowerUserId, manpowerUsersTable.id),
      )
      .where(eq(manpowerClaimSubmissionsTable.status, "cancellation_requested"));
    // Lines come along so the reviewer can see what is actually being
    // withdrawn — the amount is the whole point of the decision here.
    res.json(await withLines(rows));
  },
);

router.post(
  "/admin/claims/:id/approve-cancellation",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [claim] = await db
      .select()
      .from(manpowerClaimSubmissionsTable)
      .where(
        and(
          eq(manpowerClaimSubmissionsTable.id, id),
          eq(manpowerClaimSubmissionsTable.status, "cancellation_requested"),
        ),
      );
    if (!claim) {
      res.status(404).json({ error: "Not found, or not pending cancellation" });
      return;
    }
    // Lines and attachment rows go with it through their cascading foreign
    // keys. The uploaded files are deliberately left on disk: they are the
    // only surviving evidence of a claim that was withdrawn, and an orphaned
    // receipt costs far less than one deleted from under an audit.
    await db
      .delete(manpowerClaimSubmissionsTable)
      .where(eq(manpowerClaimSubmissionsTable.id, id));
    res.status(204).end();
  },
);

router.post(
  "/admin/claims/:id/reject-cancellation",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [claim] = await db
      .select()
      .from(manpowerClaimSubmissionsTable)
      .where(
        and(
          eq(manpowerClaimSubmissionsTable.id, id),
          eq(manpowerClaimSubmissionsTable.status, "cancellation_requested"),
        ),
      );
    if (!claim) {
      res.status(404).json({ error: "Not found, or not pending cancellation" });
      return;
    }
    const [updated] = await db
      .update(manpowerClaimSubmissionsTable)
      .set({ status: "active" })
      .where(eq(manpowerClaimSubmissionsTable.id, id))
      .returning();
    res.json(updated);
  },
);

export default router;
