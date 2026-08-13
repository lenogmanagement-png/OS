import { Router, type IRouter } from "express";
import { eq, asc, isNull, sql } from "drizzle-orm";
import {
  db,
  employeesTable,
  hrmsDepartmentsTable,
  hrmsGradesTable,
  insertEmployeeSchema,
  insertHrmsDepartmentSchema,
  insertHrmsGradeSchema,
  ageFrom,
} from "@workspace/db";
import {
  requireModule,
  canReadCompensation,
  requireCompensation,
} from "../middlewares/auth";

const router: IRouter = Router();

// Whole module is gated on the "hrms" grant. Two fields here are sensitive
// and they are treated differently on purpose:
//
//  - `nric` rides on the module grant alone. Matching a person across HRMS,
//    HSE and the manpower portal is done on NRIC, so the linking workflow
//    needs it visible to whoever works in the module.
//  - `monthlyBand` (the grade's salary band) does NOT. It is redacted for
//    everyone except super admins and HR super admins — see `canReadCompensation`.
//
// Note `hasModuleAccess` treats `moduleAccess === null` as "grant everything",
// so any staff account a super admin has never explicitly managed holds the
// module. That is exactly why compensation needs its own gate on top.
router.use("/hrms", requireModule("hrms"));

/**
 * Employees are returned joined to their department and grade so the
 * frontend never has to hold its own copy of those names — the entire
 * point of the reference tables. `age` and `active` are derived here on
 * every read rather than stored, so they can never go stale.
 */
const employeeSelect = {
  id: employeesTable.id,
  empCode: employeesTable.empCode,
  fullName: employeesTable.fullName,
  nric: employeesTable.nric,
  dateOfBirth: employeesTable.dateOfBirth,
  gender: employeesTable.gender,
  education: employeesTable.education,
  departmentId: employeesTable.departmentId,
  departmentName: hrmsDepartmentsTable.name,
  gradeId: employeesTable.gradeId,
  gradeCode: hrmsGradesTable.code,
  gradeLevel: hrmsGradesTable.level,
  monthlyBand: hrmsGradesTable.monthlyBand,
  position: employeesTable.position,
  employmentType: employeesTable.employmentType,
  location: employeesTable.location,
  joinDate: employeesTable.joinDate,
  exitDate: employeesTable.exitDate,
  exitReason: employeesTable.exitReason,
  email: employeesTable.email,
  phone: employeesTable.phone,
  photo: employeesTable.photo,
  createdAt: employeesTable.createdAt,
  updatedAt: employeesTable.updatedAt,
};

type EmployeeRow = Record<string, unknown> & {
  dateOfBirth: string | null;
  exitDate: string | null;
  monthlyBand: string | null;
};

/**
 * @param withCompensation whether this reader may see the salary band. When
 * false the field is set to null rather than deleted, so the response shape
 * is identical either way and the client has no "is it missing or am I not
 * allowed?" branch to get wrong.
 */
function shape(row: EmployeeRow, withCompensation: boolean) {
  return {
    ...row,
    monthlyBand: withCompensation ? row.monthlyBand : null,
    age: ageFrom(row.dateOfBirth),
    // An employee is active until they have an exit date. Rows are never
    // deleted, so historical headcount stays correct.
    active: !row.exitDate,
  };
}

function baseQuery() {
  return db
    .select(employeeSelect)
    .from(employeesTable)
    .leftJoin(
      hrmsDepartmentsTable,
      eq(employeesTable.departmentId, hrmsDepartmentsTable.id),
    )
    .leftJoin(hrmsGradesTable, eq(employeesTable.gradeId, hrmsGradesTable.id));
}

// ─── Reference data ────────────────────────────────────────────────────

router.get("/hrms/departments", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(hrmsDepartmentsTable)
    .orderBy(asc(hrmsDepartmentsTable.sortOrder), asc(hrmsDepartmentsTable.name));
  res.json(rows);
});

router.post("/hrms/departments", async (req, res): Promise<void> => {
  const parsed = insertHrmsDepartmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db
    .insert(hrmsDepartmentsTable)
    .values(parsed.data)
    .returning();
  res.status(201).json(created);
});

// The grade list is needed by every employee form, so it stays open to the
// module — but `monthlyBand` is the salary band itself, and returning the
// table verbatim would hand over the whole pay scale and make the redaction
// in `shape()` pointless.
router.get("/hrms/grades", async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(hrmsGradesTable)
    .orderBy(asc(hrmsGradesTable.sortOrder), asc(hrmsGradesTable.code));
  const withComp = canReadCompensation(req.user!);
  res.json(rows.map((r) => ({ ...r, monthlyBand: withComp ? r.monthlyBand : null })));
});

