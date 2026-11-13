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
 *
 * The third type, `independent_contractor`, is a different document — the
 * Independent Contractor Contract, Doc No: LENOG-HR-DOC-4, filed under its
 * own `Our Ref` series (FRE rather than ECS, counted separately). It shares this table because it
 * shares the register, the reference-number allocation and the person
 * particulars; the columns it does not use stay null, and the four it adds
 * (effective date, services, rate period, hourly rate) are null on every
 * employment letter.
 */
export const OFFER_LETTER_TYPES = [
  "fixed_sor",
  "support_service_sor",
  "independent_contractor",
] as const;
export type OfferLetterType = (typeof OFFER_LETTER_TYPES)[number];

/**
 * Which rate block of the Independent Contractor Contract this engagement is
 * priced under. The two are exclusive: the block that does not apply prints
 * `NA` across all four of its rows, exactly as the controlled template shows
 * it. A contractor engaged for both periods is two contracts.
 */
export const CONTRACTOR_RATE_PERIODS = ["maintenance", "shutdown"] as const;
export type ContractorRatePeriod = (typeof CONTRACTOR_RATE_PERIODS)[number];

/**
 * The derived rates, as multiples of the entered normal hourly rate. Only the
 * normal rate is stored: a stored overtime rate can drift away from the
 * multiplier the letter itself states, and it is the multiplier that the
 * signed document commits to.
 *
 * The figures are the ones LENOG-HR-DOC-3 pays its employees (1.5x overtime,
 * 2.0x Sundays and gazetted Public Holidays), which is the only rate scheme
 * the company has committed to in writing.
 */
export const CONTRACTOR_RATE_MULTIPLIERS = {
  overtime: 1.5,
  sunday: 2,
  publicHoliday: 2,
} as const;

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
     * Three parts, all stored for that reason:
     *
     *  - `refSeries` names the document family — ECS for the two employment
     *    letters, FRE for the Independent Contractor Contract.
     *  - `refYear` is the calendar year the number belongs to.
     *  - `runningNumber` restarts at 1 within each series each year, and is
     *    printed padded to three digits.
     *
     * The unique triple below is what actually stops two letters sharing a
     * reference. It is a triple rather than a pair because the two series
     * count independently: ECS/2026-001 and FRE/2026-001 are different
     * documents, and neither series should show gaps where the other took a
     * number.
     */
    refSeries: text("ref_series").notNull().default("ECS"),
    refYear: integer("ref_year").notNull(),
    runningNumber: integer("running_number").notNull(),

    /** Optional displayed ECS reference; internal allocation stays immutable. */
    manualOurRef: text("manual_our_ref"),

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

    // ── Independent Contractor Contract (LENOG-HR-DOC-4) ──────────────────
    //
    // Nullable because they exist only on that letter type; the two
    // employment letters above never carry them, and the columns were added
    // to a register that was already holding issued letters.

    /** The `Effective Date` row — the date the contract is made on. */
    effectiveDate: date("effective_date"),

    /** The `Services to be provided ("Services")` row, free text. */
    servicesProvided: text("services_provided"),

    /** One of CONTRACTOR_RATE_PERIODS — which rate block is priced. */
    ratePeriod: text("rate_period"),

    /**
     * Ringgit per hour for normal hours in the priced period. Overtime,
     * Sunday and Public Holiday rates are derived from it at print time via
     * CONTRACTOR_RATE_MULTIPLIERS rather than stored.
     */
    hourlyRate: numeric("hourly_rate", { precision: 12, scale: 2 }),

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
  /**
   * **The column order here is not the order it reads in.** It is
   * `refYear, runningNumber, refSeries`, and it has to be.
   *
   * The constraint in the database is `UNIQUE (ref_year, ref_series,
   * running_number)`. `drizzle-kit`'s introspection reads it back in the
   * table's *physical* column order instead — `ref_series` was added later, so
   * it sits last — and then compares that against however this line is
   * written. Declared the natural way, the two never matched, so **every**
   * `drizzle-kit push` proposed adding a constraint that was already on the
   * table. Because adding a unique constraint to a table with rows makes
   * drizzle stop and ask whether to truncate first, that phantom diff sat
   * behind an interactive prompt nobody could answer and blocked every push,
   * every `db:sync`, and the post-merge schema sync with it — for weeks.
   *
   * A unique constraint means the same thing whatever order its columns are
   * listed in, so nothing about the guarantee changes: no two letters may
   * share a year + series + running number. Only the diff is affected.
   *
   * If a future drizzle-kit fixes that introspection, this will start
   * proposing a change again and the order should go back to reading order.
   */
  (table) => [
    unique("hr_offer_letters_manual_our_ref_unique").on(table.manualOurRef),
    unique("hr_offer_letters_ref_year_ref_series_running_number_unique").on(
      table.refYear,
      table.runningNumber,
      table.refSeries,
    ),
  ],
);

