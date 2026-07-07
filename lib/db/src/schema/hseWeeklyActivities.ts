import { pgTable, serial, text, date, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Company wide, free text, no recurrence — every entry is typed in
// individually by the user for a specific date. No relationship to
// Inspection Schedule, that is a separate module by design.
export const hseWeeklyActivitiesTable = pgTable("hse_weekly_activities", {
  id: serial("id").primaryKey(),
  activityDate: date("activity_date").notNull(),
  activity: text("activity").notNull(),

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
