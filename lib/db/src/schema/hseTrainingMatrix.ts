import { pgTable, serial, text, integer, timestamp, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { hrmsCoursesTable } from "./hrmsTraining";

/**
 * The HSE competency modules — the 56 certifications and awareness courses
 * the competency matrix is built from, grouped into families (Site Access,
 * Medical Fitness, Permit To Work, and so on) for display.
 *
 * `courseId` is the deliberate part. HRMS already owns training: courses,
 * sessions, per-person records with completion and expiry dates. Rather than
 * stand up a second, parallel training system inside HSE and then have the two
 * disagree about whether someone's WAH ticket is current, an HSE module points
 * at the HRMS course that satisfies it. Per-person status on the matrix is
 * then *derived* from `hrms_training_records` — completed, expiring or expired
 * comes from the record's expiry date, not from anything typed in here.
 *
 * Where `courseId` is null the module has no HRMS course behind it yet, and
 * the matrix reports it as unknown rather than guessing. That is a visible,
 * fixable gap; a silently-empty cell would not be.
 *
 * This extends the same bridge `hrms_courses.hseCertificateKey` already
 * established between HRMS training and the ten hand-typed certificate columns
 * on `hse_manpower`.
 */
export const hseTrainingModulesTable = pgTable("hse_training_modules", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  /** Short form for the matrix column header, where the full name will not fit. */
  shortName: text("short_name"),
  /** Family heading, e.g. "MEDICAL FITNESS". */
  groupName: text("group_name"),
  courseId: integer("course_id").references(() => hrmsCoursesTable.id, {
    onDelete: "set null",
  }),
  sortOrder: integer("sort_order").notNull().default(0),
  active: integer("active").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Which modules a role needs: "C" compulsory, "O" optional. A role/module pair
 * appears at most once — the unique constraint is what stops the matrix from
 * carrying two contradictory requirements for the same cell.
 *
 * Role is free text rather than a FK because it is a job function on site
 * ("Fire Watch", "Scaffolding Inspector"), which does not line up with the
 * HRMS position or grade and is not worth forcing into one.
 */
export const hseTrainingRequirementsTable = pgTable(
  "hse_training_requirements",
  {
    id: serial("id").primaryKey(),
    role: text("role").notNull(),
    moduleId: integer("module_id")
      .notNull()
      .references(() => hseTrainingModulesTable.id, { onDelete: "cascade" }),
    requirement: text("requirement").notNull(), // C | O
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [unique().on(t.role, t.moduleId)],
);

export const insertHseTrainingModuleSchema = createInsertSchema(
  hseTrainingModulesTable,
);
export const insertHseTrainingRequirementSchema = createInsertSchema(
  hseTrainingRequirementsTable,
);

export type HseTrainingModule = typeof hseTrainingModulesTable.$inferSelect;
export type HseTrainingRequirement =
  typeof hseTrainingRequirementsTable.$inferSelect;
