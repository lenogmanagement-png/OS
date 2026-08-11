import {
  pgTable,
  serial,
  integer,
  date,
  text,
  timestamp,
  boolean,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Matches the client's "Application for Overtime Work" form field-for-
// field. Name comes from the Manpower account itself, not duplicated
// here. Unlike leave, there's no balance/entitlement to track — this is
// just a logged request, approved by a superior with a real wet-ink
// signature (the template explicitly says scanned signatures aren't
// accepted), so there's no upload step in this workflow either.
//
// Same status/cancellation shape as leave applications, for consistency:
// "active" until the Manpower user asks to cancel, "cancellation_requested"
// until a super admin approves (deletes the row) or rejects (back to
// "active").
export const manpowerOvertimeRequestsTable = pgTable(
  "manpower_overtime_requests",
  {
    id: serial("id").primaryKey(),
    manpowerUserId: integer("manpower_user_id").notNull(),

    companyName: text("company_name"), // the client company the OT is for — no clean structured field to derive this from, same reasoning as Client on the timesheet period
    dateOt: date("date_ot").notNull(),
    timeFrom: text("time_from").notNull(), // "HH:MM"
    timeTo: text("time_to").notNull(),
    purpose: text("purpose").notNull(),

    status: text("status").notNull().default("active"), // "active" | "cancellation_requested"
    cancellationRemark: text("cancellation_remark"),

    // Set only by a super admin from the record review screen.
    verified: boolean("verified").notNull().default(false),

    dateApplied: date("date_applied").notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
);

export const insertManpowerOvertimeRequestSchema = createInsertSchema(
  manpowerOvertimeRequestsTable,
).omit({
  id: true,
  manpowerUserId: true,
  status: true,
  verified: true,
  cancellationRemark: true,
  dateApplied: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertManpowerOvertimeRequest = z.infer<
  typeof insertManpowerOvertimeRequestSchema
>;
export type ManpowerOvertimeRequest =
  typeof manpowerOvertimeRequestsTable.$inferSelect;
