import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  numeric,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { employeesTable } from "./employees";
import { z } from "zod/v4";

export const manpowerTable = pgTable("manpower", {
  /**
   * Link to the canonical `employees` record. Nullable and additive: the
   * name/nric columns beside it keep working untouched, so unlinked rows
   * behave exactly as before. Reads should prefer the joined employee where
   * this is set and fall back to the local columns where it is not.
   */
  employeeId: integer("employee_id").references(() => employeesTable.id, {
    onDelete: "set null",
  }),

  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),

  name: text("name"), // worker's actual name
  position: text("position").notNull(), // worker's actual job title/role
  attachedTo: text("attached_to"), // project / site / client the worker is attached to
  reportingSection: text("reporting_section"),
  reportingDepartment: text("reporting_department"),
  contractOwner: text("contract_owner"),
  contractStartDate: text("contract_start_date"),
  contractEndDate: text("contract_end_date"),
  contractDuration: text("contract_duration"), // legacy free-text duration, kept for backward compatibility — the table now computes duration from the two dates above instead

  contractItem: text("contract_item"), // "Contract Position" — follows the Schedule of Rate item descriptions
  contractItemRate: numeric("contract_item_rate", { precision: 18, scale: 2 }), // base rate pulled from the matched SoR item
  claimMarkup: numeric("claim_markup", { precision: 18, scale: 2 }), // added on top of the SoR rate to get the Claim Rate — hidden column by default
  salary: numeric("salary", { precision: 18, scale: 2 }), // "Basic Salary"
  basicCosting: numeric("basic_costing", { precision: 18, scale: 2 }), // "Cost Mark Up" — stored as a decimal (0.1 = 10%)
  profitMargin: numeric("profit_margin", { precision: 10, scale: 4 }), // "Total Profit" — Claim Rate minus Total Cost
  status: text("status").notNull().default("Active"), // "Active" | "Inactive"

  /**
   * Set when "Discard All" removes the contract's manpower.
   *
   * Discarding used to be a hard DELETE, which left nothing to undo. It is
   * now a soft, reversible hide: nullable and additive, so every existing
   * row stays active, and the ids survive — anything pointing at a manpower
   * record (a Manpower Account's `linkedManpowerId`, an employee link) still
   * resolves after a restore, which a delete-and-reinsert could not promise.
   *
   * Every row in one discard gets the SAME timestamp, and that shared value
   * is what identifies the batch to restore — so an undo brings back exactly
   * the rows that action removed, never an older discard as well.
   */
  discardedAt: timestamp("discarded_at", { withTimezone: true }),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertManpowerSchema = createInsertSchema(manpowerTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  // Written only by the discard/restore endpoints — never from a create or
  // update body, which would let a normal edit hide a record.
  discardedAt: true,
});

export type InsertManpower = z.infer<typeof insertManpowerSchema>;
export type Manpower = typeof manpowerTable.$inferSelect;
