import { Router, type IRouter } from "express";
import { eq, desc, asc, inArray, and, isNull } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  hseMeetingsTable,
  hseMeetingAttendanceTable,
  hseParkingLotItemsTable,
  openActionItemsTable,
  usersTable,
  ATTENDANCE_STATUSES,
  ACTION_PRIORITIES,
} from "@workspace/db";
import { requireOperationOrSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hse/meetings", requireOperationOrSuperAdmin);

/**
 * The people who can be picked as an attendee or an assignee: every approved
 * account. Deliberately not narrowed to HSE module holders — people from
 * other departments attend HSE meetings and get actions out of them.
 *
 * Only the fields the pickers need. Position comes along so selecting a name
 * fills the position beside it without a second lookup.
 */
router.get("/hse/meetings/people", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: usersTable.id,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      position: usersTable.position,
      department: usersTable.department,
    })
    .from(usersTable)
    .where(eq(usersTable.status, "approved"))
    .orderBy(asc(usersTable.firstName));
  res.json(
    rows.map((u) => ({
      id: u.id,
      name: `${u.firstName} ${u.lastName}`.trim(),
      position: u.position,
      department: u.department,
    })),
  );
});

/** Meetings with their attendance and parking lot, newest first. */
async function withDetails(meetings: (typeof hseMeetingsTable.$inferSelect)[]) {
  if (meetings.length === 0) return [];
  const ids = meetings.map((m) => m.id);
  const [attendance, items] = await Promise.all([
    db
      .select()
      .from(hseMeetingAttendanceTable)
      .where(inArray(hseMeetingAttendanceTable.meetingId, ids))
      .orderBy(asc(hseMeetingAttendanceTable.id)),
    db
      .select()
      .from(hseParkingLotItemsTable)
      .where(inArray(hseParkingLotItemsTable.meetingId, ids))
      .orderBy(asc(hseParkingLotItemsTable.id)),
  ]);
  return meetings.map((m) => ({
    ...m,
    attendance: attendance.filter((a) => a.meetingId === m.id),
    items: items.filter((i) => i.meetingId === m.id),
  }));
}

router.get("/hse/meetings", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(hseMeetingsTable)
    .orderBy(desc(hseMeetingsTable.meetingDate), desc(hseMeetingsTable.id));
  res.json(await withDetails(rows));
});

const meetingSchema = z.object({
  meetingDate: z.string().min(1),
  meetingTime: z.string().optional().nullable(),
  title: z.string().optional().nullable(),
});

router.post("/hse/meetings", async (req, res): Promise<void> => {
  const parsed = meetingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db
    .insert(hseMeetingsTable)
    .values(parsed.data)
    .returning();
  res.status(201).json({ ...created, attendance: [], items: [] });
});

/**
 * Replaces the whole attendance list for a meeting. The list is edited as a
 * table — rows added, changed and removed together — so sending it whole is
 * both simpler and free of the ordering problems a per-row diff would have.
 */
const attendanceSchema = z.object({
  attendance: z.array(
    z.object({
      userId: z.number().int().nullable().optional(),
      name: z.string().min(1, "Each attendee needs a name"),
      position: z.string().optional().nullable(),
      attendanceStatus: z.enum(ATTENDANCE_STATUSES),
    }),
  ),
});

router.put("/hse/meetings/:id/attendance", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const parsed = attendanceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors.map((e) => e.message).join("; ") });
    return;
  }
  await db
    .delete(hseMeetingAttendanceTable)
    .where(eq(hseMeetingAttendanceTable.meetingId, id));
  const rows = parsed.data.attendance.length
    ? await db
        .insert(hseMeetingAttendanceTable)
        .values(
          parsed.data.attendance.map((a) => ({
            meetingId: id,
            userId: a.userId ?? null,
            name: a.name,
            position: a.position ?? null,
            attendanceStatus: a.attendanceStatus,
          })),
        )
        .returning()
    : [];
  res.json(rows);
});

const parkingLotSchema = z.object({
  description: z.string().min(1, "Description is required"),
  assigneeUserId: z.number().int().nullable().optional(),
  assignedBy: z.string().optional().nullable(),
  priority: z.enum(ACTION_PRIORITIES),
  dueDate: z.string().optional().nullable(),
  discussed: z.boolean().optional(),
});

