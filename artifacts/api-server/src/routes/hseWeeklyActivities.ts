import { Router, type IRouter } from "express";
import { eq, asc } from "drizzle-orm";
import { db, hseWeeklyActivitiesTable, insertHseWeeklyActivitySchema } from "@workspace/db";
import { requireOperationOrSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hse/weekly-activities", requireOperationOrSuperAdmin);

router.get("/hse/weekly-activities", async (_req, res): Promise<void> => {
  const rows = await db.select().from(hseWeeklyActivitiesTable).orderBy(asc(hseWeeklyActivitiesTable.activityDate));
  res.json(rows);
});

router.post("/hse/weekly-activities", async (req, res): Promise<void> => {
  const parsed = insertHseWeeklyActivitySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db.insert(hseWeeklyActivitiesTable).values(parsed.data).returning();
  res.status(201).json(created);
});

router.patch("/hse/weekly-activities/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db.select().from(hseWeeklyActivitiesTable).where(eq(hseWeeklyActivitiesTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  const merged = { ...existing, ...req.body };
  const parsed = insertHseWeeklyActivitySchema.safeParse(merged);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [updated] = await db
    .update(hseWeeklyActivitiesTable)
    .set(parsed.data)
    .where(eq(hseWeeklyActivitiesTable.id, id))
    .returning();
  res.json(updated);
});

router.delete("/hse/weekly-activities/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  await db.delete(hseWeeklyActivitiesTable).where(eq(hseWeeklyActivitiesTable.id, id));
  res.status(204).end();
});

export default router;
