import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  numeric,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { employeesTable } from "./employees";
import { z } from "zod/v4";

export const manpowerTable = pgTable("manpower", {
  /**
   * Link to the canonical `employees` record. Nullable and additive: the
   * name/nric columns beside it keep working untouched, so unlinked rows
   * behave exactly as before. Reads should prefer the joined employee where
   * this is set and fall back to the local columns where it is not.
   */
  employeeId: integer("employee_id").references(() => employeesTable.id, {
    onDelete: "set null",
  }),

  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),

  name: text("name"), // worker's actual name

  /**
   * Malaysian IC number. Additive and nullable — every existing row simply
   * has none. Age is NOT stored beside it: the first six digits of an IC are
   * the date of birth, so a stored age would be a number that silently goes
   * stale every birthday (the same mistake `employees.age` was corrected for).
   * It is computed on read by `ageFromNric` instead.
   */
  nric: text("nric"),
  position: text("position").notNull(), // worker's actual job title/role
  attachedTo: text("attached_to"), // project / site / client the worker is attached to
  reportingSection: text("reporting_section"),
  reportingDepartment: text("reporting_department"),
  contractOwner: text("contract_owner"),
  contractStartDate: text("contract_start_date"),
  contractEndDate: text("contract_end_date"),
  contractDuration: text("contract_duration"), // legacy free-text duration, kept for backward compatibility — the table now computes duration from the two dates above instead

  contractItem: text("contract_item"), // "Contract Position" — follows the Schedule of Rate item descriptions
  contractItemRate: numeric("contract_item_rate", { precision: 18, scale: 2 }), // base rate pulled from the matched SoR item
  claimMarkup: numeric("claim_markup", { precision: 18, scale: 2 }), // added on top of the SoR rate to get the Claim Rate — hidden column by default
  salary: numeric("salary", { precision: 18, scale: 2 }), // "Basic Salary"
  basicCosting: numeric("basic_costing", { precision: 18, scale: 2 }), // "Cost Mark Up" — stored as a decimal (0.1 = 10%)
  profitMargin: numeric("profit_margin", { precision: 10, scale: 4 }), // "Total Profit" — Claim Rate minus Total Cost
  status: text("status").notNull().default("Active"), // "Active" | "Inactive"

  /**
   * Set when "Discard All" removes the contract's manpower.
   *
   * Discarding used to be a hard DELETE, which left nothing to undo. It is
   * now a soft, reversible hide: nullable and additive, so every existing
   * row stays active, and the ids survive — anything pointing at a manpower
   * record (a Manpower Account's `linkedManpowerId`, an employee link) still
   * resolves after a restore, which a delete-and-reinsert could not promise.
   *
   * Every row in one discard gets the SAME timestamp, and that shared value
   * is what identifies the batch to restore — so an undo brings back exactly
   * the rows that action removed, never an older discard as well.
   */
  discardedAt: timestamp("discarded_at", { withTimezone: true }),

  /**
   * The HRMS External Manpower person this placement belongs to
   * (`hrms_external_manpower.hrms_id`). Nullable and additive; set only by the
   * HRMS sync, never from a create or update body. While it points at a live
   * HRMS record, HRMS owns `HRMS_OWNED_MANPOWER_FIELDS` below and the sync
   * overwrites them. Pointing at a deleted HRMS record means "removed in
   * HRMS": the sync made the row Inactive and no longer touches it.
   */
  hrmsId: integer("hrms_id"),

  /**
   * The first day this placement no longer works — the day after the last
   * working day. Nullable and additive. With it, a leaver stays Active
   * Manpower in every month up to and including their last working day and
   * drops out from the next (`activeInMonth`, lib/db/src/manpowerActivity.ts),
   * instead of vanishing from every month the moment `status` reads
   * Inactive. `status` follows it: Inactive once the date is reached, kept
   * current by the HRMS sync and an hourly sweep.
   */
  inactiveFrom: text("inactive_from"),
  /**
   * Who set `inactive_from`: "hrms_termination" (HRMS terminated the person;
   * only HRMS can undo it) or "manual" (set in ODOS). Null with no date.
   */
  inactiveSource: text("inactive_source"),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertManpowerSchema = createInsertSchema(manpowerTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  // Written only by the discard/restore endpoints — never from a create or
  // update body, which would let a normal edit hide a record.
  discardedAt: true,
  // Written only by the HRMS sync.
  hrmsId: true,
  // Written only by the HRMS sync, a status change and the inactive date
  // screen, which check who may set them.
  inactiveFrom: true,
  inactiveSource: true,
});

/**
 * The columns HRMS overwrites on a placement linked to it, and that the Active
 * Manpower editor therefore leaves alone on such a row (plus the phone in
 * `manpower_personal_details` and the remark in `hr_manpower_remarks`).
 *
 * The user's rule (2026-10-30): HRMS overwrites what does not affect the
 * contract. Name, IC and salary are deliberately absent. Contract-side
 * matching reads them live — Support Services claims find a worker's age by
 * name and IC, and the age sets the EPF/SOCSO billed; MCS payroll lookup, the
 * PO/SRF tracker and profitability match on the name; salary is the live
 * base of the Active Manpower cost and the prorate calculator. Those stay
 * ODOS's, and the Overall Manpower Database shows HRMS's values beside them.
 * Contract dates also belong to ODOS so administrators can maintain each
 * placement's period without a later HRMS sync replacing their edits.
 */
export const HRMS_OWNED_MANPOWER_FIELDS = [
  "position",
  "attachedTo",
  "contractOwner",
] as const;

export type InsertManpower = z.infer<typeof insertManpowerSchema>;
export type Manpower = typeof manpowerTable.$inferSelect;

/**
 * Age from a Malaysian IC number, whose first six digits are YYMMDD.
 *
 * The two-digit year is read as this century when that would not put the
 * birth date in the future, and as the last century otherwise — the same rule
 * an IC is read by in practice, and good until someone turns 100. Returns
 * null for anything that isn't a usable IC (blank, too short, impossible
 * date), so callers can fall back rather than act on a wrong number.
 *
 * Mirrored client-side in contract-workspace.tsx, which shows the age live
 * while an IC is being typed, before there is anything to read back.
 */
export function ageFromNric(nric: string | null | undefined): number | null {
  if (!nric) return null;
  const digits = nric.replace(/\D/g, "");
  if (digits.length < 6) return null;

  const yy = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  const dd = Number(digits.slice(4, 6));
  if (!mm || mm > 12 || !dd || dd > 31) return null;

  const now = new Date();
  const year = yy <= now.getFullYear() % 100 ? 2000 + yy : 1900 + yy;
  const dob = new Date(year, mm - 1, dd);
  if (dob.getMonth() !== mm - 1 || dob.getDate() !== dd) return null;

  let age = now.getFullYear() - year;
  const monthsApart = now.getMonth() - (mm - 1);
  if (monthsApart < 0 || (monthsApart === 0 && now.getDate() < dd)) age--;
  return age >= 0 && age < 150 ? age : null;
}
