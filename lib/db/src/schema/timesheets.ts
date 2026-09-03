import { pgTable, serial, text, integer, numeric, timestamp, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * One worker's cost on an MCS, as the sheet's cost calculator worked it out.
 *
 * The inputs are kept alongside the answer on purpose. A rate, a Sunday
 * multiplier or the hours in a working day can all change later, and a stored
 * total with no record of what produced it cannot be checked against anything.
 * These are the numbers that were used, not the ones that would be used today.
 */
export type McsCostLine = {
  workerName: string;
  position: string | null;
  /** The normal hourly rate the calculator was given. */
  hourlyRate: number;
  /** Hours in a full working day — 8 unless someone changed it. */
  hoursPerDay: number;
  otMultiplier: number;
  sunPhMultiplier: number;
  /** The four figures taken from the sheet itself. */
  workingDays: number;
  normalHours: number;
  otHours: number;
  sunPhHours: number;
  total: number;
};

export type McsCostEstimate = {
  lines: McsCostLine[];
  total: number;
  /** When the figures were last worked out, ISO 8601. */
  savedAt: string;
};

/**
 * A superseded cost estimate, kept when someone revises an accepted one.
 *
 * Same shape and same reasoning as `contracts.invoiceRevisionHistory`: the
 * archived total and lines are what was accepted at the time, and are never
 * recomputed on read.
 */
export type McsCostRevision = {
  revision: number;
  reason: string;
  revisedByUserId: number | null;
  revisedByName: string | null;
  revisedAt: string;
  total: number;
  lines: McsCostLine[];
};

export const mcsSheets = pgTable("mcs_sheets", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id"),
  month: integer("month").notNull(),
  year: integer("year").notNull(),
  // Flexible date range (YYYY-MM-DD). When set, they override the fixed 15th–14th period.
  dateFrom: text("date_from"),
  dateTo: text("date_to"),
  title: text("title"),

  // "Prepared By" signature on the printed sheet. Set when someone presses
  // Sign in the MCS editor; the image itself is never copied here — it is
  // fetched live from /api/signatures/user/:id/file, so replacing your
  // signature on your profile updates every sheet you have signed.
  //
  // Name and position ARE snapshotted, deliberately: they are what the
  // person held when they signed, and a later job-title change must not
  // silently rewrite an already-signed document. Plain integer with no
  // foreign key, matching users.approvedBy — deleting an account should not
  // cascade into signed sheets.
  preparedByUserId: integer("prepared_by_user_id"),
  preparedByName: text("prepared_by_name"),
  preparedByPosition: text("prepared_by_position"),
  preparedBySignedAt: timestamp("prepared_by_signed_at", {
    withTimezone: true,
  }),

  // ── Cost estimate ──────────────────────────────────────────────────────
  // What this sheet's manpower costs, priced from an hourly rate rather than
  // from the Schedule of Rates. Offered only on a Daily Manpower SRF that is
  // not a Support Services SoR — everywhere else cost comes from somewhere
  // else, and a second answer to the same question is worse than none.
  //
  // Accepting it is what makes it real: the invoice line items are rebuilt
  // from these figures, and the estimate locks. Changing it after that needs a
  // revision, with a reason, appended to costRevisionHistory below.
  costEstimate: jsonb("cost_estimate").$type<McsCostEstimate | null>(),
  costAcceptedAt: timestamp("cost_accepted_at", { withTimezone: true }),
  costAcceptedByUserId: integer("cost_accepted_by_user_id"),
  /** Copied, not joined — the record must still name someone after they leave. */
  costAcceptedByName: text("cost_accepted_by_name"),
  /** The revision the estimate is on now. R0 is the first acceptance. */
  costRevision: integer("cost_revision").notNull().default(0),
  costRevisionHistory: jsonb("cost_revision_history").$type<
    McsCostRevision[] | null
  >(),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const mcsSheetsInsertSchema = createInsertSchema(mcsSheets).omit({ id: true, createdAt: true, updatedAt: true });
export type McsSheet = typeof mcsSheets.$inferSelect;
export type InsertMcsSheet = z.infer<typeof mcsSheetsInsertSchema>;

export const timesheetEntries = pgTable("timesheet_entries", {
  id: serial("id").primaryKey(),
  mcsSheetId: integer("mcs_sheet_id").notNull(),
  workerName: text("worker_name").notNull(),
  position: text("position"),
  // Manual SoR line-item mapping for claim computation (null = fuzzy-match position)
  sorItemId: integer("sor_item_id"),
  // Which slot on the printed sheet this worker sits in (0-based, six
  // slots per page). Stored so the sheet comes back exactly as it was
  // plotted: rows keep their positions, and a gap someone deliberately
  // left between two workers stays a gap. Nullable because rows saved
  // before this existed have no slot of their own — those simply fill the
  // first free positions, in id order, which is what always happened.
  rowIndex: integer("row_index"),
  month: integer("month").notNull(),
  year: integer("year").notNull(),
  day1Normal: numeric("day1_normal", { precision: 5, scale: 2 }),
  day1Ot: numeric("day1_ot", { precision: 5, scale: 2 }),
  day1SunPh: numeric("day1_sun_ph", { precision: 5, scale: 2 }),
  day2Normal: numeric("day2_normal", { precision: 5, scale: 2 }),
  day2Ot: numeric("day2_ot", { precision: 5, scale: 2 }),
  day2SunPh: numeric("day2_sun_ph", { precision: 5, scale: 2 }),
  day3Normal: numeric("day3_normal", { precision: 5, scale: 2 }),
  day3Ot: numeric("day3_ot", { precision: 5, scale: 2 }),
  day3SunPh: numeric("day3_sun_ph", { precision: 5, scale: 2 }),
  day4Normal: numeric("day4_normal", { precision: 5, scale: 2 }),
  day4Ot: numeric("day4_ot", { precision: 5, scale: 2 }),
  day4SunPh: numeric("day4_sun_ph", { precision: 5, scale: 2 }),
  day5Normal: numeric("day5_normal", { precision: 5, scale: 2 }),
  day5Ot: numeric("day5_ot", { precision: 5, scale: 2 }),
  day5SunPh: numeric("day5_sun_ph", { precision: 5, scale: 2 }),
  day6Normal: numeric("day6_normal", { precision: 5, scale: 2 }),
  day6Ot: numeric("day6_ot", { precision: 5, scale: 2 }),
  day6SunPh: numeric("day6_sun_ph", { precision: 5, scale: 2 }),
  day7Normal: numeric("day7_normal", { precision: 5, scale: 2 }),
  day7Ot: numeric("day7_ot", { precision: 5, scale: 2 }),
  day7SunPh: numeric("day7_sun_ph", { precision: 5, scale: 2 }),
  day8Normal: numeric("day8_normal", { precision: 5, scale: 2 }),
  day8Ot: numeric("day8_ot", { precision: 5, scale: 2 }),
  day8SunPh: numeric("day8_sun_ph", { precision: 5, scale: 2 }),
  day9Normal: numeric("day9_normal", { precision: 5, scale: 2 }),
  day9Ot: numeric("day9_ot", { precision: 5, scale: 2 }),
  day9SunPh: numeric("day9_sun_ph", { precision: 5, scale: 2 }),
  day10Normal: numeric("day10_normal", { precision: 5, scale: 2 }),
  day10Ot: numeric("day10_ot", { precision: 5, scale: 2 }),
  day10SunPh: numeric("day10_sun_ph", { precision: 5, scale: 2 }),
  day11Normal: numeric("day11_normal", { precision: 5, scale: 2 }),
  day11Ot: numeric("day11_ot", { precision: 5, scale: 2 }),
  day11SunPh: numeric("day11_sun_ph", { precision: 5, scale: 2 }),
  day12Normal: numeric("day12_normal", { precision: 5, scale: 2 }),
  day12Ot: numeric("day12_ot", { precision: 5, scale: 2 }),
  day12SunPh: numeric("day12_sun_ph", { precision: 5, scale: 2 }),
  day13Normal: numeric("day13_normal", { precision: 5, scale: 2 }),
  day13Ot: numeric("day13_ot", { precision: 5, scale: 2 }),
  day13SunPh: numeric("day13_sun_ph", { precision: 5, scale: 2 }),
  day14Normal: numeric("day14_normal", { precision: 5, scale: 2 }),
  day14Ot: numeric("day14_ot", { precision: 5, scale: 2 }),
  day14SunPh: numeric("day14_sun_ph", { precision: 5, scale: 2 }),
  day15Normal: numeric("day15_normal", { precision: 5, scale: 2 }),
  day15Ot: numeric("day15_ot", { precision: 5, scale: 2 }),
  day15SunPh: numeric("day15_sun_ph", { precision: 5, scale: 2 }),
  day16Normal: numeric("day16_normal", { precision: 5, scale: 2 }),
  day16Ot: numeric("day16_ot", { precision: 5, scale: 2 }),
  day16SunPh: numeric("day16_sun_ph", { precision: 5, scale: 2 }),
  day17Normal: numeric("day17_normal", { precision: 5, scale: 2 }),
  day17Ot: numeric("day17_ot", { precision: 5, scale: 2 }),
  day17SunPh: numeric("day17_sun_ph", { precision: 5, scale: 2 }),
  day18Normal: numeric("day18_normal", { precision: 5, scale: 2 }),
  day18Ot: numeric("day18_ot", { precision: 5, scale: 2 }),
  day18SunPh: numeric("day18_sun_ph", { precision: 5, scale: 2 }),
  day19Normal: numeric("day19_normal", { precision: 5, scale: 2 }),
  day19Ot: numeric("day19_ot", { precision: 5, scale: 2 }),
  day19SunPh: numeric("day19_sun_ph", { precision: 5, scale: 2 }),
  day20Normal: numeric("day20_normal", { precision: 5, scale: 2 }),
  day20Ot: numeric("day20_ot", { precision: 5, scale: 2 }),
  day20SunPh: numeric("day20_sun_ph", { precision: 5, scale: 2 }),
  day21Normal: numeric("day21_normal", { precision: 5, scale: 2 }),
  day21Ot: numeric("day21_ot", { precision: 5, scale: 2 }),
  day21SunPh: numeric("day21_sun_ph", { precision: 5, scale: 2 }),
  day22Normal: numeric("day22_normal", { precision: 5, scale: 2 }),
  day22Ot: numeric("day22_ot", { precision: 5, scale: 2 }),
  day22SunPh: numeric("day22_sun_ph", { precision: 5, scale: 2 }),
  day23Normal: numeric("day23_normal", { precision: 5, scale: 2 }),
  day23Ot: numeric("day23_ot", { precision: 5, scale: 2 }),
  day23SunPh: numeric("day23_sun_ph", { precision: 5, scale: 2 }),
  day24Normal: numeric("day24_normal", { precision: 5, scale: 2 }),
  day24Ot: numeric("day24_ot", { precision: 5, scale: 2 }),
  day24SunPh: numeric("day24_sun_ph", { precision: 5, scale: 2 }),
  day25Normal: numeric("day25_normal", { precision: 5, scale: 2 }),
  day25Ot: numeric("day25_ot", { precision: 5, scale: 2 }),
  day25SunPh: numeric("day25_sun_ph", { precision: 5, scale: 2 }),
  day26Normal: numeric("day26_normal", { precision: 5, scale: 2 }),
  day26Ot: numeric("day26_ot", { precision: 5, scale: 2 }),
  day26SunPh: numeric("day26_sun_ph", { precision: 5, scale: 2 }),
  day27Normal: numeric("day27_normal", { precision: 5, scale: 2 }),
  day27Ot: numeric("day27_ot", { precision: 5, scale: 2 }),
  day27SunPh: numeric("day27_sun_ph", { precision: 5, scale: 2 }),
  day28Normal: numeric("day28_normal", { precision: 5, scale: 2 }),
  day28Ot: numeric("day28_ot", { precision: 5, scale: 2 }),
  day28SunPh: numeric("day28_sun_ph", { precision: 5, scale: 2 }),
  day29Normal: numeric("day29_normal", { precision: 5, scale: 2 }),
  day29Ot: numeric("day29_ot", { precision: 5, scale: 2 }),
  day29SunPh: numeric("day29_sun_ph", { precision: 5, scale: 2 }),
  day30Normal: numeric("day30_normal", { precision: 5, scale: 2 }),
  day30Ot: numeric("day30_ot", { precision: 5, scale: 2 }),
  day30SunPh: numeric("day30_sun_ph", { precision: 5, scale: 2 }),
  day31Normal: numeric("day31_normal", { precision: 5, scale: 2 }),
  day31Ot: numeric("day31_ot", { precision: 5, scale: 2 }),
  day31SunPh: numeric("day31_sun_ph", { precision: 5, scale: 2 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const timesheetEntriesInsertSchema = createInsertSchema(timesheetEntries).omit({ id: true, createdAt: true, updatedAt: true });
export type TimesheetEntry = typeof timesheetEntries.$inferSelect;
export type InsertTimesheetEntry = z.infer<typeof timesheetEntriesInsertSchema>;
