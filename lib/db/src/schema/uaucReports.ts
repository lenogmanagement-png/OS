import { pgTable, text, serial, boolean, date, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// This is a documentation record, transcribed from a physical UAUC form
// into the system by whichever HSE user has it in hand. No submitter
// restriction beyond HSE module access itself, and no linkage to the
// hse_manpower registry — company/reporter are free text.
//
// status: "open" | "closed" — closing sets dateReportClosed.

export const uaucReportsTable = pgTable("uauc_reports", {
  id: serial("id").primaryKey(),

  observationDate: date("observation_date").notNull(),
  company: text("company").notNull(),
  reporter: text("reporter").notNull(),
  activityDuringObservation: text("activity_during_observation").notNull(),
  location: text("location").notNull(),
  observation: text("observation").notNull(), // description of the unsafe act / unsafe condition itself

  stopWork: boolean("stop_work").notNull().default(false),
  correctiveActionImmediate: text("corrective_action_immediate"),

  status: text("status").notNull().default("open"), // "open" | "closed"
  dateReportClosed: date("date_report_closed"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertUaucReportSchema = createInsertSchema(uaucReportsTable)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({ status: z.enum(["open", "closed"]) })
  .superRefine((val, ctx) => {
    if (val.status === "closed" && !val.dateReportClosed) {
      ctx.addIssue({ code: "custom", path: ["dateReportClosed"], message: "Date report closed is required when status is closed" });
    }
  });

export type InsertUaucReport = z.infer<typeof insertUaucReportSchema>;
export type UaucReport = typeof uaucReportsTable.$inferSelect;
