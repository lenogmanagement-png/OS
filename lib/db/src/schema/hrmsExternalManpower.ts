import {
  pgTable,
  serial,
  integer,
  bigint,
  text,
  numeric,
  jsonb,
  timestamp,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * HRMS's External Manpower Database, as HRMS last sent it — one row per HRMS
 * person, keyed by HRMS's own id. Written only by the sync in
 * artifacts/api-server/src/lib/hrmsSync.ts (signed pushes from HRMS, and the
 * periodic pull of HRMS's full snapshot); nothing in ODOS edits it.
 *
 * A table of its own because an HRMS person is not an ODOS `manpower` row.
 * A `manpower` row is one worker's placement on one contract — the same
 * person on two contracts is two rows, and a person HRMS knows who is on no
 * contract yet has no row at all, since `manpower.contract_id` is NOT NULL.
 * So HRMS's record lands here verbatim, and `manpower.hrms_id` links each
 * placement to the person it belongs to.
 *
 * `seq` is HRMS's ordering key: an upsert or delete is applied only when its
 * seq is above the stored one, which makes retries, out-of-order delivery and
 * push/pull overlap safe. A delete therefore keeps the row as a tombstone
 * (`deleted_at` set, seq kept) — dropping it would let an older upsert that
 * arrives late bring the person back.
 *
 * Every field but the key and seq is nullable: a tombstone for a person ODOS
 * never received has nothing else to hold.
 */
export const hrmsExternalManpowerTable = pgTable("hrms_external_manpower", {
  id: serial("id").primaryKey(),
  hrmsId: integer("hrms_id").notNull().unique(),
  seq: bigint("seq", { mode: "number" }).notNull(),

  name: text("name"),
  /** HRMS's project / location register. ODOS has none, so the name is kept as sent. */
  attachedToHrmsId: integer("attached_to_hrms_id"),
  attachedToName: text("attached_to_name"),
  contractPic: text("contract_pic"),
  contractTerm: text("contract_term"), // "CTR" | "Freelance" | "Others"
  icNumber: text("ic_number"), // free text — may be a passport number
  /** As HRMS sent it. ODOS still derives a placement's age from its IC on read. */
  age: integer("age"),
  phone: text("phone"),
  position: text("position"),
  level: text("level"), // "Executive" | "Non Executive"
  basicSalary: numeric("basic_salary", { precision: 18, scale: 2 }),
  /** Employer contributions as typed in HRMS — not ODOS's calculated statutory figures. */
  basicEpf: numeric("basic_epf", { precision: 18, scale: 2 }),
  basicSocso: numeric("basic_socso", { precision: 18, scale: 2 }),
  basicEis: numeric("basic_eis", { precision: 18, scale: 2 }),
  otherAllowances: numeric("other_allowances", { precision: 18, scale: 2 }),
  contractStartDate: text("contract_start_date"), // YYYY-MM-DD, as on `manpower`
  contractEndDate: text("contract_end_date"),
  remark: text("remark"),
  /**
   * The ODOS placements this person was imported from (the one-time copy into
   * HRMS), echoed back by HRMS on every record. Empty for people created in
   * HRMS. Links by these ids are exact; everyone else links by IC.
   */
  odosManpowerIds: jsonb("odos_manpower_ids")
    .$type<number[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  hrmsUpdatedAt: timestamp("hrms_updated_at", { withTimezone: true }),

  /**
   * The person's termination in HRMS (added 2026-12-14): last working day
   * (YYYY-MM-DD) and reason code, both null while they are employed. The
   * sync turns the date into `manpower.inactive_from` on their placements.
   */
  lastWorkingDay: text("last_working_day"),
  terminationReason: text("termination_reason"),
  /**
   * The start of the person's current engagement when HRMS rehired them
   * after a termination. Placements whose inactive date falls on or before
   * it belong to the earlier engagement: they stay Inactive and stop
   * following HRMS. Null for someone never rehired.
   */
  rehiredOn: text("rehired_on"),

  /** Set when HRMS deleted the person. */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  receivedAt: timestamp("received_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type HrmsExternalManpower = typeof hrmsExternalManpowerTable.$inferSelect;
