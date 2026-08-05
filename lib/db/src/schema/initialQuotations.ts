import {
  pgTable,
  serial,
  integer,
  text,
  date,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// A standalone quotation, entirely separate from the contracts/SRF
// pipeline — no contract or SRF record is ever created for one of these.
// referenceContractId is only used to pull in that contract's Schedule of
// Rates (for "sor" mode) and to prefill the letterhead — it does not mean
// this quotation belongs to that contract's SRF list, and nothing here
// ever shows up there.
export const initialQuotationsTable = pgTable("initial_quotations", {
  id: serial("id").primaryKey(),

  referenceContractId: integer("reference_contract_id"),
  mode: text("mode").notNull().default("sor"), // "sor" | "free_text"

  quotationNo: text("quotation_no"),
  quotationDate: date("quotation_date"),
  clientName: text("client_name"),
  clientAddress: text("client_address"), // multi-line — one line per newline
  attentionTo: text("attention_to"),
  subject: text("subject"),
  // These three exist purely to match the printed letterhead layout of
  // the real SRF quotation document ("Your Ref", "From", "SRF No") —
  // none of them reference a real system record, they're free text the
  // user fills in by hand, since a standalone quotation has no real SRF
  // behind it to pull an actual reference from.
  yourRef: text("your_ref"),
  fromRef: text("from_ref"),
  srfNo: text("srf_no"),

  status: text("status").notNull().default("draft"), // "draft" | "final"

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertInitialQuotationSchema = createInsertSchema(
  initialQuotationsTable,
)
  .omit({ id: true, status: true, createdAt: true, updatedAt: true })
  .extend({ mode: z.enum(["sor", "free_text"]) });

export type InsertInitialQuotation = z.infer<
  typeof insertInitialQuotationSchema
>;
export type InitialQuotation = typeof initialQuotationsTable.$inferSelect;