// Writing a band is compensation control, not employee administration.
router.post("/hrms/grades", requireCompensation, async (req, res): Promise<void> => {
  const parsed = insertHrmsGradeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db.insert(hrmsGradesTable).values(parsed.data).returning();
  res.status(201).json(created);
});

// ─── Employees ─────────────────────────────────────────────────────────

router.get("/hrms/employees", async (req, res): Promise<void> => {
  const rows = await baseQuery().orderBy(asc(employeesTable.empCode));
  const includeExited = req.query["includeExited"] === "true";
  const withComp = canReadCompensation(req.user!);
  const shaped = rows.map((r) => shape(r as EmployeeRow, withComp));
  res.json(includeExited ? shaped : shaped.filter((r) => r.active));
});

router.get("/hrms/employees/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [row] = await baseQuery().where(eq(employeesTable.id, id));
  if (!row) {
    res.status(404).json({ error: "Employee not found" });
    return;
  }
  res.json(shape(row as EmployeeRow, canReadCompensation(req.user!)));
});

router.post("/hrms/employees", async (req, res): Promise<void> => {
  const parsed = insertEmployeeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const [created] = await db
      .insert(employeesTable)
      .values(parsed.data)
      .returning();
    const [row] = await baseQuery().where(eq(employeesTable.id, created.id));
    res.status(201).json(shape(row as EmployeeRow, canReadCompensation(req.user!)));
  } catch (err: any) {
    // Surface the duplicate-key case as a readable message rather than a
    // raw Postgres constraint string in the toast.
    if (err?.cause?.code === "23505" || err?.code === "23505") {
      res.status(409).json({
        error: "An employee with that code or NRIC already exists.",
      });
      return;
    }
    throw err;
  }
});

router.patch("/hrms/employees/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(employeesTable)
    .where(eq(employeesTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Employee not found" });
    return;
  }
  // Merge before validating so a partial PATCH still satisfies the full
  // record schema — same convention as the rest of the API.
  const merged = { ...existing, ...req.body };
  const parsed = insertEmployeeSchema.safeParse(merged);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    await db
      .update(employeesTable)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(employeesTable.id, id));
    const [row] = await baseQuery().where(eq(employeesTable.id, id));
    res.json(shape(row as EmployeeRow, canReadCompensation(req.user!)));
  } catch (err: any) {
    if (err?.cause?.code === "23505" || err?.code === "23505") {
      res.status(409).json({
        error: "An employee with that code or NRIC already exists.",
      });
      return;
    }
    throw err;
  }
});

/**
 * Employees are never hard-deleted — headcount history and (later) training
 * records depend on the row surviving. "Deleting" records an exit date.
 */
router.delete("/hrms/employees/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const exitDate =
    typeof req.body?.exitDate === "string"
      ? req.body.exitDate
      : new Date().toISOString().slice(0, 10);
  const [updated] = await db
    .update(employeesTable)
    .set({
      exitDate,
      exitReason: req.body?.exitReason ?? null,
      updatedAt: new Date(),
    })
    .where(eq(employeesTable.id, id))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "Employee not found" });
    return;
  }
  res.json({ ok: true, exitDate });
});

/**
 * Candidate links between the employee master and the person records that
 * already exist elsewhere in the system, matched on NRIC. Read-only — it
 * proposes matches for review rather than writing any link, so nothing is
 * joined together on a guess.
 */
router.get("/hrms/employees/link/candidates", async (_req, res): Promise<void> => {
  const rows = await db.execute(sql`
    SELECT e.id            AS employee_id,
           e.emp_code      AS emp_code,
           e.full_name     AS full_name,
           mu.id           AS manpower_user_id,
           mu.name         AS manpower_user_name,
           hm.id           AS hse_manpower_id,
           hm.name         AS hse_manpower_name
    FROM employees e
    LEFT JOIN manpower_users mu ON mu.nric = e.nric AND e.nric IS NOT NULL
    LEFT JOIN hse_manpower  hm ON hm.nric = e.nric AND e.nric IS NOT NULL
    WHERE mu.id IS NOT NULL OR hm.id IS NOT NULL
  `);
  res.json(rows.rows ?? rows);
});

/** Employees with no NRIC yet — these are the ones blocking cross-module linking. */
router.get("/hrms/employees/link/missing-nric", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: employeesTable.id,
      empCode: employeesTable.empCode,
      fullName: employeesTable.fullName,
    })
    .from(employeesTable)
    .where(isNull(employeesTable.nric))
    .orderBy(asc(employeesTable.empCode));
  res.json(rows);
});

export default router;