router.post("/hse/meetings/:id/items", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const parsed = parkingLotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors.map((e) => e.message).join("; ") });
    return;
  }
  const [created] = await db
    .insert(hseParkingLotItemsTable)
    .values({
      meetingId: id,
      description: parsed.data.description,
      assigneeUserId: parsed.data.assigneeUserId ?? null,
      assignedBy: parsed.data.assignedBy?.trim() || null,
      priority: parsed.data.priority,
      dueDate: parsed.data.dueDate || null,
      discussed: parsed.data.discussed ?? false,
    })
    .returning();
  res.status(201).json(created);
});

router.patch("/hse/meetings/items/:itemId", async (req, res): Promise<void> => {
  const itemId = Number(req.params.itemId);
  if (!Number.isInteger(itemId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(hseParkingLotItemsTable)
    .where(eq(hseParkingLotItemsTable.id, itemId));
  if (!existing) {
    res.status(404).json({ error: "Item not found" });
    return;
  }
  const parsed = parkingLotSchema.safeParse({ ...existing, ...req.body });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.errors.map((e) => e.message).join("; ") });
    return;
  }
  const [updated] = await db
    .update(hseParkingLotItemsTable)
    .set({
      description: parsed.data.description,
      assigneeUserId: parsed.data.assigneeUserId ?? null,
      assignedBy: parsed.data.assignedBy?.trim() || null,
      priority: parsed.data.priority,
      dueDate: parsed.data.dueDate || null,
      discussed: parsed.data.discussed ?? false,
    })
    .where(eq(hseParkingLotItemsTable.id, itemId))
    .returning();
  res.json(updated);
});

router.delete("/hse/meetings/items/:itemId", async (req, res): Promise<void> => {
  const itemId = Number(req.params.itemId);
  if (!Number.isInteger(itemId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  await db
    .delete(hseParkingLotItemsTable)
    .where(eq(hseParkingLotItemsTable.id, itemId));
  res.status(204).end();
});

/**
 * Meeting closure: every discussed parking lot item becomes an entry in the
 * master Open Action Item list.
 *
 * Only items marked discussed are promoted — the rest stay in the parking lot
 * as a record of what was raised but not reached. Promotion is guarded by
 * `promotedActionItemId`, so closing an already-closed meeting is a no-op
 * rather than a way to duplicate every item.
 */
router.post("/hse/meetings/:id/close", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [meeting] = await db
    .select()
    .from(hseMeetingsTable)
    .where(eq(hseMeetingsTable.id, id));
  if (!meeting) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }

  const toPromote = await db
    .select()
    .from(hseParkingLotItemsTable)
    .where(
      and(
        eq(hseParkingLotItemsTable.meetingId, id),
        eq(hseParkingLotItemsTable.discussed, true),
        isNull(hseParkingLotItemsTable.promotedActionItemId),
      ),
    );

  for (const item of toPromote) {
    const [created] = await db
      .insert(openActionItemsTable)
      .values({
        sourceType: "parking_lot",
        sourceMeetingId: meeting.id,
        sourceParkingLotItemId: item.id,
        // The list shows Description; title is kept non-null for the records
        // that still read it, so it mirrors the description.
        title: item.description.slice(0, 200),
        description: item.description,
        itemAction: item.description,
        assigneeUserId: item.assigneeUserId,
        priority: item.priority,
        currentStatus: "yet_to_start",
        dueDate: item.dueDate,
        remark: item.assignedBy ? `Assigned by ${item.assignedBy}` : null,
      })
      .returning();
    await db
      .update(hseParkingLotItemsTable)
      .set({ promotedActionItemId: created.id })
      .where(eq(hseParkingLotItemsTable.id, item.id));
  }

  const [closed] = await db
    .update(hseMeetingsTable)
    .set({ status: "closed", closedAt: new Date() })
    .where(eq(hseMeetingsTable.id, id))
    .returning();

  res.json({ ...closed, promoted: toPromote.length });
});

export default router;
