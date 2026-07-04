import { pgTable, text, serial, integer, numeric, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Stage 2 quotation line items for an SRF. Each row optionally references a
// Schedule of Rates entry (sorId) picked from the parent contract, or is a
// manual line. Quotation value rolls up as SUM(quantity * rate) server-side.
export const srfLineItemsTable = pgTable("srf_line_items", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),
  sorId: integer("sor_id"), // nullable — null = manual line item

  description: text("description").notNull(),
  unit: text("unit"), // Day | Month | Hours
  quantity: numeric("quantity", { precision: 18, scale: 2 }),
  rate: numeric("rate", { precision: 18, scale: 2 }),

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
