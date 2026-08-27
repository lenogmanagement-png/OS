import { Router, type IRouter } from "express";
import { and, eq, asc, desc, isNull, sql } from "drizzle-orm";
import {
  db,
  employeesTable,
  employeeEmploymentHistoryTable,
  hrmsDepartmentsTable,
  hrmsGradesTable,
  hrmsSubDepartmentsTable,
  insertEmployeeSchema,
  insertEmployeeEmploymentHistorySchema,
  insertHrmsDepartmentSchema,
  insertHrmsGradeSchema,
  insertHrmsSubDepartmentSchema,
  HISTORY_TRACKED_FIELDS,
  ageFrom,
  daysUntil,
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
  educationLevel: employeesTable.educationLevel,
  education: employeesTable.education,
  departmentId: employeesTable.departmentId,
  departmentName: hrmsDepartmentsTable.name,
  subDepartmentId: employeesTable.subDepartmentId,
  subDepartmentName: hrmsSubDepartmentsTable.name,
  gradeId: employeesTable.gradeId,
  gradeCode: hrmsGradesTable.code,
  gradeLevel: hrmsGradesTable.level,
  monthlyBand: hrmsGradesTable.monthlyBand,
  position: employeesTable.position,
  employmentType: employeesTable.employmentType,
  location: employeesTable.location,
  joinDate: employeesTable.joinDate,
  contractEndDate: employeesTable.contractEndDate,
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
  contractEndDate: string | null;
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
    /**
     * Days until the contracted term ends — negative once it has lapsed, null
     * for open-ended employment or anyone who has already left. Derived here
     * rather than stored for the same reason as `age`: a stored countdown is
     * wrong by one every midnight.
     */
    contractDaysRemaining: row.exitDate ? null : daysUntil(row.contractEndDate),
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
    .leftJoin(
      hrmsSubDepartmentsTable,
      eq(employeesTable.subDepartmentId, hrmsSubDepartmentsTable.id),
    )
    .leftJoin(hrmsGradesTable, eq(employeesTable.gradeId, hrmsGradesTable.id));
}

/**
 * A sub-department must belong to the department the same record names.
 *
 * A foreign key cannot say this — it can only check that the sub-department
 * exists — so nothing stops "Finance / Warehouse" being written by an import
 * or a stale form. Rejecting it here keeps the department rollups on the
 * dashboard from disagreeing with the team rollups underneath them.
 *
 * @returns an error message, or null when the pair is consistent.
 */
