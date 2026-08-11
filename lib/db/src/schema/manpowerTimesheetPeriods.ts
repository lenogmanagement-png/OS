import {
  pgTable,
  serial,
  integer,
  text,
  date,
  timestamp,
  boolean,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// A "period" is one printed timesheet sheet — matches the template's
// header block: Name and Position come from the Manpower account itself
// (not duplicated here), Location, SRF Ref, and the date range are set
// per period since they can genuinely change sheet to sheet (a worker
// might move plants, or the SRF they're billing against changes).
//
// Entries (see manpowerTimesheetEntries) are saved incrementally against
// an open period — "fill in everyday also can, one go also can" per
// spec — there's no submit/lock step for a registered Manpower user's
// own timesheet, only the separate freelance flow requires a hard
// complete-then-submit.
export const manpowerTimesheetPeriodsTable = pgTable(
  "manpower_timesheet_periods",
  {
    id: serial("id").primaryKey(),
    manpowerUserId: integer("manpower_user_id").notNull(),

    dateStart: date("date_start").notNull(),
    dateEnd: date("date_end").notNull(),
    srfRef: text("srf_ref"),
    location: text("location"), // e.g. "Plant 1", "Plant 1 / Plant 2"
    client: text("client"), // no structured client field exists on contracts, so this is manual, same as location/srfRef

    // Set only by a super admin from the record review screen — never by
    // the Manpower user themselves, and never at creation. Marks that HR
    // has actually looked at this timesheet and signed off on it.
    verified: boolean("verified").notNull().default(false),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
);

export const insertManpowerTimesheetPeriodSchema = createInsertSchema(
  manpowerTimesheetPeriodsTable,
).omit({
  id: true,
  manpowerUserId: true,
  verified: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertManpowerTimesheetPeriod = z.infer<
  typeof insertManpowerTimesheetPeriodSchema
>;
export type ManpowerTimesheetPeriod =
  typeof manpowerTimesheetPeriodsTable.$inferSelect;
