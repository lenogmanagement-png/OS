import {
  pgTable,
  serial,
  integer,
  boolean,
  text,
  date,
  doublePrecision,
  timestamp,
  unique,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// Staff here are workload subjects from the spreadsheet, not login accounts.
export const oebtWorkloadStaffTable = pgTable(
  "oebt_workload_staff",
  {
    id: serial("id").primaryKey(),
    sourceKey: text("source_key").notNull().unique(),
    employee: text("employee").notNull(),
    position: text("position").notNull(),
    department: text("department").notNull(),
    dailyCapacity: doublePrecision("daily_capacity").notNull().default(8),
  },
  (t) => [
    check(
      "oebt_workload_capacity_range",
      sql`${t.dailyCapacity} > 0 AND ${t.dailyCapacity} <= 24`,
    ),
  ],
);

export const oebtWorkloadActivitiesTable = pgTable(
  "oebt_workload_activities",
  {
    id: serial("id").primaryKey(),
    sourceKey: text("source_key").notNull().unique(),
    staffId: integer("staff_id")
      .notNull()
      .references(() => oebtWorkloadStaffTable.id),
    activity: text("activity").notNull(),
    frequency: text("frequency").notNull(),
    estimatedHours: doublePrecision("estimated_hours").notNull(),
    // Spreadsheet assignments are undated. New assignments start on the
    // selected day so adding one cannot change an earlier day's workload.
    startDate: date("start_date"),
  },
  (t) => [
    check(
      "oebt_workload_estimate_range",
      sql`${t.estimatedHours} >= 0 AND ${t.estimatedHours} <= 24`,
    ),
  ],
);

// One dated entry per assignment. Blank actual hours remain NULL; zero means
// explicitly recorded no time. Estimates are snapshots, so editing a day's
// plan cannot change another date or the spreadsheet's reference assignment.
export const oebtWorkloadEntriesTable = pgTable(
  "oebt_workload_entries",
  {
    id: serial("id").primaryKey(),
    activityId: integer("activity_id")
      .notNull()
      .references(() => oebtWorkloadActivitiesTable.id),
    workDate: date("work_date").notNull(),
    estimatedHours: doublePrecision("estimated_hours").notNull(),
    actualHours: doublePrecision("actual_hours"),
    remarks: text("remarks"),
    revision: integer("revision").notNull().default(1),
    recordedBy: text("recorded_by").notNull(),
    recordedById: integer("recorded_by_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique("oebt_workload_entry_date_activity").on(t.workDate, t.activityId),
    check(
      "oebt_workload_entry_estimate_range",
      sql`${t.estimatedHours} >= 0 AND ${t.estimatedHours} <= 24`,
    ),
    check(
      "oebt_workload_actual_range",
      sql`${t.actualHours} IS NULL OR (${t.actualHours} >= 0 AND ${t.actualHours} <= 24)`,
    ),
  ],
);

// Dated additional work is independent of recurring spreadsheet assignments.
// Removed activities are retained for audit but excluded from workload totals.
export const oebtWorkloadCalendarTable = pgTable(
  "oebt_workload_calendar",
  {
    id: serial("id").primaryKey(),
    staffId: integer("staff_id")
      .notNull()
      .references(() => oebtWorkloadStaffTable.id),
    workDate: date("work_date").notNull(),
    activity: text("activity").notNull(),
    estimatedHours: doublePrecision("estimated_hours").notNull(),
    actualHours: doublePrecision("actual_hours"),
    remarks: text("remarks"),
    cancelled: boolean("cancelled").notNull().default(false),
    revision: integer("revision").notNull().default(1),
    recordedBy: text("recorded_by").notNull(),
    recordedById: integer("recorded_by_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    check(
      "oebt_workload_calendar_estimate_range",
      sql`${t.estimatedHours} >= 0 AND ${t.estimatedHours} <= 24`,
    ),
    check(
      "oebt_workload_calendar_actual_range",
      sql`${t.actualHours} IS NULL OR (${t.actualHours} >= 0 AND ${t.actualHours} <= 24)`,
    ),
  ],
);
