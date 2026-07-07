import { pgTable, serial, integer, text, date, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Planned inspections of work activity on an actual ongoing contract —
// distinct from UAUC, which logs unplanned, random events. contractId
// references the real contracts table, same pattern as safe_manhours.
//
// result: "pass" | "fail". On fail, corrective action, preventive
// action, and both due dates are required. When Open Action Item is
// built, a failed inspection becomes the source of an entry there —
// these fields are not expected to be duplicated once that exists.
export const inspectionScheduleTable = pgTable("inspection_schedule", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),

  inspectionDate: date("inspection_date").notNull(),
  workActivity: text("work_activity").notNull(),
  location: text("location"),
  inspectedBy: text("inspected_by"),

  finding: text("finding").notNull(),
  result: text("result").notNull(), // "pass" | "fail"

  correctiveActionImmediate: text("corrective_action_immediate"),
  correctiveActionDueDate: date("corrective_action_due_date"),
  preventiveAction: text("preventive_action"),
  preventiveActionDueDate: date("preventive_action_due_date"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertInspectionScheduleSchema = createInsertSchema(inspectionScheduleTable)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({ result: z.enum(["pass", "fail"]) })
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
