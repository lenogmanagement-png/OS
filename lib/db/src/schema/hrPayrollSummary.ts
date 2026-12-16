import {
  pgTable,
  serial,
  integer,
  text,
  numeric,
  jsonb,
  timestamp,
  unique,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { manpowerTable } from "./manpower";

/** A free-text addition or deduction the payroll clerk adds by hand. */
export type HrPayrollAdjustment = { label: string; amount: number };

/**
 * HR Contract Administration → Payroll Summary: one row per worker per month.
 *
 * Deliberately NOT the same thing as `support_services_payroll_lines`. That
 * table summarises one SRF's Stage 4 claim and reads salary and OT back from
 * the claim on every render, so the report can never drift from the money the
 * client is billed. This one is the HR ledger: it covers every worker on
 * every contract, it is keyed by calendar month rather than by SRF, and every
 * figure in it is typed by HR or read off an uploaded payslip PDF. Nothing
 * here is pulled from a contract, a quotation or a claim — that independence
 * is the point, so keying in a backlogged month cannot be blocked by, or
 * silently changed by, the contract side.
 *
 * The roster itself is not stored: the month's worker list is the live
 * `manpower` roster, joined on every read. A row appears here only once HR
 * has actually entered something for that worker in that month, which is what
 * lets a month be partly filled and what keeps a worker's history intact when
 * they later go Inactive.
 *
 * Nett Wages and Total Cost are derived on read, never stored — same rule
 * `pimsValidity` and open-action-item `overdue` follow:
 *   gross = basicSalary + otNormal + otSunPh + additions − deductions
 *   nett  = gross − empEpf − empSocso − empEis − pcb
 *           − otherDeduction − skbbk − zakat − cp38
 *   total = gross + emplyrEpf + emplyrSocso + emplyrEis + hrdf
 */
export const hrPayrollSummaryLinesTable = pgTable(
  "hr_payroll_summary_lines",
  {
    id: serial("id").primaryKey(),

    /** Calendar month this row covers. 1-12; no period-crossing here. */
    periodYear: integer("period_year").notNull(),
    periodMonth: integer("period_month").notNull(),

    /**
     * The worker. An id rather than a name — unlike the Support Services
     * claim, whose lines are rebuilt whenever the quotation changes, the
     * manpower roster is stable and its ids survive a discard/restore. Cascade
     * on delete because a payroll row for a worker who no longer exists is
     * not something anyone can act on; a *discarded* worker is a soft hide and
     * keeps their rows.
     */
    manpowerId: integer("manpower_id")
      .notNull()
      .references(() => manpowerTable.id, { onDelete: "cascade" }),

    /** Payroll's own employee code — not something the contract knows. */
    empCode: text("emp_code"),

    // ── Earnings ──
    basicSalary: numeric("basic_salary", { precision: 18, scale: 2 }).notNull().default("0"),
    otNormal: numeric("ot_normal", { precision: 18, scale: 2 }).notNull().default("0"),
    otSunPh: numeric("ot_sun_ph", { precision: 18, scale: 2 }).notNull().default("0"),

    // ── Employee-side statutory ──
    empEpf: numeric("emp_epf", { precision: 18, scale: 2 }).notNull().default("0"),
    empSocso: numeric("emp_socso", { precision: 18, scale: 2 }).notNull().default("0"),
    empEis: numeric("emp_eis", { precision: 18, scale: 2 }).notNull().default("0"),
    pcb: numeric("pcb", { precision: 18, scale: 2 }).notNull().default("0"),

    // ── Employer-side statutory ──
    emplyrEpf: numeric("emplyr_epf", { precision: 18, scale: 2 }).notNull().default("0"),
    emplyrSocso: numeric("emplyr_socso", { precision: 18, scale: 2 }).notNull().default("0"),
    emplyrEis: numeric("emplyr_eis", { precision: 18, scale: 2 }).notNull().default("0"),
    hrdf: numeric("hrdf", { precision: 18, scale: 2 }).notNull().default("0"),

    /**
     * Anything that isn't one of the fixed columns above. JSON because the
     * count varies per worker per month and nothing queries into them — the
     * same call `support_services_payroll_lines` made.
     */
    additions: jsonb("additions").$type<HrPayrollAdjustment[] | null>(),
    deductions: jsonb("deductions").$type<HrPayrollAdjustment[] | null>(),

    remark: text("remark"),

    // ── From HRMS ECS payroll (Dec 2026). Additive, defaulted. ──
    /**
     * Employee deductions Infotech prints that the columns above have no home
     * for: "Ded" (other deductions), SKBBK, Zakat and CP38. They come off
     * Nett Wages only; the company's Total Cost is unchanged.
     */
    otherDeduction: numeric("other_deduction", { precision: 18, scale: 2 }).notNull().default("0"),
    skbbk: numeric("skbbk", { precision: 18, scale: 2 }).notNull().default("0"),
    zakat: numeric("zakat", { precision: 18, scale: 2 }).notNull().default("0"),
    cp38: numeric("cp38", { precision: 18, scale: 2 }).notNull().default("0"),
    /**
     * Set when the row came from HRMS's ECS payroll approval: the HRMS worker
     * month it mirrors and that month's tag (reviewed, approved, rejected).
     * Such a row is HRMS's and is locked here: no edit, clear or import.
     */
    ecsWorkerMonthId: integer("ecs_worker_month_id"),
    ecsStatus: text("ecs_status"),
    /** Everything HRMS sent for it, including the full Infotech row. */
    ecsSource: jsonb("ecs_source").$type<Record<string, unknown> | null>(),

    /**
     * Set when the row's figures came from a PDF import rather than being
     * typed, so the table can mark them and a reviewer knows which numbers
     * have not yet been read by a human.
     */
    importedAt: timestamp("imported_at", { withTimezone: true }),
    importedFrom: text("imported_from"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => ({
    periodWorker: unique("hr_payroll_period_worker").on(
      t.periodYear,
      t.periodMonth,
      t.manpowerId,
    ),
    period: index("hr_payroll_period_idx").on(t.periodYear, t.periodMonth),
  }),
);

export const insertHrPayrollSummaryLineSchema = createInsertSchema(
  hrPayrollSummaryLinesTable,
).omit({ id: true, createdAt: true, updatedAt: true });

export type HrPayrollSummaryLine = typeof hrPayrollSummaryLinesTable.$inferSelect;
export type InsertHrPayrollSummaryLine = z.infer<
  typeof insertHrPayrollSummaryLineSchema
>;