/**
 * A numeric column arriving from a number input, which sends a string or a
 * number depending on the browser. Numeric columns want a string going in, so
 * it is normalised to one; whether the figure is *required* is decided per
 * letter type in the superRefine below, because a column that one letter type
 * must fill is one another never prints.
 */
const numericField = (label: string) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v))
    .refine((v) => v.trim() !== "" && Number.isFinite(Number(v)), {
      message: `${label} must be a number`,
    });

export const insertHrOfferLetterSchema = createInsertSchema(hrOfferLettersTable)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    letterType: z.enum(OFFER_LETTER_TYPES),
    manualOurRef: z.string().nullable().optional(),
    // Allocated by the route from the letter type, never sent by the client.
    refSeries: z.string().optional(),
    employeeName: z.string().trim().min(1, "Name is required"),
    nric: z.string().trim().min(1, "NRIC is required"),
    address: z.string().trim().min(1, "Address is required"),
    // Position and Monthly Salary are rows on the two employment letters and
    // on neither the Independent Contractor Contract; emptiness is therefore
    // only an error for the types that print them.
    position: z.string().trim(),
    placeOfWork: z.string().trim().min(1, "Place of work is required"),
    reportingTo: z.string().trim().min(1, "Reporting to is required"),
    monthlySalary: numericField("Monthly salary"),
    // Contractor-only, and nullable for every other type.
    effectiveDate: z.string().nullable().optional(),
    servicesProvided: z.string().trim().nullable().optional(),
    ratePeriod: z.enum(CONTRACTOR_RATE_PERIODS).nullable().optional(),
    hourlyRate: numericField("Hourly rate").nullable().optional(),
    contractId: z.number().int().nullable().optional(),
  })
  .refine((v) => v.employmentEndDate >= v.employmentStartDate, {
    path: ["employmentEndDate"],
    message: "Employment end date cannot be before the start date",
  })
  .superRefine((v, ctx) => {
    const require = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });

    if (v.letterType === "independent_contractor") {
      if (!v.effectiveDate) require("effectiveDate", "Effective date is required");
      if (!v.servicesProvided?.trim()) {
        require("servicesProvided", "Services to be provided is required");
      }
      if (!v.ratePeriod) {
        require("ratePeriod", "Select the period this contract is priced under");
      }
      if (!(Number(v.hourlyRate) > 0)) {
        require("hourlyRate", "Normal hourly rate must be above 0");
      }
      return;
    }

    if (!v.position) require("position", "Position is required");
    if (!(Number(v.monthlySalary) > 0)) {
      require("monthlySalary", "Monthly salary must be above 0");
    }
  });

export type InsertHrOfferLetter = z.infer<typeof insertHrOfferLetterSchema>;
export type HrOfferLetter = typeof hrOfferLettersTable.$inferSelect;

/**
 * The middle segment of `Our Ref`, which names the filing series: FRE belongs
 * to the Independent Contractor Contract alone, ECS to both employment
 * letters. Stored per row at creation; this derives it for a new one.
 */
export function offerLetterRefSeries(letterType: string): string {
  return letterType === "independent_contractor" ? "FRE" : "ECS";
}

/**
 * `LENOG/HR-OL-ECS/2026-141` — the format printed as `Our Ref`.
 *
 * The running number is padded to three digits, and counts from 001 within
 * each series each year.
 */
export function offerLetterRefNo(
  refYear: number,
  runningNumber: number,
  refSeries: string = "ECS",
): string {
  return `LENOG/HR-OL-${refSeries}/${refYear}-${String(runningNumber).padStart(3, "0")}`;
}
