import { Router, type IRouter } from "express";
import { eq, and, ne, asc } from "drizzle-orm";
import {
  db,
  facilityResourcesTable,
  facilityBookingsTable,
  insertFacilityResourceSchema,
  insertFacilityBookingSchema,
  bookingsOverlap,
  bookingBlocks,
  type FacilityBooking,
} from "@workspace/db";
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

/**
 * The clash check. Returns the first blocking booking of the same resource
 * whose interval overlaps, or null.
 *
 * Done in JS over that resource's blocking bookings rather than as a SQL
 * predicate: `bookingsOverlap` is the single definition of "overlap" the
 * client warns from too, and a resource has few enough live bookings that
 * fetching them costs nothing. `excludeId` is the booking being edited — a
 * booking always overlaps itself.
 */
async function findClash(
  resourceId: number,
  candidate: {
    startDate: string;
    startTime: string;
    endDate: string;
    endTime: string;
  },
  excludeId?: number,
): Promise<FacilityBooking | null> {
  const existing = await db
    .select()
    .from(facilityBookingsTable)
    .where(
      excludeId
        ? and(
            eq(facilityBookingsTable.resourceId, resourceId),
            ne(facilityBookingsTable.id, excludeId),
          )
        : eq(facilityBookingsTable.resourceId, resourceId),
    );
  return (
    existing.find((b) => bookingBlocks(b.status) && bookingsOverlap(b, candidate)) ??
    null
  );
}

const clashMessage = (clash: FacilityBooking, resourceName: string) =>
  `${resourceName} is already booked ${clash.startDate} ${clash.startTime}–${clash.endDate} ${clash.endTime}` +
  `${clash.requestedBy ? ` by ${clash.requestedBy}` : ""} (${clash.status}: ${clash.purpose}).`;

router.post("/facility/bookings", async (req, res): Promise<void> => {
  const parsed = insertFacilityBookingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [resource] = await db
    .select()
    .from(facilityResourcesTable)
    .where(eq(facilityResourcesTable.id, parsed.data.resourceId));
  if (!resource) {
    res.status(404).json({ error: "Resource not found" });
    return;
  }
  if (!resource.active) {
    res.status(400).json({
      error: `${resource.name} is retired and cannot take new bookings.`,
    });
    return;
  }

  if (bookingBlocks(parsed.data.status)) {
    const clash = await findClash(parsed.data.resourceId, parsed.data);
    if (clash) {
      res.status(409).json({ error: clashMessage(clash, resource.name) });
      return;
    }
  }

  // Who asked and who decided both come from the session, never the body.
  const {
    requestedBy: _r,
    requestedById: _ri,
    decidedBy: _d,
    decidedById: _di,
    decidedAt: _da,
    ...data
  } = parsed.data;
  const [created] = await db
    .insert(facilityBookingsTable)
    .values({
      ...(data as any),
      requestedBy: displayName(req.user) || req.user?.email || null,
      requestedById: req.user?.id ?? null,
    })
    .returning();
  res.status(201).json(created);
});

router.patch("/facility/bookings/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(facilityBookingsTable)
    .where(eq(facilityBookingsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Booking not found" });
    return;
  }
  const parsed = insertFacilityBookingSchema.safeParse({
    ...existing,
    ...req.body,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [resource] = await db
    .select()
    .from(facilityResourcesTable)
    .where(eq(facilityResourcesTable.id, parsed.data.resourceId));
  if (!resource) {
    res.status(404).json({ error: "Resource not found" });
    return;
  }

  // Only re-checked when the booking still holds the resource: moving one to
  // Cancelled must always be possible, whatever else is in the slot.
  if (bookingBlocks(parsed.data.status)) {
    const clash = await findClash(parsed.data.resourceId, parsed.data, id);
    if (clash) {
      res.status(409).json({ error: clashMessage(clash, resource.name) });
      return;
    }
  }

  const {
    requestedBy: _r,
    requestedById: _ri,
    decidedBy: _d,
    decidedById: _di,
    decidedAt: _da,
    ...data
  } = parsed.data;

  // A decision is stamped by whoever made it, at the moment they made it —
  // and cleared if the booking goes back to Pending, so the stamp never
  // outlives the decision it recorded.
  const decided =
    parsed.data.status !== existing.status &&
    ["Approved", "Rejected"].includes(parsed.data.status)
      ? {
          decidedBy: displayName(req.user) || req.user?.email || null,
          decidedById: req.user?.id ?? null,
          decidedAt: new Date(),
        }
      : parsed.data.status === "Pending"
        ? { decidedBy: null, decidedById: null, decidedAt: null }
        : {
            decidedBy: existing.decidedBy,
            decidedById: existing.decidedById,
            decidedAt: existing.decidedAt,
          };

  const [updated] = await db
    .update(facilityBookingsTable)
    .set({ ...(data as any), ...decided })
    .where(eq(facilityBookingsTable.id, id))
    .returning();
  res.json(updated);
});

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
