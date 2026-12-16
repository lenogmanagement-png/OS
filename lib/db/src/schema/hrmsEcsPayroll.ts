import { pgTable, integer, bigint, jsonb, text, timestamp } from "drizzle-orm/pg-core";

/**
 * One ECS worker's payroll month as HRMS last sent it (event
 * "ecs_payroll_month.upserted", routes/hrmsSync.ts; lib/ecsPayroll.ts).
 *
 * HRMS sends a worker's month once both their Basic Salary and OT payroll
 * have passed the Reviewer in HRMS's ECS Payroll Review & Approval, with the
 * two added together and the tag Reviewed, Approved or Rejected. Kept here
 * whole, so a record that could not be placed yet (its contract is not in
 * ODOS) is retried on every pull rather than lost.
 *
 * `manpowerId` is the placement the month was written onto in
 * `hr_payroll_summary_lines`; null with `problem` set while it can't be.
 */
export const hrmsEcsPayrollMonthsTable = pgTable("hrms_ecs_payroll_months", {
  workerMonthId: integer("worker_month_id").primaryKey(),
  seq: bigint("seq", { mode: "number" }).notNull(),
  record: jsonb("record").$type<Record<string, unknown>>().notNull(),
  manpowerId: integer("manpower_id"),
  periodYear: integer("period_year"),
  periodMonth: integer("period_month"),
  problem: text("problem"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export type HrmsEcsPayrollMonth = typeof hrmsEcsPayrollMonthsTable.$inferSelect;