async function subDepartmentMismatch(
  departmentId: number | null | undefined,
  subDepartmentId: number | null | undefined,
): Promise<string | null> {
  if (subDepartmentId == null) return null;
  const [sub] = await db
    .select({
      name: hrmsSubDepartmentsTable.name,
      departmentId: hrmsSubDepartmentsTable.departmentId,
      departmentName: hrmsDepartmentsTable.name,
    })
    .from(hrmsSubDepartmentsTable)
    .leftJoin(
      hrmsDepartmentsTable,
      eq(hrmsSubDepartmentsTable.departmentId, hrmsDepartmentsTable.id),
    )
    .where(eq(hrmsSubDepartmentsTable.id, subDepartmentId));
  if (!sub) return "That sub-department does not exist.";
  if (departmentId == null) {
    return `"${sub.name}" belongs to ${sub.departmentName}, so the department must be set to ${sub.departmentName}.`;
  }
  if (sub.departmentId !== departmentId) {
    return `"${sub.name}" belongs to ${sub.departmentName}, not the department selected.`;
  }
  return null;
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

/**
 * Renaming a department here is the whole reason it is a table rather than a
 * string union: the new name reaches every employee, request, survey response
 * and chart at once, because they all join to this row by id.
 *
 * There is no DELETE. Employees, recruitment requests and survey responses
 * reference departments, and removing one would either fail on the foreign key
 * or orphan history. `active = 0` retires a department instead — it stops
 * being offered for new records, and existing ones keep reading correctly.
 */
router.patch("/hrms/departments/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(hrmsDepartmentsTable)
    .where(eq(hrmsDepartmentsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Department not found" });
    return;
  }
  const parsed = insertHrmsDepartmentSchema.safeParse({
    ...existing,
    ...req.body,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const [updated] = await db
      .update(hrmsDepartmentsTable)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(hrmsDepartmentsTable.id, id))
      .returning();
    res.json(updated);
  } catch (err: any) {
    if (err?.cause?.code === "23505" || err?.code === "23505") {
      res.status(409).json({ error: "A department with that name already exists." });
      return;
    }
    throw err;
  }
});

/**
 * Sub-departments, optionally narrowed to one department.
 *
 * Returned with the parent department's name attached so the client can label
 * a team without a second lookup — "Warehouse" alone is ambiguous once two
 * departments each have one.
 */
router.get("/hrms/sub-departments", async (req, res): Promise<void> => {
  const departmentId = Number(req.query["departmentId"]);
  const rows = await db
    .select({
      id: hrmsSubDepartmentsTable.id,
      departmentId: hrmsSubDepartmentsTable.departmentId,
      departmentName: hrmsDepartmentsTable.name,
      name: hrmsSubDepartmentsTable.name,
      sortOrder: hrmsSubDepartmentsTable.sortOrder,
      active: hrmsSubDepartmentsTable.active,
    })
    .from(hrmsSubDepartmentsTable)
    .leftJoin(
      hrmsDepartmentsTable,
      eq(hrmsSubDepartmentsTable.departmentId, hrmsDepartmentsTable.id),
    )
    .where(
      Number.isInteger(departmentId) && departmentId > 0
        ? eq(hrmsSubDepartmentsTable.departmentId, departmentId)
        : undefined,
    )
    .orderBy(
      asc(hrmsDepartmentsTable.sortOrder),
      asc(hrmsSubDepartmentsTable.sortOrder),
      asc(hrmsSubDepartmentsTable.name),
    );
  res.json(rows);
});

router.post("/hrms/sub-departments", async (req, res): Promise<void> => {
  const parsed = insertHrmsSubDepartmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const [created] = await db
      .insert(hrmsSubDepartmentsTable)
      .values(parsed.data)
      .returning();
    res.status(201).json(created);
  } catch (err: any) {
    if (err?.cause?.code === "23505" || err?.code === "23505") {
      res.status(409).json({
        error: "That department already has a sub-department with this name.",
      });
      return;
    }
    if (err?.cause?.code === "23503" || err?.code === "23503") {
      res.status(400).json({ error: "That department does not exist." });
      return;
    }
    throw err;
  }
});

/**
 * As with departments there is no DELETE — employees point at these rows, so
 * `active = 0` retires a team and leaves past records reading correctly.
 */
