import { Router, type IRouter } from "express";
import { eq, asc } from "drizzle-orm";
import {
  db,
  facilityResourcesTable,
  facilityBookingsTable,
  insertFacilityResourceSchema,
} from "@workspace/db";
import { saveFacilityBooking } from "./facilityBookingOperations";
import { facilityRoute, facilityWorkflowFor, FacilityWorkflowError } from "./facilityWorkflow";
import { requireModule } from "../middlewares/auth";

/**
 * Facility Management → the booking system.
 *
 * Resources (rooms, vehicles, equipment) and the bookings made against them.
 * The one rule the server actually enforces is the clash check: a resource
 * cannot be held by two bookings at once. Everything else — who may approve,
 * how far ahead you can book — is left to the register's own workflow, as in
 * the rest of the app.
 */
const router: IRouter = Router();

router.use("/facility/resources", requireModule("facility_management"));
router.use("/facility/bookings", requireModule("facility_management"));

const displayName = (user?: { firstName?: string; lastName?: string }) =>
  [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();

// ── Resources ─────────────────────────────────────────────────────────────

/** Everything, retired included — the client filters, so the picker can grey
    out an inactive resource that a historic booking still points at. */
router.get("/facility/resources", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(facilityResourcesTable)
    .orderBy(asc(facilityResourcesTable.resourceType), asc(facilityResourcesTable.name));
  res.json(rows);
});

router.post("/facility/resources", async (req, res): Promise<void> => {
  const parsed = insertFacilityResourceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db
    .insert(facilityResourcesTable)
    .values(parsed.data as any)
    .returning();
  res.status(201).json(created);
});

router.patch("/facility/resources/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(facilityResourcesTable)
    .where(eq(facilityResourcesTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Resource not found" });
    return;
  }
  const parsed = insertFacilityResourceSchema.safeParse({
    ...existing,
    ...req.body,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [updated] = await db
    .update(facilityResourcesTable)
    .set(parsed.data as any)
    .where(eq(facilityResourcesTable.id, id))
    .returning();
  res.json(updated);
});

/**
 * Deleting is deliberately awkward: a resource's past bookings are the record
 * of who had it and when, and the FK is `onDelete: "restrict"` so the database
 * refuses while any exist. Setting `active = false` is the everyday retirement
 * and the message says so.
 */
router.delete("/facility/resources/:id", async (req, res): Promise<void> => {
  if (req.user?.role !== "super_admin") {
    res.status(403).json({
      error:
        "Deleting a resource is restricted to super admins. Mark it inactive instead.",
    });
    return;
  }
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [booking] = await db
    .select({ id: facilityBookingsTable.id })
    .from(facilityBookingsTable)
    .where(eq(facilityBookingsTable.resourceId, id))
    .limit(1);
  if (booking) {
    res.status(400).json({
      error:
        "This resource has bookings against it, which are the record of who had it and when. Mark it inactive instead.",
    });
    return;
  }
  const [deleted] = await db
    .delete(facilityResourcesTable)
    .where(eq(facilityResourcesTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Resource not found" });
    return;
  }
  res.json({ ok: true });
});

// ── Bookings ──────────────────────────────────────────────────────────────

/** Soonest first — a booking register is read forwards, unlike a log. */
router.get("/facility/bookings", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(facilityBookingsTable)
    .orderBy(asc(facilityBookingsTable.startDate), asc(facilityBookingsTable.startTime));
  res.json(rows);
});

router.post("/facility/bookings", facilityRoute(async (req, res): Promise<void> => {
  const result = await saveFacilityBooking(req.user!, req.body);
  res.status(result.duplicate ? 200 : 201).json(result.booking);
}));

router.patch("/facility/bookings/:id", facilityRoute(async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw new FacilityWorkflowError(400, 'Invalid id');
  const result = await saveFacilityBooking(req.user!, req.body, id);
  res.json(result.booking);
}));

router.delete("/facility/bookings/:id", async (req, res): Promise<void> => {
  if (req.user?.role !== "super_admin") {
    res.status(403).json({
      error:
        "Deleting a booking is restricted to super admins. Cancel it instead — a cancelled booking releases the slot but keeps the record.",
    });
    return;
  }
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db.select().from(facilityBookingsTable).where(eq(facilityBookingsTable.id, id));
  if (existing?.formSubmissionId && await facilityWorkflowFor(db, existing.formSubmissionId)) {
    res.status(409).json({ error: "Managed reservations are retained for request history." });
    return;
  }
  const [deleted] = await db
    .delete(facilityBookingsTable)
    .where(eq(facilityBookingsTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Booking not found" });
    return;
  }
  res.json({ ok: true });
});

export default router;
