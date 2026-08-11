import {
  pgTable,
  serial,
  integer,
  date,
  text,
  numeric,
  timestamp,
  boolean,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Matches the Employee Leave Application Form template field-for-field.
// Name, I/C No., and Position come from the Manpower account itself, not
// duplicated here.
//
// Real balance tracking: entitlements live on manpowerUsersTable (set by
// HR at account creation). Applying leave deducts from the computed
// balance immediately (see /manpower/leave-balance). Cancelling is a
// two-step flow — the Manpower user requests cancellation (status flips
// to "cancellation_requested"), and only a super admin approving it
// actually deletes the row, which is what restores the balance, since
// balance is always derived from remaining rows, never a separately
// stored counter.
//
// annualLeaveBalance / compassionateLeaveBalance /
// maternityPaternityLeaveBalance are a SNAPSHOT of the balance
// immediately after this application was submitted, computed
// server-side at creation time — not manually typed, and not
// recalculated later even if other applications change the real current
// balance afterward. They exist purely so a printed copy of this form
// shows what the balance was at the time, matching the template.
export const manpowerLeaveApplicationsTable = pgTable(
  "manpower_leave_applications",
  {
    id: serial("id").primaryKey(),
    manpowerUserId: integer("manpower_user_id").notNull(),

    leaveType: text("leave_type").notNull(), // "Annual" | "Compassionate" | "Maternity/Paternity" | "Unpaid"
    dateFrom: date("date_from").notNull(),
    dateTo: date("date_to").notNull(),
    totalDays: numeric("total_days", { precision: 5, scale: 1 }).notNull(),
    remark: text("remark"),

    status: text("status").notNull().default("active"), // "active" | "cancellation_requested"
    cancellationRemark: text("cancellation_remark"), // why the Manpower user is asking to cancel — separate from remark above, which was the reason for the original leave

    // Set only by a super admin from the record review screen — marks
    // that HR has actually looked at and signed off on this application.
    // Independent of status: a cancellation-pending application can
    // still be verified (or not) on its own timeline.
    verified: boolean("verified").notNull().default(false),

    annualLeaveBalance: numeric("annual_leave_balance", {
      precision: 5,
      scale: 1,
    }),
    compassionateLeaveBalance: numeric("compassionate_leave_balance", {
      precision: 5,
      scale: 1,
    }),
    maternityPaternityLeaveBalance: numeric(
      "maternity_paternity_leave_balance",
      { precision: 5, scale: 1 },
    ),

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

export const LEAVE_TYPES = [
  "Annual",
  "Compassionate",
  "Maternity/Paternity",
  "Unpaid",
] as const;

export const LEAVE_APPLICATION_STATUSES = [
  "active",
  "cancellation_requested",
] as const;

// Server computes leaveType, the three balance snapshots, status, and
// dateApplied — none of those come from the client.
export const insertManpowerLeaveApplicationSchema = createInsertSchema(
  manpowerLeaveApplicationsTable,
)
  .omit({
    id: true,
    manpowerUserId: true,
    status: true,
    verified: true,
    annualLeaveBalance: true,
    compassionateLeaveBalance: true,
    maternityPaternityLeaveBalance: true,
    dateApplied: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({ leaveType: z.enum(LEAVE_TYPES) });

export type InsertManpowerLeaveApplication = z.infer<
  typeof insertManpowerLeaveApplicationSchema
>;
export type ManpowerLeaveApplication =
  typeof manpowerLeaveApplicationsTable.$inferSelect;
