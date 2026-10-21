import {
  pgTable,
  serial,
  integer,
  text,
  numeric,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Direct Schedule of Rate — unlike Fixed SoR and Support Services SoR,
// which are both wide tables with a fixed, predefined set of rate
// columns, Direct SoR items carry an arbitrary, user-defined list of
// rate lines instead. A contract might need "Basic Salary", "Fuel
// Allowance", "Site Supervision Fee" — whatever that specific contract
// actually requires, not a fixed menu. That's why this is two tables
// (item, then lines) rather than one wide row like the other two.
export const directSorItemsTable = pgTable("direct_sor_items", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),
  itemDescription: text("item_description").notNull(), // Position

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

// One row per rate line under a Direct SoR item. label and unit are
// both free text the user types themselves — "Basic Salary" / "RM/Month",
// "Fuel Allowance" / "RM/Trip", whatever the contract actually needs.
// itemCode is editable the same as the other two SoR types.
export const directSorLinesTable = pgTable("direct_sor_lines", {
  id: serial("id").primaryKey(),
  directSorItemId: integer("direct_sor_item_id")
    .references(() => directSorItemsTable.id, { onDelete: "cascade" })
    .notNull(),

  label: text("label").notNull(), // user-defined rate type, e.g. "Basic Salary"
  itemCode: text("item_code"),
  rate: numeric("rate", { precision: 18, scale: 2 }),
  unit: text("unit"), // user-defined, e.g. "RM/Month", "RM/Trip", "Lump Sum"
  // Samur SOR only: which plotted MCS hour column this rate bills, or monthly per pax.
  mcsHourType: text("mcs_hour_type").$type<"normal" | "ot" | "sun_ph" | "ph" | "total" | "monthly" | null>(),
  sortOrder: integer("sort_order").notNull().default(0),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertDirectSorItemSchema = createInsertSchema(
  directSorItemsTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertDirectSorLineSchema = createInsertSchema(
  directSorLinesTable,
).omit({ id: true, createdAt: true, updatedAt: true });

export type InsertDirectSorItem = z.infer<typeof insertDirectSorItemSchema>;
export type InsertDirectSorLine = z.infer<typeof insertDirectSorLineSchema>;
export type DirectSorItem = typeof directSorItemsTable.$inferSelect;
export type DirectSorLine = typeof directSorLinesTable.$inferSelect;
