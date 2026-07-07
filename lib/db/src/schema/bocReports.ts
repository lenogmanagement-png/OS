import { pgTable, serial, text, date, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Client issued CAPA for HSE non-compliance caught on site — intake
// fields only, exactly as specified. No points/merit-demerit scale is
// stored here, per an explicit decision — clients define their own
// scale and this system only tracks whether the case is resolved.
//
// caseStatus mirrors inspection_schedule's pattern: null until an Open
// Action Item is created from this record, "open"/"closed" once one
// exists — set from Open Action Item's close action, not directly here.
export const bocReportsTable = pgTable("boc_reports", {
  id: serial("id").primaryKey(),

  bocDate: date("boc_date").notNull(),
  workerName: text("worker_name").notNull(),
  workerIc: text("worker_ic").notNull(),
  area: text("area").notNull(),
  unit: text("unit").notNull(),
  location: text("location").notNull(),
  bocTime: text("boc_time").notNull(), // "HH:MM", stored as text to match how the client's own BOC forms record it

  behaviour: text("behaviour").notNull(), // "desired" | "undesired"
  category: text("category").notNull(),

  caseStatus: text("case_status"),
  caseClosedAt: timestamp("case_closed_at", { withTimezone: true }),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const BOC_CATEGORIES = [
  "General HSE", "PPE", "WAH", "PTW", "Regulatory Non-Compliance",
  "HSE Incident Investigation", "Behaviour Safety", "Prohibited items",
  "Ignition Source Control", "Process Safety",
] as const;

export const insertBocReportSchema = createInsertSchema(bocReportsTable)
  .omit({ id: true, caseStatus: true, caseClosedAt: true, createdAt: true, updatedAt: true })
  .extend({
    behaviour: z.enum(["desired", "undesired"]),
    category: z.enum(BOC_CATEGORIES),
  });

export type InsertBocReport = z.infer<typeof insertBocReportSchema>;
export type BocReport = typeof bocReportsTable.$inferSelect;
