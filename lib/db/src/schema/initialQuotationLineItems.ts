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

// One shape for both quotation modes. "sor" mode rows start pre-filled
// from a picked Schedule of Rates position + rate variant (see
// sourceSorId/sourceRateVariant, kept only as a reference back to where
// the number came from — editing the row afterward doesn't re-sync it).
// "free_text" mode rows just start blank. Either way, from here on every
// row is a plain editable line — same fields, same table.
export const initialQuotationLineItemsTable = pgTable(
  "initial_quotation_line_items",
  {
    id: serial("id").primaryKey(),
    initialQuotationId: integer("initial_quotation_id").notNull(),

    description: text("description").notNull(),
    referenceCode: text("reference_code"), // shown as the CODE column, before Description
    qty: numeric("qty", { precision: 10, scale: 2 }).notNull().default("1"),
    uom: text("uom"),
    unitPrice: numeric("unit_price", { precision: 18, scale: 2 })
      .notNull()
      .default("0"),

    sourceSorId: integer("source_sor_id"), // reference only — see note above
    sourceRateVariant: text("source_rate_variant"),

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

export const insertInitialQuotationLineItemSchema = createInsertSchema(
  initialQuotationLineItemsTable,
).omit({ id: true, createdAt: true, updatedAt: true });

export type InsertInitialQuotationLineItem = z.infer<
  typeof insertInitialQuotationLineItemSchema
>;
export type InitialQuotationLineItem =
  typeof initialQuotationLineItemsTable.$inferSelect;
