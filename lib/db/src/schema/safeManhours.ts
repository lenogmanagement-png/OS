import { pgTable, serial, integer, numeric, timestamp, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// One row per contract per calendar month. Re-saving the same
// contract/year/month updates that figure in place (upsert) — no
// history is kept, per an explicit "no logging needed" decision.
// contractId references the existing contracts table deliberately,
// unlike hse_manpower, this data is meant to track real, existing
// contracts, not a standalone HSE list.
export const safeManhoursTable = pgTable("safe_manhours", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),
  year: integer("year").notNull(),
  month: integer("month").notNull(), // 1–12
  manhours: numeric("manhours", { precision: 14, scale: 2 }).notNull(),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => ({
  oneEntryPerContractMonth: unique().on(table.contractId, table.year, table.month),
}));

export const insertSafeManhoursSchema = createInsertSchema(safeManhoursTable)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    month: z.number().int().min(1).max(12),
    manhours: z.coerce.number().min(0),
  });

export type InsertSafeManhours = z.infer<typeof insertSafeManhoursSchema>;
export type SafeManhours = typeof safeManhoursTable.$inferSelect;
