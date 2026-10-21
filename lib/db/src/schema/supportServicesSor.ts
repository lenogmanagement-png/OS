import {
  pgTable,
  serial,
  integer,
  text,
  numeric,
  timestamp,
} from "drizzle-orm/pg-core";

// Support Services Schedule of Rate — an alternative rate structure to the
// existing (fixed) Schedule of Rate. Rather than hourly/daily/monthly
// rates, each position carries a small set of unit rates that get
// multiplied by a person-specific quantity when a quotation line item is
// generated (see proposal-table.tsx) — most notably Basic Salary and
// Statutory Contribution, which are normally set to RM1 here so the
// quantity itself becomes the real dollar amount for that specific person.
export const supportServicesSorTable = pgTable("support_services_sor", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),
  itemDescription: text("item_description").notNull(), // Position

  salaryRangeFrom: numeric("salary_range_from", { precision: 18, scale: 2 }),
  salaryRangeTo: numeric("salary_range_to", { precision: 18, scale: 2 }),

  basicSalaryRate: numeric("basic_salary_rate", { precision: 18, scale: 2 }),
  basicSalaryCode: text("basic_salary_code"),
  managementFeeRate: numeric("management_fee_rate", {
    precision: 18,
    scale: 2,
  }),
  managementFeeCode: text("management_fee_code"),
  statutoryContributionRate: numeric("statutory_contribution_rate", {
    precision: 18,
    scale: 2,
  }),
  statutoryContributionCode: text("statutory_contribution_code"),
  normalOtRate: numeric("normal_ot_rate", { precision: 18, scale: 2 }),
  normalOtCode: text("normal_ot_code"),
  sunPhOtRate: numeric("sun_ph_ot_rate", { precision: 18, scale: 2 }),
  sunPhOtCode: text("sun_ph_ot_code"),
  trainingAllocationRate: numeric("training_allocation_rate", {
    precision: 18,
    scale: 2,
  }),
  trainingAllocationCode: text("training_allocation_code"),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type SupportServicesSor = typeof supportServicesSorTable.$inferSelect;
