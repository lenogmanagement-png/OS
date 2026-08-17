import {
  pgTable,
  serial,
  integer,
  date,
  text,
  timestamp,
  boolean,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// An expense claim submitted by a Manpower user for HR to verify and sign.
// The header only — the money lives in manpowerClaimLinesTable, one row per
// expense, so a month of small items is one claim HR signs once rather than
// five claims signed five times.
//
// Name, I/C No. and Position come from the Manpower account itself and are
// not duplicated here, same as leave and overtime.
//
// There is deliberately NO stored total. The claim total is always the sum
// of its current lines, computed on read (`withClaimTotal` in
// routes/manpowerClaims.ts) — a stored copy is one edit away from disagreeing
// with the lines printed underneath it on the same form, which on a financial
// document is worse than an extra SUM. Same reasoning as HSE's pimsValidity.
//
// Status/cancellation shape matches leave and overtime exactly: "active"
// until the Manpower user asks to cancel, "cancellation_requested" until a
// super admin approves (deletes the row) or rejects (back to "active").
export const manpowerClaimSubmissionsTable = pgTable(
  "manpower_claim_submissions",
  {
    id: serial("id").primaryKey(),
    manpowerUserId: integer("manpower_user_id").notNull(),

    // The client company the expenses were incurred for. Free text for the
    // same reason as the overtime request's companyName — there is no clean
    // structured field to derive it from.
    companyName: text("company_name"),
    // What this claim is for as a whole, e.g. "August 2026 Kerteh shutdown".
    // Per-expense detail goes on the individual lines.
    purpose: text("purpose").notNull(),

    status: text("status").notNull().default("active"), // "active" | "cancellation_requested"
    cancellationRemark: text("cancellation_remark"),

    // Set by HR from the record review screen, same flag every other
    // manpower record carries. Signing sets it; it can also be toggled on
    // its own, so a claim can be checked without being signed yet.
    verified: boolean("verified").notNull().default(false),

    // HR's signature on the printed claim form. The image is never copied
    // here — it is fetched live from /api/signatures/user/:id/file, so
    // replacing a signature on the account profile updates every claim that
    // person has signed. Name and position ARE snapshotted, because they are
    // what the signer held at the time and a later job-title change must not
    // rewrite an already-signed document. Plain integer with no foreign key,
    // matching users.approvedBy — deleting a staff account should not cascade
    // into signed claims. Mirrors mcs_sheets.preparedBy* exactly.
    verifiedByUserId: integer("verified_by_user_id"),
    verifiedByName: text("verified_by_name"),
    verifiedByPosition: text("verified_by_position"),
    verifiedSignedAt: timestamp("verified_signed_at", { withTimezone: true }),

    dateApplied: date("date_applied").notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
);

export const CLAIM_STATUSES = ["active", "cancellation_requested"] as const;

// Server computes status, verification, the signature fields and
// dateApplied — none of those come from the client.
export const insertManpowerClaimSubmissionSchema = createInsertSchema(
  manpowerClaimSubmissionsTable,
).omit({
  id: true,
  manpowerUserId: true,
  status: true,
  cancellationRemark: true,
  verified: true,
  verifiedByUserId: true,
  verifiedByName: true,
  verifiedByPosition: true,
  verifiedSignedAt: true,
  dateApplied: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertManpowerClaimSubmission = z.infer<
  typeof insertManpowerClaimSubmissionSchema
>;
export type ManpowerClaimSubmission =
  typeof manpowerClaimSubmissionsTable.$inferSelect;
