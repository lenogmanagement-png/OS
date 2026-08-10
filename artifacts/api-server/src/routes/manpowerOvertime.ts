import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import {
  db,
  manpowerOvertimeRequestsTable,
  insertManpowerOvertimeRequestSchema,
} from "@workspace/db";
import { requireManpowerAuth } from "../middlewares/manpowerAuth";

const router: IRouter = Router();

router.use("/manpower/overtime-requests", requireManpowerAuth);

router.get("/manpower/overtime-requests", async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(manpowerOvertimeRequestsTable)
    .where(
      eq(manpowerOvertimeRequestsTable.manpowerUserId, req.manpowerUser!.id),
    )
    .orderBy(desc(manpowerOvertimeRequestsTable.dateApplied));
  res.json(rows);
});

router.post("/manpower/overtime-requests", async (req, res): Promise<void> => {
  const parsed = insertManpowerOvertimeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db
    .insert(manpowerOvertimeRequestsTable)
    .values({
      ...parsed.data,
      manpowerUserId: req.manpowerUser!.id,
      status: "active",
      dateApplied: new Date().toISOString().slice(0, 10),
    })
    .returning();
  res.status(201).json(created);
});

// Same request-then-approve shape as leave applications — this just
// flips status and records why, an admin route handles the actual
// approval (see adminManpowerOvertime.ts).
router.post(
  "/manpower/overtime-requests/:id/request-cancellation",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const remark =
      typeof req.body?.remark === "string" ? req.body.remark.trim() : "";
    if (!remark) {
      res
        .status(400)
        .json({ error: "A reason for the cancellation is required" });
      return;
    }
    const [reqRow] = await db
      .select()
      .from(manpowerOvertimeRequestsTable)
      .where(eq(manpowerOvertimeRequestsTable.id, id));
    if (!reqRow || reqRow.manpowerUserId !== req.manpowerUser!.id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (reqRow.status !== "active") {
      res.status(400).json({ error: "This request isn't active" });
      return;
    }
    const [updated] = await db
      .update(manpowerOvertimeRequestsTable)
      .set({ status: "cancellation_requested", cancellationRemark: remark })
      .where(eq(manpowerOvertimeRequestsTable.id, id))
      .returning();
    res.json(updated);
  },
);

export default router;
