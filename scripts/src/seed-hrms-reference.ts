/**
 * Seed the HRMS reference tables — departments and grades.
 *
 * These two tables feed every Department and Grade dropdown in the module
 * (employee directory, recruitment requests, training targets) and every chart
 * that groups by them. Empty tables mean empty dropdowns with nothing to pick,
 * so a fresh environment needs this run before the module is usable.
 *
 * On the live database both tables are already populated, and this is a no-op
 * there. It exists so the canonical lists are in the repository rather than
 * only in one database, and so a new environment does not start with dropdowns
 * that cannot be filled in from the UI.
 *
 * Safe to re-run. Every insert is `ON CONFLICT DO NOTHING` on the unique
 * business key, so a second run adds nothing and edits nothing — a department
 * HR has since renamed is not reverted, and a grade whose band they have filled
 * in keeps its band.
 *
 *   pnpm --filter @workspace/scripts run seed:hrms-ref
 */
import { db, hrmsDepartmentsTable, hrmsGradesTable } from "@workspace/db";
import { sql } from "drizzle-orm";

/** The departments the organisation actually runs, in reporting order. */
const DEPARTMENTS = [
  "C-Level",
  "Engineering",
  "Finance",
  "Human Resources",
  "Operation",
  "Project",
  "Sales & Marketing",
  "Tendering",
];

/**
 * Grade codes in use, with the level each one sits at.
 *
 * The gaps (no G7, G8, G10) are the real scale, not an oversight — these are
 * the codes that appear against actual positions. Levels match what the live
 * table already holds, so re-running this on a populated database is a no-op
 * rather than a disagreement:
 *
 *   G1–G5   CEO, C-level, Deputy CFO, HOD → Management
 *   G6, G9  Manager, Executive, Engineer  → Executive
 *   G11–G14 Supervisor, Clerk, Intern     → Non Executive
 *
 * Note these are NOT the same three words as `RECRUITMENT_LEVELS`, which uses
 * "Top Management" where this uses "Management". The two lists were introduced
 * separately and neither is derived from the other; left as-is here because
 * changing the grade level strings would rewrite live rows.
 *
 * `monthlyBand` is deliberately absent. It is the salary scale for the grade,
 * and a seeded guess would produce payroll totals across the dashboard that
 * look authoritative and are fiction — and the real bands are already set on
 * the live database, which this must not overwrite. A super admin or HR super
 * admin maintains them under Employee Directory → Departments & Grades.
 */
const GRADES: { code: string; level: string }[] = [
  { code: "G1", level: "Management" },
  { code: "G2", level: "Management" },
  { code: "G3", level: "Management" },
  { code: "G4", level: "Management" },
  { code: "G5", level: "Management" },
  { code: "G6", level: "Executive" },
  { code: "G9", level: "Executive" },
  { code: "G11", level: "Non Executive" },
  { code: "G12", level: "Non Executive" },
  { code: "G13", level: "Non Executive" },
  { code: "G14", level: "Non Executive" },
];

async function main() {
  const deptRows = DEPARTMENTS.map((name, i) => ({
    name,
    sortOrder: (i + 1) * 10,
    active: 1,
  }));
  const insertedDepts = await db
    .insert(hrmsDepartmentsTable)
    .values(deptRows)
    .onConflictDoNothing({ target: hrmsDepartmentsTable.name })
    .returning({ name: hrmsDepartmentsTable.name });

  const gradeRows = GRADES.map((g, i) => ({
    code: g.code,
    level: g.level,
    sortOrder: (i + 1) * 10,
  }));
  const insertedGrades = await db
    .insert(hrmsGradesTable)
    .values(gradeRows)
    .onConflictDoNothing({ target: hrmsGradesTable.code })
    .returning({ code: hrmsGradesTable.code });

  // Report against the live tables, not against what this run inserted:
  // "0 added" on a re-run is the expected outcome and says nothing about
  // whether the dropdowns will now have options in them.
  const [{ count: deptTotal }] = (
    await db.execute(
      sql`SELECT count(*)::int AS count FROM hrms_departments`,
    )
  ).rows as { count: number }[];
  const [{ count: gradeTotal }] = (
    await db.execute(sql`SELECT count(*)::int AS count FROM hrms_grades`)
  ).rows as { count: number }[];

  console.log(
    `Departments: ${insertedDepts.length} added, ${deptTotal} now in the table.`,
  );
  if (insertedDepts.length) {
    console.log(`  + ${insertedDepts.map((r) => r.name).join(", ")}`);
  }
  console.log(
    `Grades: ${insertedGrades.length} added, ${gradeTotal} now in the table.`,
  );
  if (insertedGrades.length) {
    console.log(`  + ${insertedGrades.map((r) => r.code).join(", ")}`);
  }
  console.log(
    "\nSalary bands are not seeded. Set them under Employee Directory → Departments & Grades.",
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
