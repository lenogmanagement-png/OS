import { pgTable, serial, integer, text, date, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { hseLocationsTable } from "./hseReference";

// Planned inspections of work activity on an actual ongoing contract —
// distinct from UAUC, which logs unplanned, random events. contractId
// references the real contracts table, same pattern as safe_manhours.
//
// type: "audit" | "routine" — which the Audit and Inspection dashboard
// distinguishes in its report table. Added after the fact; existing
// rows default to "routine" since that's the more common case, not
// because it's necessarily correct for any specific past record.
//
// result: "pass" | "fail". On fail, corrective action, preventive
// action, and both due dates are required, AND an Open Action Item is
// automatically created referencing this record (sourceType "inspection").
// caseStatus tracks that linkage from this side: "open" while the case
// is unresolved, "closed" once the linked Open Action Item is closed —
// closing happens in Open Action Item and cascades back here, it is
// never set directly from the Inspection Schedule form.
export const inspectionScheduleTable = pgTable("inspection_schedule", {
  id: serial("id").primaryKey(),
  /**
   * Made nullable when HSE MS added the location dimension, for the same
   * reason as `safe_manhours.contract_id`: an inspection happens at a site,
   * and HQ, workshop and shared-facility inspections belong to no contract.
   * Widening to nullable only permits more, so existing contract-scoped rows
   * are unaffected.
   */
  contractId: integer("contract_id"),

  inspectionDate: date("inspection_date").notNull(),
  type: text("type").notNull().default("routine"), // "audit" | "routine"
  workActivity: text("work_activity").notNull(),
  location: text("location"),
  inspectedBy: text("inspected_by"),

  finding: text("finding").notNull(),
  result: text("result").notNull(), // "pass" | "fail"

  correctiveActionImmediate: text("corrective_action_immediate"),
  correctiveActionDueDate: date("corrective_action_due_date"),
  preventiveAction: text("preventive_action"),
  preventiveActionDueDate: date("preventive_action_due_date"),

  caseStatus: text("case_status"), // null when result is "pass" — no case exists; "open" | "closed" when "fail"
  caseClosedAt: timestamp("case_closed_at", { withTimezone: true }),

  /**

   * Site this record belongs to. Nullable and additive: the free-text

   * location column beside it (where there is one) keeps working untouched,

   * so existing rows behave exactly as before and can be matched to a site

   * over time. Reads should prefer the joined location where this is set.

   */

  locationId: integer("location_id").references(() => hseLocationsTable.id, {

    onDelete: "set null",

  }),


  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertInspectionScheduleSchema = createInsertSchema(inspectionScheduleTable)
  .omit({ id: true, caseStatus: true, caseClosedAt: true, createdAt: true, updatedAt: true })
  .extend({
    type: z.enum(["audit", "routine"]),
    result: z.enum(["pass", "fail"]),
  })
  .superRefine((val, ctx) => {
    if (val.result === "fail") {
      const need = (field: keyof typeof val, label: string) => {
        if (!val[field]) ctx.addIssue({ code: "custom", path: [field], message: `${label} is required when the result is Fail` });
      };
      need("correctiveActionImmediate", "Corrective action");
      need("correctiveActionDueDate", "Corrective action due date");
      need("preventiveAction", "Preventive action");
      need("preventiveActionDueDate", "Preventive action due date");
    }
  });

export type InsertInspectionSchedule = z.infer<typeof insertInspectionScheduleSchema>;
export type InspectionSchedule = typeof inspectionScheduleTable.$inferSelect;