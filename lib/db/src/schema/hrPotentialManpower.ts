import { pgTable, serial, integer, text, date, numeric, timestamp } from "drizzle-orm/pg-core";
import { contractsTable } from "./contracts";
import { manpowerTable } from "./manpower";

/**
 * The status each onboarding step can be in, in pipeline order. The first
 * value of each is the column default; the client mirrors this list in
 * lib/hr-potential-manpower-api.ts.
 *
 * Kept as plain text columns validated against this list rather than Postgres
 * enums: adding a status later is then a code change, not a schema push that
 * has to alter a type on live data.
 */
export const POTENTIAL_MANPOWER_STEPS = {
  clientConfirmation: ["Not Submitted", "Submitted to Client", "Approved", "Rejected"],
  documentSubmission: ["Pending", "Partially Submitted", "Complete"],
  applicationForm: ["Pending", "Sent to Candidate", "Received"],
  offerLetter: ["Pending", "Issued", "Signed", "Declined"],
  onboardStatus: ["Pending", "In Progress", "Completed"],
  confirmation: ["Pending", "Confirmed", "Withdrawn"],
} as const;

export type PotentialManpowerStep = keyof typeof POTENTIAL_MANPOWER_STEPS;

/**
 * HR Contract Administration → Potential Manpower: people being brought on
 * who are not on any contract yet, and where each stands in onboarding.
 *
 * A candidate is not a worker. Setting `confirmation` to "Confirmed" is the
 * onboarding itself: the server creates the `manpower` row on `contractId`
 * — which is what puts them on that contract's Active Manpower list and in
 * the Overall Manpower Database — and records it in `manpowerId`. From then
 * on the worker is edited on the contract; this row keeps its PIC and remark
 * editable, as the record of how they were brought on.
 *
 * Purely additive: a table of its own, nothing on `manpower` changes.
 */
export const hrPotentialManpowerTable = pgTable("hr_potential_manpower", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  nric: text("nric"),
  phone: text("phone"),
  /** Required before confirming — `manpower.position` is NOT NULL. */
  position: text("position"),
  /** The contract they are meant for. A master contract, where Active Manpower lives. */
  contractId: integer("contract_id").references(() => contractsTable.id, {
    onDelete: "set null",
  }),
  /** Becomes the worker's contract start date on confirmation. */
  expectedStartDate: date("expected_start_date"),
  /**
   * Basic salary, RM — the same type as `manpower.salary`, which confirmation
   * copies it into. Added after the table was created; nullable, so additive.
   */
  salary: numeric("salary", { precision: 18, scale: 2 }),
  pic: text("pic"),

  clientConfirmation: text("client_confirmation").notNull().default("Not Submitted"),
  documentSubmission: text("document_submission").notNull().default("Pending"),
  applicationForm: text("application_form").notNull().default("Pending"),
  offerLetter: text("offer_letter").notNull().default("Pending"),
  /** Added 2026-10-06, after the other steps; defaulted, so additive. */
  onboardStatus: text("onboard_status").notNull().default("Pending"),
  confirmation: text("confirmation").notNull().default("Pending"),

  remark: text("remark"),

  /** The manpower row confirmation created. Null until then, or if it is later deleted. */
  manpowerId: integer("manpower_id").references(() => manpowerTable.id, {
    onDelete: "set null",
  }),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  /** Names are snapshotted at the time, like a signature's — no FK to users. */
  confirmedByName: text("confirmed_by_name"),
  createdByName: text("created_by_name"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type HrPotentialManpower = typeof hrPotentialManpowerTable.$inferSelect;
