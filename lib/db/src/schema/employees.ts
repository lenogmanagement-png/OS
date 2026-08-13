import {
  pgTable,
  serial,
  text,
  integer,
  date,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { hrmsDepartmentsTable, hrmsGradesTable } from "./hrmsReference";

/**
 * The canonical person record for the whole workspace.
 *
 * Today a human can exist in `users` (staff login), `manpower_users`
 * (worker portal), `manpower` (contract costing), `hse_manpower` (HSE
 * certificate registry) and `srf_manpower` (SRF worker list) with NO
 * foreign key joining any of them — the same NRIC already appears in two
 * of those tables independently, typed twice. This table is the one place
 * a person is created; every other module links to it by `employee_id`
 * and reads name/NRIC/department through the join instead of storing its
 * own copy.
 *
 * Rollout is additive: satellites gain a NULLABLE employee_id, get
 * backfilled by NRIC match, and keep their existing columns as a fallback.
 * Nothing is dropped.
 */
export const employeesTable = pgTable("employees", {
  id: serial("id").primaryKey(),

  // ── Identity ──────────────────────────────────────────────────────
  // Company staff number (MGT-0001, LENOG-016). Unique and human-facing;
  // this is what the training matrix and other modules key against.
  empCode: text("emp_code").notNull().unique(),
  fullName: text("full_name").notNull(),
  // The natural key used to reconcile against manpower_users.nric and
  // hse_manpower.nric during backfill. Nullable because interns and new
  // joiners are sometimes registered before their IC is on file.
  nric: text("nric").unique(),

  // Stored, never derived — `age` in the prototype was a static number and
  // silently goes stale every birthday. Age is computed on read from this.
  dateOfBirth: date("date_of_birth"),
  gender: text("gender"), // Male | Female
  // Highest qualification / discipline, e.g. "Mechanical Engineer", "SPM".
  education: text("education"),

  // ── Employment ────────────────────────────────────────────────────
  departmentId: integer("department_id").references(() => hrmsDepartmentsTable.id),
  gradeId: integer("grade_id").references(() => hrmsGradesTable.id),
  position: text("position"),
  // FTE | ICS | Intern — drives the payroll split and age-distribution charts.
  employmentType: text("employment_type").notNull().default("FTE"),
  location: text("location"), // Labuan, Sabah, Selangor, ...

  // Full date, not just the year the prototype stored — headcount-growth and
  // onboarding-by-year charts both derive from this, and monthly new-hire
  // trends are impossible with a year alone.
  joinDate: date("join_date"),
  // Set when someone leaves. Presence of this is what makes an employee
  // inactive; rows are never deleted, so historical headcount stays correct.
  exitDate: date("exit_date"),
  exitReason: text("exit_reason"),

  // ── Contact ───────────────────────────────────────────────────────
  email: text("email"),
  phone: text("phone"),

  // Data URI or uploaded filename; optional, used by the Profiles tab.
  photo: text("photo"),

  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const EMPLOYMENT_TYPES = ["FTE", "ICS", "Intern"] as const;
export const GENDERS = ["Male", "Female"] as const;

export const insertEmployeeSchema = createInsertSchema(employeesTable, {
  empCode: z.string().min(1, "Employee code is required"),
  fullName: z.string().min(1, "Full name is required"),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  gender: z.enum(GENDERS).nullish(),
  email: z.email("Invalid email address").nullish().or(z.literal("")),
})
  .omit({ id: true, createdAt: true, updatedAt: true })
  .partial({
    nric: true,
    dateOfBirth: true,
    gender: true,
    education: true,
    departmentId: true,
    gradeId: true,
    position: true,
    location: true,
    joinDate: true,
    exitDate: true,
    exitReason: true,
    email: true,
    phone: true,
    photo: true,
  });

export type Employee = typeof employeesTable.$inferSelect;
export type InsertEmployee = z.infer<typeof insertEmployeeSchema>;

/** Age in whole years, computed on read — never stored. */
export function ageFrom(dateOfBirth: string | null): number | null {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth + "T00:00:00");
  if (isNaN(dob.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
  return age >= 0 && age < 150 ? age : null;
}
