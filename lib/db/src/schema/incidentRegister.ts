import { pgTable, serial, text, date, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// General-purpose HSE case register. Feeds two dashboards (HSE General
// Indicator and Incident Reporting) from one table, filtered differently —
// deliberately not split into per-type tables, since the dashboards treat
// every incidentType as one register with different lenses on top.
//
// incidentType covers every case category shown across both dashboards,
// including ones that are actually good news when the count is zero
// (fatality, fire/explosion) — the count itself, not a status, is what's
// tracked; a record only exists here when something happened.
//
// severity: "low" | "medium" | "high" — same three-tier scale used
// elsewhere in this HSE module (see Risk Register) for consistency.
//
// referenceNo is free text, not auto-numbered — the existing screenshots
// show formats like "NM-2023-001", but the exact numbering convention
// wasn't specified, so this stays manually entered for now rather than
// guessing at a scheme.
export const incidentRegisterTable = pgTable("incident_register", {
  id: serial("id").primaryKey(),

  referenceNo: text("reference_no"),
  incidentDate: date("incident_date").notNull(),
  incidentType: text("incident_type").notNull(),
  location: text("location").notNull(),
  severity: text("severity").notNull().default("low"),

  description: text("description").notNull(),
  investigator: text("investigator"),

  correctiveAction: text("corrective_action"),

  status: text("status").notNull().default("open"), // "open" | "closed"
  closedAt: timestamp("closed_at", { withTimezone: true }),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const INCIDENT_TYPES = [
  "first_aid_case",
  "medical_treatment_case",
  "lost_time_injury",
  "fatality",
  "fire_explosion",
  "loss_of_containment",
  "spill",
  "asset_damage",
  "zero_rules_violation",
  "regulatory_non_compliance",
  "occupational_disease",
  "security_infringement",
  "near_miss",
] as const;

export const insertIncidentRegisterSchema = createInsertSchema(
  incidentRegisterTable,
)
  .omit({
    id: true,
    status: true,
    closedAt: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    incidentType: z.enum(INCIDENT_TYPES),
    severity: z.enum(["low", "medium", "high"]),
  });

export type InsertIncidentRegister = z.infer<
  typeof insertIncidentRegisterSchema
>;
export type IncidentRegister = typeof incidentRegisterTable.$inferSelect;
