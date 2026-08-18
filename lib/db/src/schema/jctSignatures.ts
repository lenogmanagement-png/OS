import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

// Who signed the "Prepared By" box on an SRF's Job Completion Ticket — the
// Direct SoR equivalent of the CWC, printed from Stage 5.
//
// This is its own table rather than four more columns on `contracts` on
// purpose. The contracts API responses are validated with the generated Zod
// schemas in lib/api-zod, which STRIP any key they don't declare, so a new
// column there would be silently dropped from every read until six separate
// generated schemas were hand-edited to match. A separate table with its own
// routes sidesteps that entirely, and one signature per SRF is exactly what
// the unique contractId expresses.
//
// The name and position are a snapshot taken by the server at signing time,
// not a live join onto `users`: the ticket must keep reading what it said
// when it was signed, even if the signer's job title changes later. Same
// rule as mcs_sheets' prepared_by columns.
export const jctSignaturesTable = pgTable("jct_signatures", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull().unique(),

  signedByUserId: integer("signed_by_user_id").notNull(),
  signedByName: text("signed_by_name").notNull(),
  signedByPosition: text("signed_by_position"),
  signedAt: timestamp("signed_at", { withTimezone: true })
    .notNull()
    .defaultNow(),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type JctSignature = typeof jctSignaturesTable.$inferSelect;
