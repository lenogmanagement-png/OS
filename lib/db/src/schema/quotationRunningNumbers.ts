import { pgTable, text, serial, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// A simple, company-wide log: every quotation number ever generated, so the
// next one can always be worked out from what's already here. Only two
// pieces of information really matter — the running number itself, and
// which SRF it was generated for — everything else (year, month, the full
// formatted string) is derived from those at generation time.
export const quotationRunningNumbersTable = pgTable(
  "quotation_running_numbers",
  {
    id: serial("id").primaryKey(),

    // Sequential within its year+month — resets to 1 at the start of each
    // new month (matches the "_001" style suffix in the format).
    runningNumber: integer("running_number").notNull(),
    // "2607" style — 2-digit year + 2-digit month, matching the format
    // embedded directly in the generated quotation number.
    yearMonth: text("year_month").notNull(),
    // The SRF this running number was generated for.
    srfReference: text("srf_reference").notNull(),
    // The full generated string, e.g. "QT-MP-2607_001" — stored alongside
    // the raw parts so the registry itself is human-readable without
    // needing to reconstruct the format every time it's displayed.
    quotationNo: text("quotation_no").notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

export const insertQuotationRunningNumberSchema = createInsertSchema(
  quotationRunningNumbersTable,
).omit({
  id: true,
  createdAt: true,
});

export type InsertQuotationRunningNumber = z.infer<
  typeof insertQuotationRunningNumberSchema
>;
export type QuotationRunningNumber =
  typeof quotationRunningNumbersTable.$inferSelect;
