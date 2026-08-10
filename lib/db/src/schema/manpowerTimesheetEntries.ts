import {
  pgTable,
  serial,
  integer,
  date,
  text,
  numeric,
  boolean,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// One row per calendar date within a period, matching every column of
// the printed template: Time In, Time Out, Normal Hours, Normal OT
// Hours, Sun/PH OT Hours, Work Description, and the end user's Sign &
// Remark field (a free-text field on the template, not an actual
// signature image — filled in by whoever is confirming the hours, not
// captured as a real e-signature here).
export const manpowerTimesheetEntriesTable = pgTable(
  "manpower_timesheet_entries",
  {
    id: serial("id").primaryKey(),
    periodId: integer("period_id").notNull(),
    date: date("date").notNull(),

    timeIn: text("time_in"), // "HH:MM", free text to match how the template is filled by hand
    timeOut: text("time_out"),
    isPublicHoliday: boolean("is_public_holiday").notNull().default(false), // Sunday is detected automatically from the date; PH has no calendar to check, so this is a manual flag
    normalHours: numeric("normal_hours", { precision: 5, scale: 2 }),
    normalOtHours: numeric("normal_ot_hours", { precision: 5, scale: 2 }),
    sunPhOtHours: numeric("sun_ph_ot_hours", { precision: 5, scale: 2 }),
    workDescription: text("work_description"),
    endUserSignRemark: text("end_user_sign_remark"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    oneEntryPerPeriodDate: unique().on(table.periodId, table.date),
  }),
);

export const insertManpowerTimesheetEntrySchema = createInsertSchema(
  manpowerTimesheetEntriesTable,
).omit({ id: true, createdAt: true, updatedAt: true });

export type InsertManpowerTimesheetEntry = z.infer<
  typeof insertManpowerTimesheetEntrySchema
>;
export type ManpowerTimesheetEntry =
  typeof manpowerTimesheetEntriesTable.$inferSelect;
