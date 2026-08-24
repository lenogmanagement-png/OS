import {
  pgTable,
  serial,
  integer,
  text,
  date,
  boolean,
  jsonb,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * OEBT — Operational Excellence & Business Transformation. A top-level module
 * alongside Contract Management, holding three registers:
 *
 *  - the Process Improvement Action Plan,
 *  - the CAPA register (LENOG-ISO-OPN-F06 log + the two-page CAPA report), and
 *  - the Client Feedback Action Tracker.
 *
 * They share a module key and a menu, not a table: they are unrelated records
 * that happen to belong to the same department.
 */

// ── Process Improvement Action Plan ───────────────────────────────────────

export const IMPROVEMENT_STATUSES = [
  "Not Started",
  "In Progress",
  "Completed",
  "On Hold",
  "Cancelled",
] as const;
export type ImprovementStatus = (typeof IMPROVEMENT_STATUSES)[number];

/**
 * One improvement initiative. The process name is what the register calls a
 * "project": the S-curve is filtered by it, and several plans may share one.
 *
 * Progress is deliberately *not* a column here. Every update is a row in
 * `oebt_improvement_progress`, so the previous figure is archived rather than
 * overwritten and the curve can be drawn from history. The current percentage
 * is the newest of those rows, derived on read.
 */
export const oebtImprovementPlansTable = pgTable("oebt_improvement_plans", {
  id: serial("id").primaryKey(),

  /**
   * Who registered the plan, captured from the session at creation and never
   * editable — this is the "auto by user" field. The name is stored as text
   * rather than only as an id because it is a record of who registered it at
   * the time; renaming or deleting that account must not rewrite history.
   * `registeredById` is a plain integer with no FK, the same convention
   * `users.approvedBy` follows.
   */
  registeredBy: text("registered_by").notNull(),
  registeredById: integer("registered_by_id"),

  department: text("department").notNull(),

  /** "Name of process" — the project the S-curve groups and filters by. */
  processName: text("process_name").notNull(),
  /** "Specific Process" — the part of that process being improved. */
  specificProcess: text("specific_process").notNull(),

  recommendation: text("recommendation").notNull(),
  status: text("status").notNull().default("Not Started"),
  remark: text("remark"),

  /**
   * The planned baseline. Planned percentage at any date is interpolated
   * between these two — 0% at the start, 100% at the target — which is what
   * the S-curve draws its planned line from, and what pre-fills the planned
   * figure when a progress update is logged.
   */
  startDate: date("start_date").notNull(),
  targetDate: date("target_date").notNull(),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/**
 * The progress history — append-only. An update never edits the row before
 * it, so "the previous progress is archived" is a property of the table
 * rather than of the code that writes to it, and the monthly percentages the
 * S-curve plots can always be recomputed from what is stored.
 */
export const oebtImprovementProgressTable = pgTable(
  "oebt_improvement_progress",
  {
    id: serial("id").primaryKey(),
    planId: integer("plan_id")
      .notNull()
      .references(() => oebtImprovementPlansTable.id, { onDelete: "cascade" }),

    /** The date this progress is reported *for*, not when it was typed. */
    progressDate: date("progress_date").notNull(),
    actualPercent: integer("actual_percent").notNull(),
    /**
     * The baseline figure for that date. Pre-filled from the plan's start and
     * target dates but stored per update, so re-scheduling a plan later
     * cannot silently redraw a planned line that was already reported.
     */
    plannedPercent: integer("planned_percent").notNull(),
    note: text("note"),

    recordedBy: text("recorded_by").notNull(),
    recordedById: integer("recorded_by_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

/**
 * Photographs of the process — the "upload place". JPG and PNG only, which
 * the route enforces on both the mimetype and the extension. Files go to disk
 * under the artifact root like every other upload in the app; the row is the
 * index.
 */
export const oebtImprovementImagesTable = pgTable("oebt_improvement_images", {
  id: serial("id").primaryKey(),
  planId: integer("plan_id")
    .notNull()
    .references(() => oebtImprovementPlansTable.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  originalName: text("original_name").notNull(),
  mimeType: text("mime_type").notNull(),
  fileSize: integer("file_size").notNull(),
  uploadedBy: text("uploaded_by"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ── CAPA ──────────────────────────────────────────────────────────────────

export const CAPA_STATUSES = ["Open", "Closed"] as const;
export type CapaStatus = (typeof CAPA_STATUSES)[number];

/**
 * A row of the CAPA log (LENOG-ISO-OPN-F06) *and* the body of the two-page
 * Corrective and Preventive Report it belongs to — one record, because the
 * log is an index of the reports rather than a separate register.
 *
 * The first nine columns are the log; everything after them is the report.
 * Report fields are nullable: a CAPA is often logged when it is raised and
 * written up afterwards, and a half-filled report must still be listed.
 */
export const oebtCapaReportsTable = pgTable(
  "oebt_capa_reports",
  {
    id: serial("id").primaryKey(),

    /**
     * "001" as printed on the report and in the log. Allocated at creation
     * from the running number below and then fixed — it identifies the issued
     * document. Numbering is continuous rather than restarting each year,
     * which is how the existing log runs (001/2024 through 008/2025).
     */
    capaNo: text("capa_no").notNull(),
    runningNumber: integer("running_number").notNull(),

    dateIssued: date("date_issued").notNull(),
    /** Log column "Type*" — Miscommunication, Data Entry, Attitude, … */
    capaType: text("capa_type").notNull(),
    issuedBy: text("issued_by").notNull(),
    issuedTo: text("issued_to").notNull(),
    nonconformityDescription: text("nonconformity_description").notNull(),
    status: text("status").notNull().default("Open"),
    dateClosed: date("date_closed"),

    // ── Report page 1 ────────────────────────────────────────────────────
    sourceOfProblem: text("source_of_problem"),
    /** The report's own "Date" cell, which need not be the date issued. */
    reportDate: date("report_date"),
    problemDescription: text("problem_description"),
    impactDepartment: text("impact_department"),
    errorDetectedBy: text("error_detected_by"),
    /** Newline-separated; the report prints them as a numbered list. */
    clientPicNames: text("client_pic_names"),
    dateOfOccurrence: date("date_of_occurrence"),
    problemIdentifiedBy: text("problem_identified_by"),
    eventTitle: text("event_title"),
    eventType: text("event_type"),
    impactsForClient: text("impacts_for_client"),
    impactsForLenog: text("impacts_for_lenog"),
    teamTenureCapacity: text("team_tenure_capacity"),
    executiveSummary: text("executive_summary"),

    /**
     * Issue Summary. Control failures are "Title: explanation" per line so
     * the report can bold the title, matching the source; root causes are one
     * per line.
     */
    controlFailures: text("control_failures"),
    rootCause: text("root_cause"),

    // ── Report page 2 ────────────────────────────────────────────────────
    correctiveActions: jsonb("corrective_actions").$type<
      Array<{ action: string; byWhom: string; byDate: string }>
    >(),
    preventiveRequired: boolean("preventive_required").notNull().default(false),
    /**
     * Preventive actions carry the SMART breakdown the template sets out
     * inside each cell. Kept as one JSON column rather than five text columns
     * per action because the count varies per report.
     */
    preventiveActions: jsonb("preventive_actions").$type<
      Array<{
        action: string;
        specific: string;
        measurable: string;
        achievable: string;
        relevant: string;
        timeBound: string;
        byWhom: string;
        byDate: string;
      }>
    >(),

    closureRemarks: text("closure_remarks"),
    /** The bullet list under the closure remark, one per line. */
    closureBullets: text("closure_bullets"),

    approvedByName: text("approved_by_name"),
    approvedByTitle: text("approved_by_title"),
    approvedDate: date("approved_date"),
    approverComments: text("approver_comments"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    // The backstop against two reports claiming one number, the same way the
    // offer letter register guards its reference.
    oneRunningNumber: unique().on(table.runningNumber),
  }),
);

// ── Insert schemas ────────────────────────────────────────────────────────

const trimmed = (label: string) => z.string().trim().min(1, `${label} is required`);

export const insertOebtImprovementPlanSchema = createInsertSchema(
  oebtImprovementPlansTable,
)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    // registeredBy is taken from the session by the route, never from the
    // client, so it is not required in the body.
    registeredBy: z.string().trim().optional(),
    registeredById: z.number().int().nullable().optional(),
    department: trimmed("Department"),
    processName: trimmed("Name of process"),
    specificProcess: trimmed("Specific process"),
    recommendation: trimmed("Recommendation"),
    status: z.enum(IMPROVEMENT_STATUSES),
    remark: z.string().nullable().optional(),
  })
  .refine((v) => v.targetDate >= v.startDate, {
    path: ["targetDate"],
    message: "Target date cannot be before the start date",
  });

const percent = z
  .union([z.string(), z.number()])
  .transform((v) => Number(v))
  .refine((v) => Number.isFinite(v) && v >= 0 && v <= 100, {
    message: "Percentage must be between 0 and 100",
  });

export const insertOebtImprovementProgressSchema = createInsertSchema(
  oebtImprovementProgressTable,
)
  .omit({ id: true, createdAt: true })
  .extend({
    recordedBy: z.string().trim().optional(),
    recordedById: z.number().int().nullable().optional(),
    actualPercent: percent,
    plannedPercent: percent,
    note: z.string().nullable().optional(),
  });

export const insertOebtCapaReportSchema = createInsertSchema(oebtCapaReportsTable)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    capaNo: z.string().trim().optional(),
    runningNumber: z.number().int().optional(),
    capaType: trimmed("Type"),
    issuedBy: trimmed("Issued by"),
    issuedTo: trimmed("Issued to"),
    nonconformityDescription: trimmed("Nonconformity description"),
    status: z.enum(CAPA_STATUSES),
    dateClosed: z.string().nullable().optional(),
    correctiveActions: z
      .array(
        z.object({
          action: z.string(),
          byWhom: z.string(),
          byDate: z.string(),
        }),
      )
      .nullable()
      .optional(),
    preventiveActions: z
      .array(
        z.object({
          action: z.string(),
          specific: z.string(),
          measurable: z.string(),
          achievable: z.string(),
          relevant: z.string(),
          timeBound: z.string(),
          byWhom: z.string(),
          byDate: z.string(),
        }),
      )
      .nullable()
      .optional(),
  })
  .refine((v) => v.status !== "Closed" || !!v.dateClosed, {
    path: ["dateClosed"],
    message: "A closed CAPA needs the date it was closed",
  });

export type OebtImprovementPlan = typeof oebtImprovementPlansTable.$inferSelect;
export type OebtImprovementProgress =
  typeof oebtImprovementProgressTable.$inferSelect;
export type OebtImprovementImage = typeof oebtImprovementImagesTable.$inferSelect;
export type OebtCapaReport = typeof oebtCapaReportsTable.$inferSelect;

/** "001" — the CAPA number as printed on the log and the report. */
export function capaNoFor(runningNumber: number): string {
  return String(runningNumber).padStart(3, "0");
}

/**
 * The planned percentage at `onDate` for a plan running from `startDate` to
 * `targetDate`: 0% before it starts, 100% from the target on, linear in
 * between. Shared by the server and the client so the baseline the form
 * pre-fills is the one the curve draws.
 */
export function plannedPercentAt(
  startDate: string,
  targetDate: string,
  onDate: string,
): number {
  const start = Date.parse(`${startDate}T00:00:00`);
  const target = Date.parse(`${targetDate}T00:00:00`);
  const on = Date.parse(`${onDate}T00:00:00`);
  if (!Number.isFinite(start) || !Number.isFinite(target) || !Number.isFinite(on)) {
    return 0;
  }
  if (on <= start) return 0;
  if (on >= target || target <= start) return 100;
  return Math.round(((on - start) / (target - start)) * 100);
}

// ── Client Feedback Action Tracker ────────────────────────────────────────

/**
 * The two service lines the tracker is split into. They are one table and one
 * page, told apart by this column, for the same reason the offer-letter
 * register is: the columns are identical and every rollup ("how many are
 * overdue") wants to be able to ask across both.
 */
export const CLIENT_FEEDBACK_SERVICES = ["manpower_supply", "other"] as const;
export type ClientFeedbackService = (typeof CLIENT_FEEDBACK_SERVICES)[number];

export const CLIENT_FEEDBACK_STATUSES = [
  "Open",
  "In Progress",
  "Pending Client",
  "Closed",
  "Cancelled",
] as const;
export type ClientFeedbackStatus = (typeof CLIENT_FEEDBACK_STATUSES)[number];

/**
 * One piece of client feedback and what was done about it.
 *
 * `previousStatus` is written by the route, never by the client: on a PATCH
 * that changes the status it is set to the status the row was carrying. It is
 * therefore always "what this was before the current value", which is the
 * question the column exists to answer — a form field would let it say
 * something else. Only the immediately preceding status is kept; a full audit
 * trail belongs in the activity log, not in a column of the register.
 *
 * "Overdue" is deliberately not a column. It is `dueDate` in the past with
 * the item still open, which is a function of today — the same reasoning that
 * keeps open-action-item `overdue` and HSE `pimsValidity` out of the schema.
 */
export const oebtClientFeedbackTable = pgTable("oebt_client_feedback", {
  id: serial("id").primaryKey(),

  /** One of CLIENT_FEEDBACK_SERVICES — which of the two registers this is in. */
  serviceType: text("service_type").notNull(),

  dateRecorded: date("date_recorded").notNull(),
  feedback: text("feedback").notNull(),
  actionTaken: text("action_taken"),
  owner: text("owner"),
  dueDate: date("due_date"),
  status: text("status").notNull().default("Open"),
  previousStatus: text("previous_status"),
  remark: text("remark"),

  /**
   * The client's 0–10 "how likely are you to recommend us" answer, or null
   * when the feedback was given without one — most feedback is. Stored as the
   * raw score rather than as a band: the band is a function of the score
   * (`npsBandFor`), and Net Promoter Score itself is a property of a *set* of
   * responses, never of a single row, so there is nothing per-row to store.
   */
  npsScore: integer("nps_score"),

  /**
   * What the feedback is about — "Response Time", "Documentation", … One
   * record can carry several, so this is an array rather than a column: the
   * themes breakdown counts a row once per theme it names. Free text on
   * purpose, with the existing values offered as suggestions; the register is
   * young and a fixed taxonomy now would be a guess.
   */
  keyThemes: jsonb("key_themes").$type<string[]>(),

  /** The measurable outcome this feedback is meant to drive toward. */
  improvementTarget: text("improvement_target"),
  /** Date that target is aimed at, when one has been committed to. */
  targetDate: date("target_date"),

  /**
   * Captured from the session at creation and never editable, the same
   * convention `oebt_improvement_plans.registeredBy` follows: the name is
   * stored as text because it records who logged it at the time, and
   * `recordedById` is a plain integer with no FK.
   */
  recordedBy: text("recorded_by"),
  recordedById: integer("recorded_by_id"),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertOebtClientFeedbackSchema = createInsertSchema(
  oebtClientFeedbackTable,
)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    serviceType: z.enum(CLIENT_FEEDBACK_SERVICES),
    dateRecorded: z.string().min(1, "Date recorded is required"),
    feedback: trimmed("Client's feedback"),
    actionTaken: z.string().nullable().optional(),
    owner: z.string().nullable().optional(),
    dueDate: z.string().nullable().optional(),
    status: z.enum(CLIENT_FEEDBACK_STATUSES),
    // Server-derived on every write — accepted so a PATCH echoing the whole
    // record still validates, then discarded by the route.
    previousStatus: z.string().nullable().optional(),
    remark: z.string().nullable().optional(),
    npsScore: z
      .union([z.number(), z.string()])
      // The form sends "" for "no score given"; that is null, not 0 — 0 is a
      // detractor's answer and would drag the score down for a client who
      // never answered at all.
      .nullable()
      .optional()
      .transform((v) =>
        v === null || v === undefined || v === "" ? null : Number(v),
      )
      .refine(
        (v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 10),
        { message: "Net promoter score must be a whole number from 0 to 10" },
      ),
    keyThemes: z
      .array(z.string().trim().min(1))
      .nullable()
      .optional()
      .transform((v) => (v == null ? null : [...new Set(v)])),
    improvementTarget: z.string().nullable().optional(),
    targetDate: z.string().nullable().optional(),
    recordedBy: z.string().trim().nullable().optional(),
    recordedById: z.number().int().nullable().optional(),
  })
  .refine((v) => !v.dueDate || v.dueDate >= v.dateRecorded, {
    path: ["dueDate"],
    message: "Due date cannot be before the date recorded",
  });

export type OebtClientFeedback = typeof oebtClientFeedbackTable.$inferSelect;

/** The service line's name as the menu and the page heading print it. */
export const CLIENT_FEEDBACK_SERVICE_LABELS: Record<
  ClientFeedbackService,
  string
> = {
  manpower_supply: "Manpower Supply Services",
  other: "Other Services",
};

/**
 * An item is overdue when its due date has passed and it is still being
 * worked. Closed and Cancelled rows are finished, however late they were.
 * Shared so the card count and the row tint cannot disagree.
 */
export function isClientFeedbackOverdue(
  row: { dueDate: string | null; status: string },
  today: string,
): boolean {
  if (!row.dueDate) return false;
  if (row.status === "Closed" || row.status === "Cancelled") return false;
  return row.dueDate < today;
}

/**
 * Which side of the Net Promoter question a score falls on. The 9–10 /
 * 7–8 / 0–6 split is the standard one, and the table stores the raw score
 * precisely so this stays one definition rather than a stored band that
 * could be written by hand.
 */
export function npsBandFor(
  score: number | null | undefined,
): "promoter" | "passive" | "detractor" | null {
  if (score == null) return null;
  if (score >= 9) return "promoter";
  if (score >= 7) return "passive";
  return "detractor";
}

export interface NpsSummary {
  /** Rows that actually carried a score — the denominator. */
  responses: number;
  promoters: number;
  passives: number;
  detractors: number;
  /** %promoters − %detractors, −100..100, or null with no responses. */
  score: number | null;
  /** Mean raw score, for the tooltip. Null with no responses. */
  average: number | null;
}

/**
 * Net Promoter Score over a set of feedback rows.
 *
 * Percentage of promoters minus percentage of detractors, rounded — passives
 * count toward the denominator and nothing else, which is what makes the
 * measure what it is. Rows with no score are excluded entirely rather than
 * treated as neutral: an unanswered survey is not a passive response.
 */
export function npsSummaryFor(
  rows: Array<{ npsScore: number | null }>,
): NpsSummary {
  let promoters = 0;
  let passives = 0;
  let detractors = 0;
  let total = 0;
  for (const row of rows) {
    const band = npsBandFor(row.npsScore);
    if (!band) continue;
    total += row.npsScore as number;
    if (band === "promoter") promoters++;
    else if (band === "passive") passives++;
    else detractors++;
  }
  const responses = promoters + passives + detractors;
  return {
    responses,
    promoters,
    passives,
    detractors,
    score: responses
      ? Math.round(((promoters - detractors) / responses) * 100)
      : null,
    average: responses ? Math.round((total / responses) * 10) / 10 : null,
  };
}

/**
 * How often each theme appears, most frequent first. A record naming three
 * themes counts once against each — the breakdown answers "what do clients
 * raise", so the totals are expected to exceed the row count.
 */
export function keyThemeCounts(
  rows: Array<{ keyThemes: string[] | null }>,
): Array<{ theme: string; count: number }> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const theme of row.keyThemes ?? []) {
      const name = theme.trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([theme, count]) => ({ theme, count }))
    .sort((a, b) => b.count - a.count || a.theme.localeCompare(b.theme));
}
