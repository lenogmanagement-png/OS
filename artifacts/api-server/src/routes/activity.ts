import { Router, type IRouter } from "express";
import { desc } from "drizzle-orm";
import { db, activityLogTable } from "@workspace/db";
import { requireModule } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/activity", requireModule("system"));

router.get("/activity", async (req, res): Promise<void> => {
  const rawLimit =
    typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : NaN;
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(rawLimit, 1), 200)
    : 100;

  const rows = await db
    .select()
    .from(activityLogTable)
    .orderBy(desc(activityLogTable.createdAt))
    .limit(limit);

  res.json(
    rows.map((r) => ({
      ...r,
      createdAt:
        r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
    })),
  );
});

export default router;
