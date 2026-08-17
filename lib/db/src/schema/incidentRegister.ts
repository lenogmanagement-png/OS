import { pgTable, serial, integer, text, date, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { hseLocationsTable } from "./hseReference";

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

  /**
   * The rest of the physical incident report form. All nullable and additive:
   * records made before these existed keep working untouched, and the two
   * dashboards fed by this table read only date/type/severity/status, so none
   * of them is affected by a gap here.
   *
   * incidentTime is text, not a `time` column — it is transcribed as written
   * on the form ("0930", "9.30 am"), the same choice the toolbox meeting
   * record makes, and nothing computes with it.
   *
   * propertyInvolved and injuries answer the form's "if yes, please state"
   * questions: null or blank means no, any text is the answer.
   */
  projectName: text("project_name"),
  incidentTime: text("incident_time"),
  immediateAction: text("immediate_action"),
  preventiveAction: text("preventive_action"),
  personnelInvolved: text("personnel_involved"),
  activityPerformed: text("activity_performed"),
  propertyInvolved: text("property_involved"),
  injuries: text("injuries"),

  status: text("status").notNull().default("open"), // "open" | "closed"
  closedAt: timestamp("closed_at", { withTimezone: true }),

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
