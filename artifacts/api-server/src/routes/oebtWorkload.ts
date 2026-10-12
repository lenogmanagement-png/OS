import { Router, type IRouter, type Request } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  db,
  oebtWorkloadStaffTable as staff,
  oebtWorkloadActivitiesTable as activities,
  oebtWorkloadEntriesTable as entries,
  oebtWorkloadCalendarTable as calendar,
} from "@workspace/db";
import { requireModule } from "../middlewares/auth";
import { WORKLOAD_BASELINE } from "../lib/workload-baseline";

const router: IRouter = Router();
router.use("/oebt/workload", requireModule("oebt"));

const workDate = z.iso.date();
const hours = z.number().finite().min(0).max(24);
const capacity = z.number().finite().gt(0).max(24);
const frequency = z.enum(["Daily", "Weekly", "Monthly", "Ad hoc"]);
const staffInput = z.object({
  employee: z.string().trim().min(1).max(150),
  position: z.string().trim().min(1).max(150),
  department: z.string().trim().min(1).max(150),
  dailyCapacity: capacity.default(8),
});

// Install reference assignments once per process, idempotently in the DB.
// Existing capacity settings and added activities are never overwritten;
// the workbook contains no dates or actuals, so no daily entries are created.
let referenceReady: Promise<void> | undefined;
async function ensureReference(): Promise<void> {
  referenceReady ??= db
    .transaction(async (tx) => {
      for (const person of WORKLOAD_BASELINE) {
        await tx
          .insert(staff)
          .values({
            sourceKey: person.sourceKey,
            employee: person.employee,
            position: person.position,
            department: person.department,
            dailyCapacity: person.dailyCapacity,
          })
          .onConflictDoNothing({ target: staff.sourceKey });
        const [saved] = await tx
          .select()
          .from(staff)
          .where(eq(staff.sourceKey, person.sourceKey));
        await tx
          .insert(activities)
          .values(
            person.activities.map((activity) => ({
              ...activity,
              staffId: saved.id,
            })),
          )
          .onConflictDoNothing({ target: activities.sourceKey });
      }
    })
    .catch((err) => {
      referenceReady = undefined;
      throw err;
    });
  await referenceReady;
}

router.use("/oebt/workload", async (_req, _res, next) => {
  await ensureReference();
  next();
});

async function readDay(date: string) {
  const weekend = [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
  const [people, rows, calendarEvents] = await Promise.all([
    db.select().from(staff).orderBy(asc(staff.department), asc(staff.employee)),
    db
      .select({
        activityId: activities.id,
        staffId: activities.staffId,
        activity: activities.activity,
        frequency: activities.frequency,
        referenceHours: activities.estimatedHours,
        estimatedHours: entries.estimatedHours,
        actualHours: entries.actualHours,
        remarks: entries.remarks,
        revision: entries.revision,
        updatedAt: entries.updatedAt,
        recordedBy: entries.recordedBy,
      })
      .from(activities)
      .leftJoin(
        entries,
        and(eq(entries.activityId, activities.id), eq(entries.workDate, date)),
      )
      .where(or(isNull(activities.startDate), lte(activities.startDate, date)))
      .orderBy(asc(activities.id)),
    db
      .select()
      .from(calendar)
      .where(and(eq(calendar.workDate, date), eq(calendar.cancelled, false)))
      .orderBy(asc(calendar.id)),
  ]);
  const activeStaff = new Set([
    ...rows.map((row) => row.staffId),
    ...calendarEvents.map((event) => event.staffId),
  ]);
  return {
    date,
    staff: people.filter((person) => activeStaff.has(person.id)),
    rows: rows.map((row) => ({
      ...row,
      estimatedHours: row.estimatedHours ?? (weekend ? 0 : row.referenceHours),
    })),
    calendarEvents,
  };
}
router.get("/oebt/workload", async (req, res): Promise<void> => {
  const parsed = workDate.safeParse(req.query.date);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: "Select a valid workload date (YYYY-MM-DD)." });
    return;
  }
  res.json(await readDay(parsed.data));
});

