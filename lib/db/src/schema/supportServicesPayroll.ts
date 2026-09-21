import {
  pgTable,
  serial,
  integer,
  text,
  numeric,
  jsonb,
  boolean,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/** A free-text addition or deduction the payroll clerk adds by hand. */
export type PayrollAdjustment = { label: string; amount: number };

/**
 * Payroll Summary Report rows, one per worker on a Support Services SRF.
 *
 * The report is generated from the Stage 4 claim
 * (`support_services_claim_lines`), so everything the claim already knows is
 * NOT stored here — employee name, total salary and the two OT amounts are
 * read from the claim on every render, the same rule `pimsValidity` and
 * open-action-item `overdue` follow. Storing them would let the report drift
 * from the claim it is supposed to summarise.
 *
 * What IS stored is only what payroll knows and the claim cannot: the
 * employee code, the statutory contributions on both sides, and any manual
 * additions or deductions.
 *
 * Nett Wages and Total Cost are likewise derived, never stored:
 *   nett  = totSal + additions − deductions − empEpf − empSocso − empEis
 *           − pcb − cp38 − zakat
 *   total = totSal + additions − deductions + emplyrEpf + emplyrSocso
 *           + emplyrEis + hrdf
 */
export const supportServicesPayrollLinesTable = pgTable(
  "support_services_payroll_lines",
  {
    id: serial("id").primaryKey(),
    contractId: integer("contract_id").notNull(),

    /**
     * Matches the claim's `workerName`. Text rather than an FK because the
     * claim is rebuilt whenever the quotation changes — keying on the name
     * means a worker's payroll figures survive that rebuild.
     */
    workerName: text("worker_name").notNull(),

    /** Payroll's own employee code — not something the contract knows. */
    empCode: text("emp_code"),

    // ── Employee side ──
    empEpf: numeric("emp_epf", { precision: 18, scale: 2 }).notNull().default("0"),
    empSocso: numeric("emp_socso", { precision: 18, scale: 2 }).notNull().default("0"),
    empEis: numeric("emp_eis", { precision: 18, scale: 2 }).notNull().default("0"),
    pcb: numeric("pcb", { precision: 18, scale: 2 }).notNull().default("0"),
    cp38: numeric("cp38", { precision: 18, scale: 2 }).notNull().default("0"),
    zakat: numeric("zakat", { precision: 18, scale: 2 }).notNull().default("0"),

    // ── Employer side ──
    emplyrEpf: numeric("emplyr_epf", { precision: 18, scale: 2 }).notNull().default("0"),
    emplyrSocso: numeric("emplyr_socso", { precision: 18, scale: 2 }).notNull().default("0"),
    emplyrEis: numeric("emplyr_eis", { precision: 18, scale: 2 }).notNull().default("0"),
    hrdf: numeric("hrdf", { precision: 18, scale: 2 }).notNull().default("0"),

    /**
     * The lock beside the claim's Statutory Contribution line. False (the
     * default): employer EPF/SOCSO/EIS are calculated from the claim's Basic
     * Salary and OT on every read and the three columns above are ignored.
     * True: those columns hold the figures frozen at the moment of locking,
     * and both this report and the claim line (their sum) use them whatever
     * Basic Salary and OT become, until someone unlocks. Written only by the
     * lock endpoint — never by the row save.
     */
    statutoryLocked: boolean("statutory_locked").notNull().default(false),

    /**
     * Manual additions/deductions on top of the two OT amounts the claim
     * supplies. JSON because the count varies per worker per month and a
     * child table would buy nothing — nothing queries into them.
     */
    additions: jsonb("additions").$type<PayrollAdjustment[] | null>(),
    deductions: jsonb("deductions").$type<PayrollAdjustment[] | null>(),

    sortOrder: integer("sort_order").notNull().default(0),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => ({
    contractWorker: unique("ss_payroll_contract_worker").on(
      t.contractId,
      t.workerName,
    ),
  }),
);

export const insertSupportServicesPayrollLineSchema = createInsertSchema(
  supportServicesPayrollLinesTable,
).omit({ id: true, createdAt: true, updatedAt: true });

export type SupportServicesPayrollLine =
  typeof supportServicesPayrollLinesTable.$inferSelect;
export type InsertSupportServicesPayrollLine = z.infer<
  typeof insertSupportServicesPayrollLineSchema
>;
