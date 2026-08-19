import { Router, type IRouter } from "express";
import { sql, eq } from "drizzle-orm";
import {
  db,
  employeesTable,
  hseManpowerTable,
  manpowerUsersTable,
  manpowerTable,
} from "@workspace/db";
import { requireModule } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hrms/linking", requireModule("hrms"));

const rowsOf = (r: any) => (r.rows ?? r) as any[];

/** The satellites that hold a person and can be linked back to `employees`. */
const TARGETS = {
  hse_manpower: hseManpowerTable,
  manpower_users: manpowerUsersTable,
  manpower: manpowerTable,
} as const;
type TargetKey = keyof typeof TARGETS;

/**
 * Proposed links between the employee master and person records elsewhere.
 *
 * Nothing here writes. Matching people across systems on a name is
 * error-prone — two staff can share a name, and the same person is often
 * spelled differently in each system — so this only ever *proposes*, with a
 * confidence and the reason, and a human confirms. NRIC is an exact match and
 * therefore high confidence; a name match is a suggestion, never more.
 */
router.get("/hrms/linking/suggestions", async (_req, res): Promise<void> => {
  const suggestions = await db.execute(sql`
    WITH candidates AS (
      -- Exact NRIC: the only genuinely reliable signal.
      SELECT 'hse_manpower'::text AS target, h.id AS target_id, h.name AS target_name,
             e.id AS employee_id, e.emp_code, e.full_name,
             'nric'::text AS matched_on, 100 AS confidence
      FROM hse_manpower h
      JOIN employees e ON e.nric IS NOT NULL AND h.nric IS NOT NULL
                      AND lower(trim(e.nric)) = lower(trim(h.nric))
      WHERE h.employee_id IS NULL

      UNION ALL
      SELECT 'manpower_users', m.id, m.name, e.id, e.emp_code, e.full_name, 'nric', 100
      FROM manpower_users m
      JOIN employees e ON e.nric IS NOT NULL AND m.nric IS NOT NULL
                      AND lower(trim(e.nric)) = lower(trim(m.nric))
      WHERE m.employee_id IS NULL

      UNION ALL
      -- Exact normalised full name. Lower confidence on purpose: names are
      -- not unique and this must not be auto-applied.
      SELECT 'hse_manpower', h.id, h.name, e.id, e.emp_code, e.full_name, 'name', 60
      FROM hse_manpower h
      JOIN employees e ON lower(trim(e.full_name)) = lower(trim(h.name))
      WHERE h.employee_id IS NULL

      UNION ALL
      SELECT 'manpower_users', m.id, m.name, e.id, e.emp_code, e.full_name, 'name', 60
      FROM manpower_users m
      JOIN employees e ON lower(trim(e.full_name)) = lower(trim(m.name))
      WHERE m.employee_id IS NULL

      UNION ALL
      SELECT 'manpower', mp.id, mp.name, e.id, e.emp_code, e.full_name, 'name', 60
      FROM manpower mp
      JOIN employees e ON mp.name IS NOT NULL
                      AND lower(trim(e.full_name)) = lower(trim(mp.name))
      WHERE mp.employee_id IS NULL AND mp.discarded_at IS NULL
    )
    SELECT * FROM candidates ORDER BY confidence DESC, target, target_name
  `);
  res.json(rowsOf(suggestions));
});

/** How much of each satellite is linked, and what is blocking the rest. */
router.get("/hrms/linking/status", async (_req, res): Promise<void> => {
  const [counts] = rowsOf(
    await db.execute(sql`
      SELECT
        (SELECT count(*)::int FROM employees WHERE exit_date IS NULL)                       AS employees,
        (SELECT count(*)::int FROM employees WHERE nric IS NULL AND exit_date IS NULL)      AS employees_without_nric,
        (SELECT count(*)::int FROM hse_manpower)                                            AS hse_total,
        (SELECT count(*)::int FROM hse_manpower WHERE employee_id IS NOT NULL)              AS hse_linked,
        (SELECT count(*)::int FROM hse_manpower WHERE nric IS NULL OR trim(nric) = '')      AS hse_without_nric,
        (SELECT count(*)::int FROM manpower_users)                                          AS mu_total,
        (SELECT count(*)::int FROM manpower_users WHERE employee_id IS NOT NULL)            AS mu_linked,
        (SELECT count(*)::int FROM manpower WHERE discarded_at IS NULL)                     AS mp_total,
        (SELECT count(*)::int FROM manpower
          WHERE employee_id IS NOT NULL AND discarded_at IS NULL)                           AS mp_linked
    `),
  );
  res.json(counts);
});

/** Applies one confirmed link. Deliberately one at a time — see above. */
router.post("/hrms/linking/apply", async (req, res): Promise<void> => {
  const target = req.body?.target as TargetKey;
  const targetId = Number(req.body?.targetId);
  const employeeId =
    req.body?.employeeId === null ? null : Number(req.body?.employeeId);

  if (!target || !(target in TARGETS)) {
    res
      .status(400)
      .json({ error: `target must be one of: ${Object.keys(TARGETS).join(", ")}` });
    return;
  }
  if (!Number.isInteger(targetId)) {
    res.status(400).json({ error: "targetId must be an integer" });
    return;
  }
  if (employeeId !== null && !Number.isInteger(employeeId)) {
    res.status(400).json({ error: "employeeId must be an integer or null" });
    return;
  }

  if (employeeId !== null) {
    const [emp] = await db
      .select({ id: employeesTable.id })
      .from(employeesTable)
      .where(eq(employeesTable.id, employeeId));
    if (!emp) {
      res.status(404).json({ error: "Employee not found" });
      return;
    }
  }

  const table = TARGETS[target] as any;
  const [updated] = await db
    .update(table)
    .set({ employeeId })
    .where(eq(table.id, targetId))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "Target record not found" });
    return;
  }
  res.json({ ok: true, target, targetId, employeeId });
});

/**
 * HSE certificate validity sourced from HRMS training records.
 *
 * `hse_manpower` keeps ten certificate-validity columns that are typed in by
 * hand. Where a course carries an `hse_certificate_key` and the employee has
 * a completed record for it, the training record is the authoritative date.
 * This endpoint reports both so the two can be compared before HSE is
 * switched over — it does not write to `hse_manpower`.
 */
router.get("/hrms/linking/hse-certificates", async (_req, res): Promise<void> => {
  const rows = await db.execute(sql`
    SELECT h.id                       AS hse_manpower_id,
           h.name                     AS hse_name,
           e.id                       AS employee_id,
           e.full_name                AS employee_name,
           c.hse_certificate_key      AS certificate_key,
           c.name                     AS course_name,
           tr.completed_date          AS training_completed,
           tr.expiry_date             AS training_expiry
    FROM hse_manpower h
    JOIN employees e            ON e.id = h.employee_id
    JOIN hrms_training_records tr ON tr.employee_id = e.id AND tr.status = 'completed'
    JOIN hrms_courses c         ON c.id = tr.course_id AND c.hse_certificate_key IS NOT NULL
    ORDER BY h.name, c.hse_certificate_key
  `);
  res.json(rowsOf(rows));
});

export default router;