router.patch("/hrms/sub-departments/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(hrmsSubDepartmentsTable)
    .where(eq(hrmsSubDepartmentsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Sub-department not found" });
    return;
  }
  const parsed = insertHrmsSubDepartmentSchema.safeParse({
    ...existing,
    ...req.body,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  // Moving a team to another department would strand every employee already
  // filed under it — their department would no longer match their team, which
  // is exactly what `subDepartmentMismatch` exists to prevent on the way in.
  if (parsed.data.departmentId !== existing.departmentId) {
    const [{ count }] = (await db.execute(sql`
      SELECT count(*)::int AS count FROM employees WHERE sub_department_id = ${id}
    `)).rows as { count: number }[];
    if (count > 0) {
      res.status(409).json({
        error: `${count} employee${count === 1 ? " is" : "s are"} filed under this sub-department, so it cannot be moved to another department. Retire it and create a new one instead.`,
      });
      return;
    }
  }
  try {
    const [updated] = await db
      .update(hrmsSubDepartmentsTable)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(hrmsSubDepartmentsTable.id, id))
      .returning();
    res.json(updated);
  } catch (err: any) {
    if (err?.cause?.code === "23505" || err?.code === "23505") {
      res.status(409).json({
        error: "That department already has a sub-department with this name.",
      });
      return;
    }
    throw err;
  }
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

/**
 * Editing a grade's code, level or ordering is employee administration and
 * rides on the module grant; editing its band is not, so `monthlyBand` is
 * dropped from the payload for readers who cannot see bands.
 *
 * Dropped rather than rejected: those readers are sent `monthlyBand: null` on
 * every read, so a form they submit will faithfully echo that null back. Were
 * it honoured, opening the grade editor and saving an unrelated field would
 * silently erase the pay scale.
 */
router.patch("/hrms/grades/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(hrmsGradesTable)
    .where(eq(hrmsGradesTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Grade not found" });
    return;
  }
  const withComp = canReadCompensation(req.user!);
  const incoming = { ...req.body };
  if (!withComp) delete incoming.monthlyBand;
  const parsed = insertHrmsGradeSchema.safeParse({ ...existing, ...incoming });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const [updated] = await db
      .update(hrmsGradesTable)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(hrmsGradesTable.id, id))
      .returning();
    res.json({ ...updated, monthlyBand: withComp ? updated.monthlyBand : null });
  } catch (err: any) {
    if (err?.cause?.code === "23505" || err?.code === "23505") {
      res.status(409).json({ error: "A grade with that code already exists." });
      return;
    }
    throw err;
  }
});

// ─── Employment history ────────────────────────────────────────────────

const TODAY = () => new Date().toISOString().slice(0, 10);

/** The calendar day before `d`, as YYYY-MM-DD. */
function dayBefore(d: string): string {
  const t = new Date(d + "T00:00:00");
  t.setDate(t.getDate() - 1);
  return t.toISOString().slice(0, 10);
}

const isDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The period currently in force for an employee, if any. */
async function openPeriod(employeeId: number) {
  const [row] = await db
    .select()
    .from(employeeEmploymentHistoryTable)
    .where(
      and(
        eq(employeeEmploymentHistoryTable.employeeId, employeeId),
        isNull(employeeEmploymentHistoryTable.endDate),
      ),
    )
    .orderBy(desc(employeeEmploymentHistoryTable.startDate))
    .limit(1);
  return row ?? null;
}

type EmploymentSnapshot = {
  employmentType: string;
  departmentId: number | null;
  subDepartmentId: number | null;
  gradeId: number | null;
  position: string | null;
};

const snapshotOf = (r: any): EmploymentSnapshot => ({
  employmentType: r.employmentType,
  departmentId: r.departmentId ?? null,
  subDepartmentId: r.subDepartmentId ?? null,
  gradeId: r.gradeId ?? null,
  position: r.position ?? null,
});

/**
 * The label for a transition, when the caller did not supply one.
 *
 * A type change is named after what the person is coming FROM, because that is
 * the question the directory is actually asked — "was this person an intern
 * before?" — and the destination is already on the new row.
 */
function describeChange(
  before: EmploymentSnapshot,
  after: EmploymentSnapshot,
): string {
  if (before.employmentType !== after.employmentType)
    return `Converted from ${before.employmentType}`;
  if (before.gradeId !== after.gradeId) return "Grade change";
  if (
    before.departmentId !== after.departmentId ||
    before.subDepartmentId !== after.subDepartmentId
  )
    return "Transfer";
  return "Position change";
}

/**
 * Record that an employee's engagement changed: close the period in force and
 * open a new one from `effectiveDate`.
 *
 * Called by the employee PATCH handler rather than left to the user, so the
 * history is complete by construction — an HR clerk who edits someone's type
 * from ICS to FTE has recorded the conversion whether or not they knew this
 * table exists.
 *
 * Never allowed to fail the request that triggered it. The employee update is
 * the thing the user asked for and it has already committed; losing an audit
 * row is worth strictly less than rejecting a save that already happened.
 */
async function recordTransition(
  employeeId: number,
  before: EmploymentSnapshot,
  after: EmploymentSnapshot,
  effectiveDate: string,
  changeReason?: string,
): Promise<void> {
  try {
    const current = await openPeriod(employeeId);
    if (current) {
      // A transition dated on or before the period's own start is a
      // correction of that period, not a new one — closing it would leave a
      // zero-or-negative-length row in the history.
      if (effectiveDate <= current.startDate) {
        await db
          .update(employeeEmploymentHistoryTable)
          .set({ ...after, updatedAt: new Date() })
          .where(eq(employeeEmploymentHistoryTable.id, current.id));
        return;
      }
      await db
        .update(employeeEmploymentHistoryTable)
        .set({ endDate: dayBefore(effectiveDate), updatedAt: new Date() })
        .where(eq(employeeEmploymentHistoryTable.id, current.id));
    }
    await db.insert(employeeEmploymentHistoryTable).values({
      employeeId,
      ...after,
      startDate: effectiveDate,
      changeReason: changeReason || describeChange(before, after),
    });
  } catch (err) {
    console.error("[hrms] failed to record employment transition", err);
  }
}

const historySelect = {
  id: employeeEmploymentHistoryTable.id,
  employeeId: employeeEmploymentHistoryTable.employeeId,
  employmentType: employeeEmploymentHistoryTable.employmentType,
  departmentId: employeeEmploymentHistoryTable.departmentId,
  departmentName: hrmsDepartmentsTable.name,
  subDepartmentId: employeeEmploymentHistoryTable.subDepartmentId,
  subDepartmentName: hrmsSubDepartmentsTable.name,
  gradeId: employeeEmploymentHistoryTable.gradeId,
  gradeCode: hrmsGradesTable.code,
  position: employeeEmploymentHistoryTable.position,
  startDate: employeeEmploymentHistoryTable.startDate,
  endDate: employeeEmploymentHistoryTable.endDate,
  changeReason: employeeEmploymentHistoryTable.changeReason,
  remark: employeeEmploymentHistoryTable.remark,
  createdAt: employeeEmploymentHistoryTable.createdAt,
};

function historyQuery() {
  return db
    .select(historySelect)
    .from(employeeEmploymentHistoryTable)
    .leftJoin(
      hrmsDepartmentsTable,
      eq(employeeEmploymentHistoryTable.departmentId, hrmsDepartmentsTable.id),
    )
    .leftJoin(
      hrmsSubDepartmentsTable,
      eq(
        employeeEmploymentHistoryTable.subDepartmentId,
        hrmsSubDepartmentsTable.id,
      ),
    )
    .leftJoin(
      hrmsGradesTable,
      eq(employeeEmploymentHistoryTable.gradeId, hrmsGradesTable.id),
    );
}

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
  const mismatch = await subDepartmentMismatch(
    parsed.data.departmentId,
    parsed.data.subDepartmentId,
  );
  if (mismatch) {
    res.status(400).json({ error: mismatch });
    return;
  }
  try {
    const [created] = await db
      .insert(employeesTable)
      .values(parsed.data)
      .returning();
    // Open the first employment period straight away, so a later conversion
    // has something to close and the person's history starts at day one
    // rather than at whenever someone first edited them.
    try {
      await db.insert(employeeEmploymentHistoryTable).values({
        employeeId: created.id,
        ...snapshotOf(created),
        startDate: created.joinDate ?? TODAY(),
        changeReason: "Joined",
      });
    } catch (histErr) {
      console.error("[hrms] failed to open initial employment period", histErr);
    }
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
  //
  // `effectiveDate` and `changeReason` are about the transition, not the
  // employee, so they are pulled out before the merge — leaving them in would
  // put unknown keys into the insert schema's input.
  const { effectiveDate, changeReason, ...employeeBody } = req.body ?? {};
  const merged = { ...existing, ...employeeBody };
  const parsed = insertEmployeeSchema.safeParse(merged);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const mismatch = await subDepartmentMismatch(
    parsed.data.departmentId,
    parsed.data.subDepartmentId,
  );
  if (mismatch) {
    res.status(400).json({ error: mismatch });
    return;
  }
  try {
    await db
      .update(employeesTable)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(employeesTable.id, id));

    // An ICS-to-FTE or Intern-to-FTE conversion, a transfer, a promotion or a
    // regrade all land here as a plain field edit. Detecting them by diff is
    // what lets the directory hold one row per person while still answering
    // "what were they before?".
    const before = snapshotOf(existing);
    const after = snapshotOf(parsed.data);
    const changed = HISTORY_TRACKED_FIELDS.some(
      (f) => before[f] !== after[f],
    );
    if (changed) {
      await recordTransition(
        id,
        before,
        after,
        isDate(effectiveDate) ? effectiveDate : TODAY(),
        typeof changeReason === "string" ? changeReason : undefined,
      );
    }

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
  // Close the period in force on the exit date, so the history has no row
  // left hanging open for someone who has left.
  try {
    const current = await openPeriod(id);
    if (current) {
      await db
        .update(employeeEmploymentHistoryTable)
        .set({
          endDate: exitDate < current.startDate ? current.startDate : exitDate,
          changeReason: current.changeReason ?? "Joined",
          updatedAt: new Date(),
        })
        .where(eq(employeeEmploymentHistoryTable.id, current.id));
    }
  } catch (err) {
    console.error("[hrms] failed to close employment period on exit", err);
  }
  res.json({ ok: true, exitDate });
});

