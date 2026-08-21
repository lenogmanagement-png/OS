import {
  pgTable,
  serial,
  integer,
  text,
  date,
  numeric,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { contractsTable } from "./contracts";

/**
 * The Offer Letter Register — one row per fixed-term employment offer letter
 * issued, and the only stored source for the letter itself.
 *
 * The letter is a controlled legal document (Doc No: LENOG-HR-DOC-3) whose
 * wording is fixed: everything except the eight fields below is boilerplate
 * that lives in the printable component, not here. Storing the boilerplate
 * would mean a letter reprinted after a template revision no longer matched
 * the copy the employee signed; storing only the variables means a reprint is
 * always the current template. That is the deliberate trade — if a revision
 * ever has to be pinned per letter, it needs a template-version column, not a
 * copy of the text.
 *
 * There are two letter types and they differ in exactly one place, the
 * Overtime (OT) cell of the terms table:
 *
 *  - `fixed_sor` pays OT past 8 hours on normal days, 6 on Saturdays and
 *    **12** during Shutdown/Turnaround.
 *  - `support_service_sor` states the clock times at which OT eligibility
 *    commences, and uses **8** hours for Shutdown/Turnaround.
 *
 * They are one table rather than two because they are the same document with
 * one differing cell, and the register lists both.
 */
export const OFFER_LETTER_TYPES = ["fixed_sor", "support_service_sor"] as const;
export type OfferLetterType = (typeof OFFER_LETTER_TYPES)[number];

export const hrOfferLettersTable = pgTable(
  "hr_offer_letters",
  {
    id: serial("id").primaryKey(),

    letterType: text("letter_type").notNull(),

    /**
     * `Our Ref` on the letter, e.g. LENOG/HR-OL-ECS/2026-141. Allocated at
     * creation and stored rather than derived, because it identifies the
     * signed document: a number that moved when a row was deleted or a
     * format changed would break the filing system it refers to.
     *
     * `refYear` is the calendar year the number belongs to and
     * `runningNumber` restarts at 1 within it — hence the unique pair below,
     * which is what actually stops two letters sharing a reference.
     */
    refYear: integer("ref_year").notNull(),
    runningNumber: integer("running_number").notNull(),

    /** The `Date :` line. Also the date the two-week validity runs from. */
    letterDate: date("letter_date").notNull(),

    employeeName: text("employee_name").notNull(),
    nric: text("nric").notNull(),
    address: text("address").notNull(),
    position: text("position").notNull(),
    /** Ringgit per month, printed into the Monthly Salary row. */
    monthlySalary: numeric("monthly_salary", { precision: 12, scale: 2 }).notNull(),
    employmentStartDate: date("employment_start_date").notNull(),
    employmentEndDate: date("employment_end_date").notNull(),

    /**
     * The client the employee is placed with. Printed as the Place of Work
     * row, and as the first half of the Reporting to row — only the company
     * name varies there, the "or as directed by Company's Board of Director"
     * that follows it is part of the template and is not stored.
     *
     * Defaulted rather than nullable so rows written before these two
     * columns existed keep printing the client every letter named until now.
     */
    placeOfWork: text("place_of_work")
      .notNull()
      .default("Petronas Chemicals Methanol Labuan Sdn Bhd"),
    reportingTo: text("reporting_to")
      .notNull()
      .default("Petronas Chemicals Methanol Labuan Sdn Bhd"),

    /**
     * Which contract the employee is attached to. Recorded for the register
     * only — it is deliberately not printed anywhere on the letter, so
     * changing it later cannot alter an issued document. Nullable and
     * `set null` on delete for the same reason: losing the contract must not
     * take the letter with it.
     */
    contractId: integer("contract_id").references(() => contractsTable.id, {
      onDelete: "set null",
    }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    oneNumberPerYear: unique().on(table.refYear, table.runningNumber),
  }),
);

export const insertHrOfferLetterSchema = createInsertSchema(hrOfferLettersTable)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    letterType: z.enum(OFFER_LETTER_TYPES),
    employeeName: z.string().trim().min(1, "Employee name is required"),
    nric: z.string().trim().min(1, "NRIC is required"),
    address: z.string().trim().min(1, "Address is required"),
    position: z.string().trim().min(1, "Position is required"),
    placeOfWork: z.string().trim().min(1, "Place of work is required"),
    reportingTo: z.string().trim().min(1, "Reporting to is required"),
    // Arrives from a number input as a string or a number; numeric columns
    // want a string on the way in, so it is normalised to one here.
    monthlySalary: z
      .union([z.string(), z.number()])
      .transform((v) => String(v))
      .refine((v) => v.trim() !== "" && Number.isFinite(Number(v)), {
        message: "Monthly salary must be a number",
      })
      .refine((v) => Number(v) > 0, { message: "Monthly salary must be above 0" }),
    contractId: z.number().int().nullable().optional(),
  })
  .refine((v) => v.employmentEndDate >= v.employmentStartDate, {
    path: ["employmentEndDate"],
    message: "Employment end date cannot be before the start date",
  });

export type InsertHrOfferLetter = z.infer<typeof insertHrOfferLetterSchema>;
export type HrOfferLetter = typeof hrOfferLettersTable.$inferSelect;

/** `LENOG/HR-OL-ECS/2026-141` — the format printed as `Our Ref`. */
export function offerLetterRefNo(refYear: number, runningNumber: number): string {
  return `LENOG/HR-OL-ECS/${refYear}-${runningNumber}`;
}
