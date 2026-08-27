import { Router, type IRouter } from "express";
import { eq, desc, sql } from "drizzle-orm";
import {
  db,
  hrmsRecruitmentRequestsTable,
  hrmsDepartmentsTable,
  hrmsGradesTable,
  employeesTable,
  insertHrmsRecruitmentRequestSchema,
  daysToFill,
} from "@workspace/db";
import { requireModule } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hrms/recruitment", requireModule("hrms"));

const selectShape = {
  id: hrmsRecruitmentRequestsTable.id,
  rrfNo: hrmsRecruitmentRequestsTable.rrfNo,
  position: hrmsRecruitmentRequestsTable.position,
  departmentId: hrmsRecruitmentRequestsTable.departmentId,
  departmentName: hrmsDepartmentsTable.name,
  gradeId: hrmsRecruitmentRequestsTable.gradeId,
  gradeCode: hrmsGradesTable.code,
  level: hrmsRecruitmentRequestsTable.level,
  employmentType: hrmsRecruitmentRequestsTable.employmentType,
  headcount: hrmsRecruitmentRequestsTable.headcount,
  requestedDate: hrmsRecruitmentRequestsTable.requestedDate,
  status: hrmsRecruitmentRequestsTable.status,
  closedDate: hrmsRecruitmentRequestsTable.closedDate,
  filledEmployeeId: hrmsRecruitmentRequestsTable.filledEmployeeId,
  filledEmployeeName: employeesTable.fullName,
  filledEmployeeCode: employeesTable.empCode,
  filledName: hrmsRecruitmentRequestsTable.filledName,
  requestedBy: hrmsRecruitmentRequestsTable.requestedBy,
  remark: hrmsRecruitmentRequestsTable.remark,
  createdAt: hrmsRecruitmentRequestsTable.createdAt,
  updatedAt: hrmsRecruitmentRequestsTable.updatedAt,
};

function baseQuery() {
  return db
    .select(selectShape)
    .from(hrmsRecruitmentRequestsTable)
    .leftJoin(
      hrmsDepartmentsTable,
      eq(hrmsRecruitmentRequestsTable.departmentId, hrmsDepartmentsTable.id),
    )
    .leftJoin(
      hrmsGradesTable,
      eq(hrmsRecruitmentRequestsTable.gradeId, hrmsGradesTable.id),
    )
    .leftJoin(
      employeesTable,
      eq(hrmsRecruitmentRequestsTable.filledEmployeeId, employeesTable.id),
    );
}

type Row = {
  requestedDate: string | null;
  closedDate: string | null;
  status: string;
  filledEmployeeName: string | null;
  filledName: string | null;
  gradeCode: string | null;
  level: string | null;
} & Record<string, unknown>;

/** Time-to-fill is derived on read so it can never disagree with the dates. */
function shape(r: Row) {
  return {
    ...r,
    daysToFill: daysToFill(r.requestedDate, r.closedDate),
    /**
     * One field for the client to render, resolved server-side so every page
     * agrees on which of the two sources wins. The linked employee always
     * takes precedence: it is the live record, so it follows a legal name
     * change, while the typed name is a snapshot of what was known at offer.
     */
    filledByName: r.filledEmployeeName ?? r.filledName ?? null,
    filledByLinked: r.filledEmployeeName != null,
    /**
     * One field for the client to render. The linked grade wins; the old free
     * text `level` is the fallback, so requests raised before grades were
     * available here still show what they were raised for.
     */
    gradeLabel: r.gradeCode ?? r.level ?? null,
  };
}

router.get("/hrms/recruitment/requests", async (req, res): Promise<void> => {
  const rows = await baseQuery().orderBy(
    desc(hrmsRecruitmentRequestsTable.requestedDate),
  );
  const status = req.query["status"];
  const shaped = rows.map((r) => shape(r as Row));
  res.json(
    typeof status === "string" && status
      ? shaped.filter((r) => r.status === status)
      : shaped,
  );
});

router.get("/hrms/recruitment/requests/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [row] = await baseQuery().where(eq(hrmsRecruitmentRequestsTable.id, id));
  if (!row) {
    res.status(404).json({ error: "Request not found" });
    return;
  }
  res.json(shape(row as Row));
});