/**
 * The employment periods of one person, newest first.
 *
 * Employees created before this table existed have no rows at all, so the
 * handler synthesises the period their `employees` row implies rather than
 * returning an empty list — an established employee showing "no history" would
 * read as a data-loss bug. `synthetic: true` marks it so the client can say it
 * was inferred, and it is not written to the database.
 */
router.get("/hrms/employees/:id/history", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [employee] = await baseQuery().where(eq(employeesTable.id, id));
  if (!employee) {
    res.status(404).json({ error: "Employee not found" });
    return;
  }
  const rows = await historyQuery()
    .where(eq(employeeEmploymentHistoryTable.employeeId, id))
    .orderBy(desc(employeeEmploymentHistoryTable.startDate));
  if (rows.length > 0) {
    res.json(rows.map((r) => ({ ...r, synthetic: false })));
    return;
  }
  res.json([
    {
      id: null,
      employeeId: id,
      employmentType: employee.employmentType,
      departmentId: employee.departmentId,
      departmentName: employee.departmentName,
      subDepartmentId: employee.subDepartmentId,
      subDepartmentName: employee.subDepartmentName,
      gradeId: employee.gradeId,
      gradeCode: employee.gradeCode,
      position: employee.position,
      startDate: employee.joinDate,
      endDate: employee.exitDate,
      changeReason: "Joined",
      remark: null,
      createdAt: employee.createdAt,
      synthetic: true,
    },
  ]);
});

