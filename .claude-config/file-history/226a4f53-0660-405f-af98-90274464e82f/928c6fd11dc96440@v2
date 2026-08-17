import {
  pgTable,
  serial,
  integer,
  date,
  text,
  numeric,
  timestamp,
  foreignKey,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { manpowerClaimSubmissionsTable } from "./manpowerClaimSubmissions";

// The categories the claim form offers. Fixed rather than free text so
// totals-by-category stay reportable later — nothing spells "Accommodation"
// two different ways. "Other" plus the description field is the catch-all.
export const CLAIM_CATEGORIES = [
  "Medical",
  "Travel",
  "Meal",
  "Accommodation",
  "PPE",
  "Other",
] as const;

// One expense on a claim. `amount` is numeric, never a float: this is money,
// and the claim total printed on the form has to add up exactly.
export const manpowerClaimLinesTable = pgTable(
  "manpower_claim_lines",
  {
    id: serial("id").primaryKey(),
    claimId: integer("claim_id").notNull(),

    expenseDate: date("expense_date").notNull(),
    category: text("category").notNull(), // one of CLAIM_CATEGORIES
    description: text("description").notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  // Explicitly named for the same reason as the manpower attachment foreign
  // keys — an auto-generated name changes shape between drizzle-kit runs and
  // push then never converges.
  (t) => ({
    claimFk: foreignKey({
      columns: [t.claimId],
      foreignColumns: [manpowerClaimSubmissionsTable.id],
      name: "manpower_claim_lines_claim_fk",
    }).onDelete("cascade"),
  }),
);

export const insertManpowerClaimLineSchema = createInsertSchema(
  manpowerClaimLinesTable,
)
  .omit({ id: true, claimId: true, createdAt: true })
  .extend({
    category: z.enum(CLAIM_CATEGORIES),
    description: z.string().trim().min(1, "Description is required"),
    // Rejected as a string before it ever reaches Postgres, so a typo comes
    // back as a readable message rather than a numeric-format constraint error.
    amount: z
      .string()
      .regex(/^\d+(\.\d{1,2})?$/, "Amount must be a number like 120 or 120.50")
      .refine((v) => Number(v) > 0, "Amount must be more than zero"),
  });

export type InsertManpowerClaimLine = z.infer<
  typeof insertManpowerClaimLineSchema
>;
export type ManpowerClaimLine = typeof manpowerClaimLinesTable.$inferSelect;
