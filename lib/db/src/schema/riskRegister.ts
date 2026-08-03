import {
  pgTable,
  serial,
  integer,
  text,
  date,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// HIRARC (Hazard Identification, Risk Assessment & Risk Control) register.
//
// score and riskLevel are deliberately NOT stored columns — they're
// computed from likelihood × severity at query time, same pattern as
// profit/margin on the contracts table, so they can never drift out of
// sync if the scoring bands ever change. Routes compute:
//   score = likelihood * severity
//   riskLevel = score >= 15 ? "high" : score >= 8 ? "medium" : "low"
// matching the legend on the Risk Register dashboard (15+ = High,
// 8–14 = Medium, below 8 = Low).
export const riskRegisterTable = pgTable("risk_register", {
  id: serial("id").primaryKey(),

  activity: text("activity").notNull(),
  hazard: text("hazard").notNull(),

  likelihood: integer("likelihood").notNull(), // 1–5
  severity: integer("severity").notNull(), // 1–5

  controlMeasures: text("control_measures"),

  status: text("status").notNull().default("active"), // "active" | "closed"
  reviewer: text("reviewer"),
  reviewDate: date("review_date"),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertRiskRegisterSchema = createInsertSchema(riskRegisterTable)
  .omit({ id: true, status: true, createdAt: true, updatedAt: true })
  .extend({
    likelihood: z.number().int().min(1).max(5),
    severity: z.number().int().min(1).max(5),
  });

export type InsertRiskRegister = z.infer<typeof insertRiskRegisterSchema>;
export type RiskRegister = typeof riskRegisterTable.$inferSelect;