const dateOffset = (date: string, amount: number) => {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
};
router.get("/oebt/workload/weekly", async (req, res): Promise<void> => {
  const parsed = workDate.safeParse(req.query.date);
  if (!parsed.success) {
    res.status(400).json({ error: "Select a valid week." });
    return;
  }
  const start = dateOffset(
    parsed.data,
    -((new Date(parsed.data + "T00:00:00Z").getUTCDay() + 6) % 7),
  );
  const days = await Promise.all(
    Array.from({ length: 7 }, (_, i) => readDay(dateOffset(start, i))),
  );
  // All staff appear, regardless of the calendar's employee/department filters.
  const people = await db
    .select()
    .from(staff)
    .orderBy(asc(staff.department), asc(staff.id));
  res.json({ start, end: dateOffset(start, 6), staff: people, days });
});
router.get("/oebt/workload/calendar", async (req, res): Promise<void> => {
  const parsed = z
    .object({ from: workDate, to: workDate })
    .safeParse(req.query);
  if (
    !parsed.success ||
    parsed.data.from > parsed.data.to ||
    (Date.parse(parsed.data.to) - Date.parse(parsed.data.from)) / 86400000 > 62
  ) {
    res
      .status(400)
      .json({ error: "Select a valid calendar range of up to 63 days." });
    return;
  }
  const [people, events] = await Promise.all([
    db.select().from(staff).orderBy(asc(staff.department), asc(staff.id)),
    db
      .select()
      .from(calendar)
      .where(
        and(
          gte(calendar.workDate, parsed.data.from),
          lte(calendar.workDate, parsed.data.to),
          eq(calendar.cancelled, false),
        ),
      )
      .orderBy(asc(calendar.workDate), asc(calendar.id)),
  ]);
  res.json({ staff: people, events });
});
const calendarInput = z.object({
  staffId: z.number().int().positive(),
  workDate,
  activity: z.string().trim().min(1).max(1000),
  estimatedHours: hours,
  actualHours: hours.nullable(),
  remarks: z.string().trim().max(4000).nullable(),
});
const attribution = (req: Request) => ({
  recordedBy:
    [req.user?.firstName, req.user?.lastName].filter(Boolean).join(" ") ||
    req.user!.email,
  recordedById: req.user!.id,
  updatedAt: new Date(),
});
router.post("/oebt/workload/calendar", async (req, res): Promise<void> => {
  const parsed = calendarInput.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: parsed.error.issues.map((i) => i.message).join(" ") });
    return;
  }
  const [person] = await db
    .select({ id: staff.id })
    .from(staff)
    .where(eq(staff.id, parsed.data.staffId));
  if (!person) {
    res.status(404).json({ error: "Employee not found." });
    return;
  }
  const [created] = await db
    .insert(calendar)
    .values({ ...parsed.data, ...attribution(req) })
    .returning();
  res.status(201).json(created);
});
router.patch("/oebt/workload/calendar/:id", async (req, res): Promise<void> => {
  const id = z.coerce.number().int().positive().safeParse(req.params.id);
  const parsed = calendarInput
    .extend({ revision: z.number().int().positive() })
    .safeParse(req.body);
  if (!id.success || !parsed.success) {
    res.status(400).json({
      error: "Enter a valid activity, employee, date and hours (0–24).",
    });
    return;
  }
  const { revision, ...value } = parsed.data;
  const [person] = await db
    .select({ id: staff.id })
    .from(staff)
    .where(eq(staff.id, value.staffId));
  if (!person) {
    res.status(404).json({ error: "Employee not found." });
    return;
  }
  const [updated] = await db
    .update(calendar)
    .set({ ...value, ...attribution(req), revision: revision + 1 })
    .where(
      and(
        eq(calendar.id, id.data),
        eq(calendar.revision, revision),
        eq(calendar.cancelled, false),
      ),
    )
    .returning();
  if (!updated) {
    res.status(409).json({
      error:
        "This activity changed or was removed. Reload the calendar before editing.",
    });
    return;
  }
  res.json(updated);
});
router.delete(
  "/oebt/workload/calendar/:id",
  async (req, res): Promise<void> => {
    const id = z.coerce.number().int().positive().safeParse(req.params.id);
    const parsed = z
      .object({ revision: z.number().int().positive() })
      .safeParse(req.body);
    if (!id.success || !parsed.success) {
      res.status(400).json({ error: "Select a valid calendar activity." });
      return;
    }
    const [removed] = await db
      .update(calendar)
      .set({
        cancelled: true,
        revision: parsed.data.revision + 1,
        ...attribution(req),
      })
      .where(
        and(
          eq(calendar.id, id.data),
          eq(calendar.revision, parsed.data.revision),
          eq(calendar.cancelled, false),
        ),
      )
      .returning();
    if (!removed) {
      res.status(409).json({
        error:
          "This activity changed or was removed. Reload the calendar before removing it.",
      });
      return;
    }
    res.json({ ok: true });
  },
);
const saveInput = z
  .object({
    date: workDate,
    rows: z
      .array(
        z.object({
          activityId: z.number().int().positive(),
          estimatedHours: hours,
          actualHours: hours.nullable(),
          remarks: z.string().trim().max(4000).nullable(),
          revision: z.number().int().positive().nullable(),
        }),
      )
      .min(1)
      .max(1000),
  })
  .refine(
    (value) =>
      new Set(value.rows.map((r) => r.activityId)).size === value.rows.length,
    { message: "An activity can only appear once per date." },
  );

