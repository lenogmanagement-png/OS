import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import {
  db,
  incidentRegisterTable,
  insertIncidentRegisterSchema,
} from "@workspace/db";
import { requireOperationOrSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hse/incidents", requireOperationOrSuperAdmin);

router.get("/hse/incidents", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(incidentRegisterTable)
    .orderBy(desc(incidentRegisterTable.incidentDate));
  res.json(rows);
});

router.post("/hse/incidents", async (req, res): Promise<void> => {
  const parsed = insertIncidentRegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db
    .insert(incidentRegisterTable)
    .values(parsed.data)
    .returning();
  res.status(201).json(created);
});

router.patch("/hse/incidents/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(incidentRegisterTable)
    .where(eq(incidentRegisterTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  const merged = { ...existing, ...req.body };
  const parsed = insertIncidentRegisterSchema.safeParse(merged);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // status/closedAt are managed by this endpoint directly via req.body
  // rather than the insert schema (which omits them, same reasoning as
  // Inspection Schedule's caseStatus — closing is an explicit action,
  // not a side effect of editing other fields).
  const status =
    req.body.status === "closed"
      ? "closed"
      : req.body.status === "open"
        ? "open"
        : existing.status;
  const closedAt =
    status === "closed"
      ? existing.status === "closed"
        ? existing.closedAt
        : new Date()
      : null;

  const [updated] = await db
    .update(incidentRegisterTable)
    .set({ ...parsed.data, status, closedAt })
    .where(eq(incidentRegisterTable.id, id))
    .returning();

  res.json(updated);
});

// No DELETE — this is a compliance case log, not disposable planning
// data, same reasoning as Inspection Schedule and UAUC.

export default router;
