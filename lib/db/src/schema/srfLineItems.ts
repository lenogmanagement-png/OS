import { pgTable, text, serial, integer, timestamp, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Pre-existing table, recovered from the live database on 2026-07-07.
// It was present in Postgres but missing from the schema code, which
// caused drizzle-kit to propose dropping it during an unrelated push.
// Column shapes below are inferred from the live rows; adjust precision
// if a closer source of truth (an old migration file, git history) turns up.
export const srfLineItemsTable = pgTable("srf_line_items", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),
  sorId: integer("sor_id").notNull(), // references schedule_of_rates.id

  description: text("description").notNull(),
  unit: text("unit").notNull(), // e.g. "Day"
  quantity: numeric("quantity", { precision: 10, scale: 2 }).notNull(),
  rate: numeric("rate", { precision: 18, scale: 2 }).notNull(),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertSrfLineItemSchema = createInsertSchema(srfLineItemsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSrfLineItem = z.infer<typeof insertSrfLineItemSchema>;
export type SrfLineItem = typeof srfLineItemsTable.$inferSelect;