class WorkloadConflict extends Error {}

router.put("/oebt/workload/entries", async (req, res): Promise<void> => {
  const parsed = saveInput.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: parsed.error.issues.map((i) => i.message).join(" ") });
    return;
  }
  const { date, rows } = parsed.data;
  const ids = rows.map((r) => r.activityId);
  const assignments = await db
    .select({ id: activities.id })
    .from(activities)
    .where(
      and(
        inArray(activities.id, ids),
        or(isNull(activities.startDate), lte(activities.startDate, date)),
      ),
    );
  if (assignments.length !== ids.length) {
    res.status(400).json({
      error: "One or more activities no longer exist. Reload the workload.",
    });
    return;
  }
  try {
    await db.transaction(async (tx) => {
      // Serialize saves for this day, including first inserts, so two users
      // cannot silently overwrite one another between checking and saving.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"oebt-workload:" + date}))`,
      );
      const previous = await tx
        .select()
        .from(entries)
        .where(
          and(eq(entries.workDate, date), inArray(entries.activityId, ids)),
        );
      const versions = new Map(previous.map((r) => [r.activityId, r.revision]));
      if (
        rows.some((r) => (versions.get(r.activityId) ?? null) !== r.revision)
      ) {
        throw new WorkloadConflict(
          "Another user updated this workload. Reload the latest entries before saving.",
        );
      }
      const recordedBy =
        [req.user?.firstName, req.user?.lastName].filter(Boolean).join(" ") ||
        req.user!.email;
      for (const row of rows) {
        const { revision: _revision, ...data } = row;
        const values = {
          ...data,
          workDate: date,
          recordedBy,
          recordedById: req.user!.id,
          updatedAt: new Date(),
        };
        await tx
          .insert(entries)
          .values(values)
          .onConflictDoUpdate({
            target: [entries.workDate, entries.activityId],
            set: { ...values, revision: sql`${entries.revision} + 1` },
          });
      }
    });
  } catch (err) {
    if (err instanceof WorkloadConflict) {
      res.status(409).json({ error: err.message });
      return;
    }
    throw err;
  }
  res.json({ ok: true, saved: rows.length });
});

router.patch("/oebt/workload/staff/:id", async (req, res): Promise<void> => {
  const id = z.coerce.number().int().positive().safeParse(req.params.id);
  const parsed = z.object({ dailyCapacity: capacity }).safeParse(req.body);
  if (!id.success || !parsed.success) {
    res.status(400).json({
      error: "Daily capacity must be greater than 0 and at most 24 hours.",
    });
    return;
  }
  const [updated] = await db
    .update(staff)
    .set(parsed.data)
    .where(eq(staff.id, id.data))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "Employee not found." });
    return;
  }
  res.json(updated);
});

const activityInput = z
  .object({
    staffId: z.number().int().positive().optional(),
    newStaff: staffInput.optional(),
    activity: z.string().trim().min(1).max(1000),
    frequency,
    estimatedHours: hours,
    startDate: workDate,
  })
  .refine((v) => Boolean(v.staffId) !== Boolean(v.newStaff), {
    message: "Select an employee or enter a new employee.",
  });

router.post("/oebt/workload/activities", async (req, res): Promise<void> => {
  const parsed = activityInput.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: parsed.error.issues.map((i) => i.message).join(" ") });
    return;
  }
  const value = parsed.data;
  if (value.staffId) {
    const [person] = await db
      .select()
      .from(staff)
      .where(eq(staff.id, value.staffId));
    if (!person) {
      res.status(404).json({ error: "Employee not found." });
      return;
    }
  }
  const created = await db.transaction(async (tx) => {
    let staffId = value.staffId;
    if (value.newStaff) {
      const [person] = await tx
        .insert(staff)
        .values({ ...value.newStaff, sourceKey: randomUUID() })
        .returning();
      staffId = person.id;
    }
    const [activity] = await tx
      .insert(activities)
      .values({
        sourceKey: randomUUID(),
        staffId: staffId!,
        activity: value.activity,
        frequency: value.frequency,
        estimatedHours: value.estimatedHours,
        startDate: value.startDate,
      })
      .returning();
    return activity;
  });
  res.status(201).json(created);
});

export default router;
