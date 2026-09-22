import {
  pgTable,
  serial,
  integer,
  text,
  numeric,
  jsonb,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * Job completion claim lines for Support Services SoR contracts.
 *
 * Every other SoR type documents job completion through the Manpower
 * Control Sheet, whose Final Claim is what populates the invoice lines and
 * `contracts.invoiceAmount`. Support Services contracts have no MCS at all
 * (no OCR timesheet workflow, no sheet to approve — see the Stage 4
 * exception in srf-stages.ts), which left them with no per-line source for
 * the invoice and Invoice Amount as a bare manual field. This table is that
 * missing source.
 *
 * One row per quoted line, not per person: a Support Services quotation
 * gives each worker up to six lines (Basic Salary, Management Fee,
 * Statutory Contribution, Normal OT, Sun/PH OT, Training Allocation), each
 * with its own contract rate and its own claimable quantity. `unitPrice` is
 * copied from the quotation at prefill rather than joined live, so a later
 * change to the Support Services SoR cannot silently restate a claim that
 * has already been made.
 *
 * `contractId` is the SRF (child contract) — quotation and invoice lines
 * are per-SRF, and so is the claim.
 */
export const supportServicesClaimLinesTable = pgTable(
  "support_services_claim_lines",
  {
    id: serial("id").primaryKey(),
    contractId: integer("contract_id").notNull(),

    /** Identity of the quoted line, and the key the invoice sync matches on. */
    workerName: text("worker_name"),
    parentPosition: text("parent_position").notNull(),
    rateType: text("rate_type").notNull(),
    itemCode: text("item_code"),

    /** The contract rate, as quoted. */
    unitPrice: numeric("unit_price", { precision: 18, scale: 2 })
      .notNull()
      .default("0"),
    /** What the user fills in — the quantity actually being claimed. */
    unitQty: numeric("unit_qty", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    durationUnit: text("duration_unit"),

    /**
     * Basic Salary line only: the salary as keyed, and a deduction from it.
     * The line's claimed amount (`unitQty` × `unitPrice`) is gross − deduction;
     * the OT rate is worked from the gross — normal rate = gross ÷ 26 ÷ 8 —
     * so a deduction (unpaid leave, say) does not lower the hourly rate.
     * Null on lines keyed before these existed, and on every other rate type:
     * there the claimed amount is the gross and the deduction is nil.
     */
    basicGross: numeric("basic_gross", { precision: 18, scale: 2 }),
    basicDeduction: numeric("basic_deduction", { precision: 18, scale: 2 }),
    /**
     * What `basicDeduction` is made of, when it came from HR's payroll: the
     * deduction items ticked in "Refer to Payroll Summary", with their labels,
     * so the Payroll Summary can list each reason. Null when the deduction was
     * typed on the claim instead — it then reads as one unnamed deduction.
     */
    basicDeductionItems: jsonb("basic_deduction_items").$type<
      { label: string; amount: number }[] | null
    >(),

    /** Keeps the claim in the order the quotation reads. */
    sortOrder: integer("sort_order").notNull().default(0),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
);

export const insertSupportServicesClaimLineSchema = createInsertSchema(
  supportServicesClaimLinesTable,
).omit({ id: true, createdAt: true, updatedAt: true });

export type SupportServicesClaimLine =
  typeof supportServicesClaimLinesTable.$inferSelect;
export type InsertSupportServicesClaimLine = z.infer<
  typeof insertSupportServicesClaimLineSchema
>;
