import {
  pgTable,
  text,
  serial,
  integer,
  boolean,
  date,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { hseLocationsTable } from "./hseReference";

// This is a documentation record, transcribed from a physical UAUC form
// into the system by whichever HSE user has it in hand. No submitter
// restriction beyond HSE module access itself, and no linkage to the
// hse_manpower registry — company/reporter are free text.
//
// status: "open" | "closed" — closing sets dateReportClosed.
//
// classification: "unsafe_act" | "unsafe_condition" | "safe_act" — the
// three-way split the UAUC Summary dashboard's classification donut and
// KPI tiles are built on. checklistCategory (PPE, Housekeeping,
// Ergonomics, etc.) drives the "Top Checklist Categories" chart. Both
// added after the fact; existing rows will have neither set until
// backfilled, which the dashboard should treat as "uncategorized" rather
// than erroring.
export const uaucReportsTable = pgTable("uauc_reports", {
  id: serial("id").primaryKey(),

  observationDate: date("observation_date").notNull(),
  company: text("company").notNull(),
  reporter: text("reporter").notNull(),
  activityDuringObservation: text("activity_during_observation").notNull(),
  location: text("location").notNull(),
  observation: text("observation").notNull(), // description of the unsafe act / unsafe condition itself

  classification: text("classification"), // "unsafe_act" | "unsafe_condition" | "safe_act"
  checklistCategory: text("checklist_category"),

  stopWork: boolean("stop_work").notNull().default(false),
  correctiveActionImmediate: text("corrective_action_immediate"),

  status: text("status").notNull().default("open"), // "open" | "closed"
  dateReportClosed: date("date_report_closed"),

  /**

   * Site this record belongs to. Nullable and additive: the free-text

   * location column beside it (where there is one) keeps working untouched,

   * so existing rows behave exactly as before and can be matched to a site

   * over time. Reads should prefer the joined location where this is set.

   */

  locationId: integer("location_id").references(() => hseLocationsTable.id, {

    onDelete: "set null",

  }),


  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const UAUC_CLASSIFICATIONS = [
  "unsafe_act",
  "unsafe_condition",
  "safe_act",
] as const;
export const UAUC_CHECKLIST_CATEGORIES = [
  "PPE",
  "Workplace / Layout",
  "Good Observation",
  "Good Attitude",
  "Unsafe Behaviour",
  "Attitude",
  "Ergonomics",
  "Housekeeping",
  "Equipment & Tool",
  "Chemical Management",
] as const;

export const insertUaucReportSchema = createInsertSchema(uaucReportsTable)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    status: z.enum(["open", "closed"]),
    classification: z.enum(UAUC_CLASSIFICATIONS).optional().nullable(),
    checklistCategory: z.string().optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.status === "closed" && !val.dateReportClosed) {
      ctx.addIssue({
        code: "custom",
        path: ["dateReportClosed"],
        message: "Date report closed is required when status is closed",
      });
    }
  });

export type InsertUaucReport = z.infer<typeof insertUaucReportSchema>;
export type UaucReport = typeof uaucReportsTable.$inferSelect;