router.post("/hrms/recruitment/requests", async (req, res): Promise<void> => {
  const parsed = insertHrmsRecruitmentRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db
    .insert(hrmsRecruitmentRequestsTable)
    .values(parsed.data)
    .returning();
  const [row] = await baseQuery().where(
    eq(hrmsRecruitmentRequestsTable.id, created.id),
  );
  res.status(201).json(shape(row as Row));
});

router.patch("/hrms/recruitment/requests/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(hrmsRecruitmentRequestsTable)
    .where(eq(hrmsRecruitmentRequestsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Request not found" });
    return;
  }
  const merged = { ...existing, ...req.body };
  // Closing a request stamps the close date if the caller didn't supply one,
  // so time-to-fill is never left uncomputable by accident.
  if (
    merged.status === "completed" &&
    !merged.closedDate &&
    existing.status !== "completed"
  ) {
    merged.closedDate = new Date().toISOString().slice(0, 10);
  }
  const parsed = insertHrmsRecruitmentRequestSchema.safeParse(merged);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  await db
    .update(hrmsRecruitmentRequestsTable)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(hrmsRecruitmentRequestsTable.id, id));
  const [row] = await baseQuery().where(eq(hrmsRecruitmentRequestsTable.id, id));
  res.json(shape(row as Row));
});

router.delete("/hrms/recruitment/requests/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deleted] = await db
    .delete(hrmsRecruitmentRequestsTable)
    .where(eq(hrmsRecruitmentRequestsTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Request not found" });
    return;
  }
  res.json({ ok: true });
});

/**
 * Employees who joined but aren't linked to any recruitment request, and
 * completed requests with nobody attached. Surfacing both sides makes the
 * recruitment→employee link easy to close without hunting.
 */
router.get("/hrms/recruitment/unlinked", async (_req, res): Promise<void> => {
  const requests = await db
    .select({
      id: hrmsRecruitmentRequestsTable.id,
      rrfNo: hrmsRecruitmentRequestsTable.rrfNo,
      position: hrmsRecruitmentRequestsTable.position,
      departmentName: hrmsDepartmentsTable.name,
      requestedDate: hrmsRecruitmentRequestsTable.requestedDate,
    })
    .from(hrmsRecruitmentRequestsTable)
    .leftJoin(
      hrmsDepartmentsTable,
      eq(hrmsRecruitmentRequestsTable.departmentId, hrmsDepartmentsTable.id),
    )
    .where(
      sql`${hrmsRecruitmentRequestsTable.status} = 'completed'
          AND ${hrmsRecruitmentRequestsTable.filledEmployeeId} IS NULL`,
    );
  res.json({ completedWithoutEmployee: requests });
});

/** KPI + chart aggregates for the Hiring tab. */
router.get("/hrms/recruitment/summary", async (_req, res): Promise<void> => {
  const byStatus = await db.execute(sql`
    SELECT status, count(*)::int AS count
    FROM hrms_recruitment_requests GROUP BY status
  `);
  const byDepartment = await db.execute(sql`
    SELECT d.name AS department, count(*)::int AS count
    FROM hrms_recruitment_requests r
    LEFT JOIN hrms_departments d ON d.id = r.department_id
    GROUP BY d.name ORDER BY count(*) DESC
  `);
  const byLevel = await db.execute(sql`
    SELECT level, count(*)::int AS count
    FROM hrms_recruitment_requests GROUP BY level
  `);
  const avgFill = await db.execute(sql`
    SELECT ROUND(AVG(closed_date - requested_date))::int AS avg_days
    FROM hrms_recruitment_requests
    WHERE status='completed' AND closed_date IS NOT NULL AND requested_date IS NOT NULL
  `);
  res.json({
    byStatus: byStatus.rows ?? byStatus,
    byDepartment: byDepartment.rows ?? byDepartment,
    byLevel: byLevel.rows ?? byLevel,
    avgDaysToFill: (avgFill.rows ?? avgFill)[0]?.avg_days ?? null,
  });
});

export default router;
