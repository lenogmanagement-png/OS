import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  numeric,
  boolean,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const manpowerProposalsTable = pgTable("manpower_proposals", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),

  // ── Category: quotation vs invoice ──
  category: text("category").notNull().default("quotation"),

  // ── QT / Invoice line-item fields ──
  itemCode: text("item_code"),
  parentPosition: text("parent_position"),
  // Worker's actual name, set when an invoice line is auto-synced from the
  // MCS Final Claim (which is per-worker, unlike quotation lines which are
  // per-SoR-position only). Printed as "(NAME: ...)" on the invoice.
  workerName: text("worker_name"),
  /** MCS range captured when a Daily Manpower Fixed SoR invoice is imported. */
  serviceDateFrom: text("service_date_from"),
  serviceDateTo: text("service_date_to"),
  rateType: text("rate_type"), // e.g. "Daily Normal", "Month", "Hourly Normal", "OT Normal", "OT Sun/PH"
  qty: numeric("qty", { precision: 10, scale: 2 }).notNull().default("0"),
  uom: text("uom").notNull().default("Pax"),
  duration: numeric("duration", { precision: 10, scale: 2 }),
  durationUnit: text("duration_unit"), // "Day", "Month", "Hours"
  unitPrice: numeric("unit_price", { precision: 18, scale: 2 })
    .notNull()
    .default("0"),
  totalAmount: numeric("total_amount", { precision: 18, scale: 2 })
    .notNull()
    .default("0"),
  /**
   * Support Services invoice lines only: the OT hours on a Normal OT / Sun/PH
   * OT line, taken at Import from the job completion claim's Payroll Summary
   * Report (OT amount ÷ (Basic Salary ÷ 26 ÷ 8 × 1.5 or 2.0) — see
   * `supportServicesOtHours.ts`). Shown in the invoice's OT HOURS column and
   * never part of the line's total. Null on every other line, on OT lines
   * whose worker has no Basic Salary, and on invoices imported before this
   * column existed, which keep printing without it.
   */
  otHours: numeric("ot_hours", { precision: 10, scale: 2 }),
  // Invoice lines auto-sync from the MCS Final Claim every time it's
  // accepted — EXCEPT lines the user has directly edited through the
  // Invoice Line Items table, which are protected from being overwritten
  // by the next sync. Set true by any manual create/edit; the MCS sync
  // path only ever writes isManuallyEdited: false.
  isManuallyEdited: boolean("is_manually_edited").notNull().default(false),

  // ── Legacy profitability fields (kept for backward compat) ──
  position: text("position").notNull(),
  contractItem: text("contract_item").notNull(),
  contractItemRate: numeric("contract_item_rate", {
    precision: 18,
    scale: 2,
  }).notNull(),
  proposedSalary: numeric("proposed_salary", { precision: 18, scale: 2 }),

  epfRate: numeric("epf_rate", { precision: 5, scale: 2 })
    .notNull()
    .default("12.00"),
  epfAmount: numeric("epf_amount", { precision: 18, scale: 2 })
    .notNull()
    .default("0"),

  socsoRate: numeric("socso_rate", { precision: 5, scale: 2 })
    .notNull()
    .default("1.75"),
  socsoAmount: numeric("socso_amount", { precision: 18, scale: 2 })
    .notNull()
    .default("0"),

  eisRate: numeric("eis_rate", { precision: 5, scale: 2 })
    .notNull()
    .default("0.20"),
  eisAmount: numeric("eis_amount", { precision: 18, scale: 2 })
    .notNull()
    .default("0"),

  managementFeeRate: numeric("management_fee_rate", { precision: 5, scale: 2 })
    .notNull()
    .default("10.00"),
  managementFeeAmount: numeric("management_fee_amount", {
    precision: 18,
    scale: 2,
  })
    .notNull()
    .default("0"),

  adminFeeRate: numeric("admin_fee_rate", { precision: 5, scale: 2 })
    .notNull()
    .default("5.00"),
  adminFeeAmount: numeric("admin_fee_amount", { precision: 18, scale: 2 })
    .notNull()
    .default("0"),

  overheadRate: numeric("overhead_rate", { precision: 5, scale: 2 })
    .notNull()
    .default("1.00"),
  overheadAmount: numeric("overhead_amount", { precision: 18, scale: 2 })
    .notNull()
    .default("0"),

  totalCost: numeric("total_cost", { precision: 18, scale: 2 })
    .notNull()
    .default("0"),
  margin: numeric("margin", { precision: 18, scale: 2 }).notNull().default("0"),
  marginPercent: numeric("margin_percent", { precision: 10, scale: 4 })
    .notNull()
    .default("0"),

  isViable: boolean("is_viable").notNull().default(false),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertManpowerProposalSchema = createInsertSchema(
  manpowerProposalsTable,
).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertManpowerProposal = z.infer<
  typeof insertManpowerProposalSchema
>;
export type ManpowerProposal = typeof manpowerProposalsTable.$inferSelect;