/**
 * Add a period by hand. This is the backfill path: periods that predate the
 * system, or an ICS term that was served before the person was ever entered
 * here, cannot be produced by diffing edits.
 */
router.post("/hrms/employees/:id/history", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [employee] = await db
    .select()
    .from(employeesTable)
    .where(eq(employeesTable.id, id));
  if (!employee) {
    res.status(404).json({ error: "Employee not found" });
    return;
  }
  const parsed = insertEmployeeEmploymentHistorySchema.safeParse({
    ...req.body,
    employeeId: id,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  // At most one period may be open at a time, or "what is this person now?"
  // has two answers. A second open period is rejected rather than silently
  // closing the first, because which one is current is the caller's call.
  if (!parsed.data.endDate) {
    const current = await openPeriod(id);
    if (current) {
      res.status(409).json({
        error:
          "This employee already has an open period. Give the new period an end date, or close the existing one first.",
      });
      return;
    }
  }
  const [created] = await db
    .insert(employeeEmploymentHistoryTable)
    .values(parsed.data)
    .returning();
  const [row] = await historyQuery().where(
    eq(employeeEmploymentHistoryTable.id, created.id),
  );
  res.status(201).json({ ...row, synthetic: false });
});

/** Correct a recorded period — a mistyped date or the wrong reason. */
router.patch("/hrms/employees/history/:historyId", async (req, res): Promise<void> => {
  const historyId = Number(req.params.historyId);
  if (!Number.isInteger(historyId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(employeeEmploymentHistoryTable)
    .where(eq(employeeEmploymentHistoryTable.id, historyId));
  if (!existing) {
    res.status(404).json({ error: "Employment period not found" });
    return;
  }
  const parsed = insertEmployeeEmploymentHistorySchema.safeParse({
    ...existing,
    ...req.body,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  await db
    .update(employeeEmploymentHistoryTable)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(employeeEmploymentHistoryTable.id, historyId));
  const [row] = await historyQuery().where(
    eq(employeeEmploymentHistoryTable.id, historyId),
  );
  res.json({ ...row, synthetic: false });
});

/** Remove a period entered in error. The employee row is untouched. */
router.delete("/hrms/employees/history/:historyId", async (req, res): Promise<void> => {
  const historyId = Number(req.params.historyId);
  if (!Number.isInteger(historyId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deleted] = await db
    .delete(employeeEmploymentHistoryTable)
    .where(eq(employeeEmploymentHistoryTable.id, historyId))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Employment period not found" });
    return;
  }
  res.json({ ok: true });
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
