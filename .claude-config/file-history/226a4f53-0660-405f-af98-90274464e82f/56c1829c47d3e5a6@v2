import { pgTable, serial, text, date, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Company wide, free text, no recurrence — every entry is typed in
// individually by the user for a specific date. No relationship to
// Inspection Schedule, that is a separate module by design.
/** The modules a weekly activity can be planned against. */
export const WEEKLY_ACTIVITY_TYPES = ["toolbox", "inspection", "awareness", "other"] as const;
export type WeeklyActivityType = (typeof WEEKLY_ACTIVITY_TYPES)[number];

export const hseWeeklyActivitiesTable = pgTable("hse_weekly_activities", {
  id: serial("id").primaryKey(),
  activityDate: date("activity_date").notNull(),
  /**
   * Which module this planned activity belongs to, so a scheduled entry can
   * point at the record it is meant to produce. "other" keeps the original
   * behaviour — a free-text line with no module behind it — and is the
   * default so every existing row stays valid.
   */
  activityType: text("activity_type").notNull().default("other"),
  activity: text("activity").notNull(),

  /**
   * Detail shown on the calendar entry itself. All nullable and additive —
   * entries made before these existed keep working, they simply show the
   * activity name alone.
   *
   * activityTime is text rather than a `time` column: it is planning shorthand
   * as typed ("0800", "8am", "after lunch"), the same choice the toolbox
   * meeting record makes, and nothing computes with it.
   */
  activityTime: text("activity_time"),
  personInCharge: text("person_in_charge"),
  location: text("location"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertHseWeeklyActivitySchema = createInsertSchema(hseWeeklyActivitiesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertHseWeeklyActivity = z.infer<typeof insertHseWeeklyActivitySchema>;
export type HseWeeklyActivity = typeof hseWeeklyActivitiesTable.$inferSelect;
