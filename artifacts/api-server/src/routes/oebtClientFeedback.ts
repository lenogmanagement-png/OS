import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import {
  db,
  oebtClientFeedbackTable,
  insertOebtClientFeedbackSchema,
  CLIENT_FEEDBACK_SERVICES,
  type ClientFeedbackService,
} from "@workspace/db";
import { requireModule } from "../middlewares/auth";

/**
 * OEBT → Client Feedback Action Tracker.
 *
 * Two service lines — Manpower Supply Services and Other Services — over one
 * table, selected with `?service=`. Everything the register rolls up (Net
 * Promoter Score, the key-theme breakdown, what is overdue) is derived from
 * the rows on read; none of it is stored.
 */
const router: IRouter = Router();

router.use("/oebt/client-feedback", requireModule("oebt"));

const displayName = (user?: { firstName?: string; lastName?: string }) =>
  [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();

const isService = (v: unknown): v is ClientFeedbackService =>
  typeof v === "string" &&
  (CLIENT_FEEDBACK_SERVICES as readonly string[]).includes(v);

/**
 * Newest first — a feedback register is read from the top, unlike the CAPA
 * log, which mirrors a numbered paper document. Without `?service` it
 * returns both lines, which is what a combined dashboard would want.
 */
router.get("/oebt/client-feedback", async (req, res): Promise<void> => {
  const { service } = req.query;
  if (service !== undefined && !isService(service)) {
    res.status(400).json({ error: "Unknown service" });
    return;
  }
  const rows = await db
    .select()
    .from(oebtClientFeedbackTable)
    .where(
      service ? eq(oebtClientFeedbackTable.serviceType, service) : undefined,
    )
    .orderBy(
      desc(oebtClientFeedbackTable.dateRecorded),
      desc(oebtClientFeedbackTable.id),
    );
  res.json(rows);
});

router.post("/oebt/client-feedback", async (req, res): Promise<void> => {
  const parsed = insertOebtClientFeedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  // Both are taken from the session, never from the body: who logged this and
  // what it was before are records, not inputs. A brand-new row has no
  // previous status by definition.
  const { previousStatus: _p, recordedBy: _r, recordedById: _i, ...data } =
    parsed.data;
  const [created] = await db
    .insert(oebtClientFeedbackTable)
    .values({
      ...(data as any),
      previousStatus: null,
      recordedBy: displayName(req.user) || req.user?.email || null,
      recordedById: req.user?.id ?? null,
    })
    .returning();
  res.status(201).json(created);
});

router.patch("/oebt/client-feedback/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(oebtClientFeedbackTable)
    .where(eq(oebtClientFeedbackTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  // Merge before validating, so a partial PATCH still passes full-record
  // validation — the convention every register here follows.
  const parsed = insertOebtClientFeedbackSchema.safeParse({
    ...existing,
    ...req.body,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { previousStatus: _p, recordedBy: _r, recordedById: _i, ...data } =
    parsed.data;

  const [updated] = await db
    .update(oebtClientFeedbackTable)
    .set({
      ...(data as any),
      // The whole point of the column: it always says what the row was
      // carrying before its current status. An edit that leaves the status
      // alone must not overwrite it with the status's own value.
      previousStatus:
        data.status === existing.status
          ? existing.previousStatus
          : existing.status,
    })
    .where(eq(oebtClientFeedbackTable.id, id))
    .returning();
  res.json(updated);
});

/**
 * Super admins only, on the same reasoning as the other OEBT registers: the
 * row is the only record that this feedback was ever received.
 */
router.delete("/oebt/client-feedback/:id", async (req, res): Promise<void> => {
  if (req.user?.role !== "super_admin") {
    res.status(403).json({
      error: "Deleting a client feedback record is restricted to super admins.",
    });
    return;
  }
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deleted] = await db
    .delete(oebtClientFeedbackTable)
    .where(eq(oebtClientFeedbackTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  res.json({ ok: true });
});

export default router;
