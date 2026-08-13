import { Router, type IRouter } from "express";
import { eq, asc, sql } from "drizzle-orm";
import {
  db,
  hseTrainingModulesTable,
  hseTrainingRequirementsTable,
  insertHseTrainingModuleSchema,
  insertHseTrainingRequirementSchema,
} from "@workspace/db";
import { requireOperationOrSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hse/competency", requireOperationOrSuperAdmin);

const rowsOf = (r: any) => (r.rows ?? r) as any[];

router.get("/hse/competency/modules", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(hseTrainingModulesTable)
    .orderBy(asc(hseTrainingModulesTable.sortOrder), asc(hseTrainingModulesTable.name));
  res.json(rows);
});

router.post("/hse/competency/modules", async (req, res): Promise<void> => {
  const parsed = insertHseTrainingModuleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const [created] = await db
      .insert(hseTrainingModulesTable)
      .values(parsed.data)
      .returning();
    res.status(201).json(created);
  } catch (err: any) {
    if (err?.cause?.code === "23505" || err?.code === "23505") {
      res.status(409).json({ error: "A module with that name already exists." });
      return;
    }
    throw err;
  }
});

/**
 * The role requirement matrix: which modules each role needs, and whether
 * compulsory ("C") or optional ("O").
 */
router.get("/hse/competency/requirements", async (_req, res): Promise<void> => {
  const rows = rowsOf(
    await db.execute(sql`
      SELECT r.id, r.role, r.module_id, r.requirement,
             m.name AS module_name, m.short_name, m.group_name, m.sort_order
      FROM hse_training_requirements r
      JOIN hse_training_modules m ON m.id = r.module_id
      ORDER BY r.role, m.sort_order, m.name
    `),
  );
  res.json(rows);
});

router.put("/hse/competency/requirements", async (req, res): Promise<void> => {
  const requirement = req.body?.requirement;
  if (requirement !== "C" && requirement !== "O" && requirement !== null) {
    res
      .status(400)
      .json({ error: 'requirement must be "C", "O", or null to clear it' });
    return;
  }
  const role = typeof req.body?.role === "string" ? req.body.role.trim() : "";
  const moduleId = Number(req.body?.moduleId);
  if (!role || !Number.isInteger(moduleId)) {
    res.status(400).json({ error: "role and moduleId are required" });
    return;
  }

  // Clearing a cell removes the row rather than storing an empty requirement —
  // "not required" is the absence of a requirement, not a third value.
  if (requirement === null) {
    await db.execute(sql`
      DELETE FROM hse_training_requirements
      WHERE role = ${role} AND module_id = ${moduleId}
    `);
    res.json({ ok: true, role, moduleId, requirement: null });
    return;
  }

  const parsed = insertHseTrainingRequirementSchema.safeParse({
    role,
    moduleId,
    requirement,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  await db.execute(sql`
    INSERT INTO hse_training_requirements (role, module_id, requirement)
    VALUES (${role}, ${moduleId}, ${requirement})
    ON CONFLICT (role, module_id)
    DO UPDATE SET requirement = EXCLUDED.requirement, updated_at = now()
  `);
  res.json({ ok: true, role, moduleId, requirement });
});

/**
 * The per-person competency matrix.
 *
 * Status is **derived from HRMS training records**, never stored here. An HSE
 * module points at the HRMS course that satisfies it (`course_id`), and each
 * person's cell is resolved from their record for that course:
 *
 *   expired   — the record has an expiry date in the past
 *   expiring  — expiry within 90 days
 *   valid     — completed, and either no expiry or an expiry beyond 90 days
 *   pending   — a record exists but is not completed
 *   missing   — the role requires the module and there is no record at all
 *
 * Modules with no `course_id` are reported as `unlinked` rather than guessed:
 * a visible gap is fixable, a silently-empty cell is not.
 *
 * Deliberately one query joining employees to requirements to records, rather
 * than a second HSE-owned training table. Two training systems would disagree
 * about whether someone's ticket is current, and the one on the HSE screen
 * would be the one nobody updates.
 */
router.get("/hse/competency/matrix", async (_req, res): Promise<void> => {
  const modules = rowsOf(
    await db.execute(sql`
      SELECT id, name, short_name, group_name, course_id, sort_order
      FROM hse_training_modules
      WHERE active = 1
      ORDER BY sort_order, name
    `),
  );

  const cells = rowsOf(
    await db.execute(sql`
      SELECT e.id                AS employee_id,
             e.emp_code,
             e.full_name,
             e.position          AS role,
             m.id                AS module_id,
             req.requirement     AS requirement,
             m.course_id         AS course_id,
             tr.status           AS record_status,
             tr.expiry_date      AS expiry_date
      FROM employees e
      -- Requirements are matched on the employee's position; a position with
      -- no requirement row simply produces no compulsory cells for that person.
      CROSS JOIN hse_training_modules m
      LEFT JOIN hse_training_requirements req
             ON req.module_id = m.id AND req.role = e.position
      LEFT JOIN hrms_training_records tr
             ON tr.employee_id = e.id AND tr.course_id = m.course_id
      WHERE e.exit_date IS NULL
        AND m.active = 1
        -- Only cells that mean something: either the role requires the module,
        -- or the person actually holds a record for it.
        AND (req.requirement IS NOT NULL OR tr.id IS NOT NULL)
      ORDER BY e.full_name, m.sort_order
    `),
  );

  const HORIZON_DAYS = 90;
  const today = new Date();
  const horizon = new Date(today);
  horizon.setDate(horizon.getDate() + HORIZON_DAYS);

  const byPerson = new Map<number, any>();
  for (const c of cells) {
    if (!byPerson.has(c.employee_id)) {
      byPerson.set(c.employee_id, {
        employeeId: c.employee_id,
        empCode: c.emp_code,
        fullName: c.full_name,
        role: c.role,
        cells: {} as Record<number, string>,
      });
    }
    let status: string;
    if (c.course_id == null) {
      status = "unlinked";
    } else if (c.record_status == null) {
      status = "missing";
    } else if (c.record_status !== "completed") {
      status = "pending";
    } else if (c.expiry_date == null) {
      status = "valid";
    } else {
      const exp = new Date(c.expiry_date);
      status = exp < today ? "expired" : exp <= horizon ? "expiring" : "valid";
    }
    byPerson.get(c.employee_id).cells[c.module_id] = {
      status,
      requirement: c.requirement ?? null,
    };
  }

  const people = [...byPerson.values()];

  // Compliance counts only cells the role actually requires — holding an
  // optional extra certificate should not flatter the number, and neither
  // should lacking one drag it down.
  const compulsory = cells.filter((c: any) => c.requirement === "C");
  const compliant = compulsory.filter((c: any) => {
    if (c.course_id == null || c.record_status !== "completed") return false;
    if (c.expiry_date == null) return true;
    return new Date(c.expiry_date) >= today;
  });

  res.json({
    modules,
    people,
    summary: {
      people: people.length,
      compulsoryCells: compulsory.length,
      compliantCells: compliant.length,
      complianceRate:
        compulsory.length > 0
          ? Math.round((compliant.length / compulsory.length) * 100)
          : null,
      unlinkedModules: modules.filter((m: any) => m.course_id == null).length,
      horizonDays: HORIZON_DAYS,
    },
  });
});

export default router;
