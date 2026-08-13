/**
 * Hand-written HRMS fetch client, matching the convention used by
 * hse-api.ts / auth-api.ts. Deliberately NOT routed through the Orval
 * codegen pipeline — regenerating that currently deletes fields (see
 * CLAUDE.md), so new modules stay hand-maintained until the spec is resynced.
 */

export type EmploymentType = "FTE" | "ICS" | "Intern";
export type Gender = "Male" | "Female";

export interface HrmsDepartment {
  id: number;
  name: string;
  sortOrder: number;
  active: number;
}

export interface HrmsGrade {
  id: number;
  code: string;
  level: string | null;
  monthlyBand: string | null;
  sortOrder: number;
}

export interface Employee {
  id: number;
  empCode: string;
  fullName: string;
  nric: string | null;
  dateOfBirth: string | null;
  gender: Gender | null;
  education: string | null;
  departmentId: number | null;
  departmentName: string | null;
  gradeId: number | null;
  gradeCode: string | null;
  gradeLevel: string | null;
  monthlyBand: string | null;
  position: string | null;
  employmentType: EmploymentType;
  location: string | null;
  joinDate: string | null;
  exitDate: string | null;
  exitReason: string | null;
  email: string | null;
  phone: string | null;
  photo: string | null;
  /** Derived server-side from dateOfBirth — never stored. */
  age: number | null;
  /** Derived server-side: true while exitDate is null. */
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type EmployeeInput = Partial<
  Omit<Employee, "id" | "age" | "active" | "createdAt" | "updatedAt" | "departmentName" | "gradeCode" | "gradeLevel" | "monthlyBand">
> & { empCode: string; fullName: string; employmentType: EmploymentType };

class HrmsApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new HrmsApiError(
      res.status,
      body?.error || `Request failed (${res.status})`,
    );
  }
  return body as T;
}

export function listDepartments(): Promise<HrmsDepartment[]> {
  return request<HrmsDepartment[]>("/api/hrms/departments");
}

export function listGrades(): Promise<HrmsGrade[]> {
  return request<HrmsGrade[]>("/api/hrms/grades");
}

export function listEmployees(includeExited = false): Promise<Employee[]> {
  return request<Employee[]>(
    `/api/hrms/employees${includeExited ? "?includeExited=true" : ""}`,
  );
}

export function getEmployee(id: number): Promise<Employee> {
  return request<Employee>(`/api/hrms/employees/${id}`);
}

export function createEmployee(input: EmployeeInput): Promise<Employee> {
  return request<Employee>("/api/hrms/employees", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateEmployee(
  id: number,
  input: Partial<EmployeeInput>,
): Promise<Employee> {
  return request<Employee>(`/api/hrms/employees/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

/** Records an exit date rather than deleting — history must survive. */
export function exitEmployee(
  id: number,
  exitDate?: string,
  exitReason?: string,
): Promise<{ ok: boolean; exitDate: string }> {
  return request(`/api/hrms/employees/${id}`, {
    method: "DELETE",
    body: JSON.stringify({ exitDate, exitReason }),
  });
}

export interface LinkCandidate {
  employee_id: number;
  emp_code: string;
  full_name: string;
  manpower_user_id: number | null;
  manpower_user_name: string | null;
  hse_manpower_id: number | null;
  hse_manpower_name: string | null;
}

export function listLinkCandidates(): Promise<LinkCandidate[]> {
  return request<LinkCandidate[]>("/api/hrms/employees/link/candidates");
}

export function listMissingNric(): Promise<
  { id: number; empCode: string; fullName: string }[]
> {
  return request("/api/hrms/employees/link/missing-nric");
}

// ─── Training ──────────────────────────────────────────────────────────

export type TrainingStatus =
  | "completed"
  | "in_progress"
  | "planned"
  | "not_required";
export type SessionStatus = "planned" | "completed" | "cancelled";

export const TRAINING_STATUS_CODE: Record<TrainingStatus, string> = {
  completed: "C",
  in_progress: "I",
  planned: "P",
  not_required: "N",
};
export const TRAINING_STATUS_LABEL: Record<TrainingStatus, string> = {
  completed: "Completed",
  in_progress: "In Progress",
  planned: "Planned",
  not_required: "Not Required",
};

export interface HrmsCourse {
  id: number;
  code: string;
  name: string;
  shortName: string | null;
  category: string | null;
  hours: number | null;
  requiredDepartmentIds: number[] | null;
  hseCertificateKey: string | null;
  validityMonths: number | null;
  active: number;
}

export interface TrainingSession {
  id: number;
  courseId: number | null;
  courseName: string | null;
  courseCategory: string | null;
  title: string;
  sessionDate: string | null;
  status: SessionStatus;
  trainer: string | null;
  hours: string | null;
  cost: string | null;
  budget: string | null;
  departmentScope: string | null;
  notes: string | null;
  attendeeCount: number;
}

export interface MatrixCell {
  courseId: number;
  status: TrainingStatus | null;
  completedDate: string | null;
  expiryDate: string | null;
  /** Course applies to this employee's department. */
  required: boolean;
  /** Required but not yet completed — a genuine training gap. */
  gap: boolean;
}

export interface MatrixRow {
  employeeId: number;
  empCode: string;
  fullName: string;
  departmentName: string | null;
  position: string | null;
  cells: MatrixCell[];
}

export interface ExpiringCertificate {
  employee_id: number;
  emp_code: string;
  full_name: string;
  nric: string | null;
  department_name: string | null;
  course_code: string;
  course_name: string;
  hse_certificate_key: string | null;
  completed_date: string | null;
  expiry_date: string;
  days_remaining: number;
}

export function listCourses(): Promise<HrmsCourse[]> {
  return request<HrmsCourse[]>("/api/hrms/courses");
}

export function createCourse(input: Partial<HrmsCourse>): Promise<HrmsCourse> {
  return request<HrmsCourse>("/api/hrms/courses", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateCourse(
  id: number,
  input: Partial<HrmsCourse>,
): Promise<HrmsCourse> {
  return request<HrmsCourse>(`/api/hrms/courses/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function listSessions(status?: SessionStatus): Promise<TrainingSession[]> {
  return request<TrainingSession[]>(
    `/api/hrms/training/sessions${status ? `?status=${status}` : ""}`,
  );
}

export function createSession(
  input: Partial<TrainingSession>,
): Promise<TrainingSession> {
  return request<TrainingSession>("/api/hrms/training/sessions", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateSession(
  id: number,
  input: Partial<TrainingSession>,
): Promise<TrainingSession> {
  return request<TrainingSession>(`/api/hrms/training/sessions/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

/** Attendees are employee ids — never names — so hours land on a real person. */
export function recordAttendance(
  sessionId: number,
  employeeIds: number[],
): Promise<{ added: number }> {
  return request(`/api/hrms/training/sessions/${sessionId}/attendance`, {
    method: "POST",
    body: JSON.stringify({ employeeIds }),
  });
}

export function getMatrix(): Promise<{
  courses: HrmsCourse[];
  rows: MatrixRow[];
}> {
  return request("/api/hrms/training/matrix");
}

export function listExpiring(days = 90): Promise<ExpiringCertificate[]> {
  return request<ExpiringCertificate[]>(
    `/api/hrms/training/expiring?days=${days}`,
  );
}

export function getTrainingSummary(): Promise<{
  byDepartment: {
    department: string | null;
    completed: number;
    in_progress: number;
    planned: number;
    actual_hours: number;
  }[];
  byCategory: { category: string | null; spent: string; budget: string }[];
}> {
  return request("/api/hrms/training/summary");
}

// ─── Recruitment ───────────────────────────────────────────────────────

export type RecruitmentStatus =
  | "open"
  | "completed"
  | "on_hold"
  | "not_completed"
  | "cancelled";

/** Display labels; the DB stores the underscored form. */
export const RECRUITMENT_STATUS_LABEL: Record<RecruitmentStatus, string> = {
  open: "Open",
  completed: "Completed",
  on_hold: "On Hold",
  not_completed: "Not Completed",
  cancelled: "Cancelled",
};

export const RECRUITMENT_LEVELS = [
  "Top Management",
  "Executive",
  "Non Executive",
] as const;

export interface RecruitmentRequest {
  id: number;
  rrfNo: string;
  position: string;
  departmentId: number | null;
  departmentName: string | null;
  level: string | null;
  headcount: number;
  requestedDate: string | null;
  status: RecruitmentStatus;
  closedDate: string | null;
  filledEmployeeId: number | null;
  filledEmployeeName: string | null;
  filledEmployeeCode: string | null;
  requestedBy: string | null;
  remark: string | null;
  /** Derived server-side from requestedDate → closedDate. */
  daysToFill: number | null;
}

export function listRequests(status?: RecruitmentStatus): Promise<RecruitmentRequest[]> {
  return request<RecruitmentRequest[]>(
    `/api/hrms/recruitment/requests${status ? `?status=${status}` : ""}`,
  );
}

export function createRequest(
  input: Partial<RecruitmentRequest>,
): Promise<RecruitmentRequest> {
  return request<RecruitmentRequest>("/api/hrms/recruitment/requests", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateRequest(
  id: number,
  input: Partial<RecruitmentRequest>,
): Promise<RecruitmentRequest> {
  return request<RecruitmentRequest>(`/api/hrms/recruitment/requests/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteRequest(id: number): Promise<{ ok: boolean }> {
  return request(`/api/hrms/recruitment/requests/${id}`, { method: "DELETE" });
}

export function getRecruitmentSummary(): Promise<{
  byStatus: { status: RecruitmentStatus; count: number }[];
  byDepartment: { department: string | null; count: number }[];
  byLevel: { level: string | null; count: number }[];
  avgDaysToFill: number | null;
}> {
  return request("/api/hrms/recruitment/summary");
}

export function getUnlinkedRequests(): Promise<{
  completedWithoutEmployee: {
    id: number;
    rrfNo: string;
    position: string;
    departmentName: string | null;
    requestedDate: string | null;
  }[];
}> {
  return request("/api/hrms/recruitment/unlinked");
}

// ─── Satisfaction surveys ──────────────────────────────────────────────

export type SurveyStatus = "draft" | "open" | "closed";

/** Server refuses to report a department breakdown below this many responses. */
export const MIN_REPORTABLE_RESPONSES = 4;

export interface SurveyRound {
  id: number;
  name: string;
  periodLabel: string;
  startDate: string | null;
  endDate: string | null;
  status: SurveyStatus;
  notes: string | null;
  recordedNps: number | null;
  recordedEsi: string | null;
  recordedRespondents: number | null;
  responses: number;
  promoters: number;
  passives: number;
  detractors: number;
  nps: number | null;
  esi: number | null;
  /** "computed" from real responses, or "recorded" historical aggregate. */
  source: "computed" | "recorded";
  responseRate: number | null;
}

export interface DepartmentScore {
  department: string | null;
  responses: number;
  reportable: boolean;
  suppressedReason: string | null;
  nps: number | null;
  esi: number | null;
}

export function listSurveyRounds(): Promise<SurveyRound[]> {
  return request<SurveyRound[]>("/api/hrms/survey/rounds");
}

export function createSurveyRound(
  input: Partial<SurveyRound>,
): Promise<SurveyRound> {
  return request<SurveyRound>("/api/hrms/survey/rounds", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateSurveyRound(
  id: number,
  input: Partial<SurveyRound>,
): Promise<SurveyRound> {
  return request<SurveyRound>(`/api/hrms/survey/rounds/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function submitResponse(input: {
  roundId: number;
  employeeId?: number | null;
  npsScore?: number | null;
  esiScore?: number | null;
  comment?: string | null;
}): Promise<unknown> {
  return request("/api/hrms/survey/responses", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getRoundByDepartment(id: number): Promise<DepartmentScore[]> {
  return request<DepartmentScore[]>(
    `/api/hrms/survey/rounds/${id}/by-department`,
  );
}

export function getOutstanding(
  id: number,
): Promise<{ id: number; emp_code: string; full_name: string; department_name: string | null }[]> {
  return request(`/api/hrms/survey/rounds/${id}/outstanding`);
}

export function getRoundComments(id: number): Promise<string[]> {
  return request<string[]>(`/api/hrms/survey/rounds/${id}/comments`);
}

// ─── Cross-module linking ──────────────────────────────────────────────

export type LinkTarget = "hse_manpower" | "manpower_users" | "manpower";

export const LINK_TARGET_LABEL: Record<LinkTarget, string> = {
  hse_manpower: "HSE Manpower Registry",
  manpower_users: "Worker Portal Account",
  manpower: "Contract Manpower",
};

export interface LinkSuggestion {
  target: LinkTarget;
  target_id: number;
  target_name: string | null;
  employee_id: number;
  emp_code: string;
  full_name: string;
  /** "nric" is an exact match; "name" is only a suggestion. */
  matched_on: "nric" | "name";
  confidence: number;
}

export interface LinkStatus {
  employees: number;
  employees_without_nric: number;
  hse_total: number;
  hse_linked: number;
  hse_without_nric: number;
  mu_total: number;
  mu_linked: number;
  mp_total: number;
  mp_linked: number;
}

export function listLinkSuggestions(): Promise<LinkSuggestion[]> {
  return request<LinkSuggestion[]>("/api/hrms/linking/suggestions");
}

export function getLinkStatus(): Promise<LinkStatus> {
  return request<LinkStatus>("/api/hrms/linking/status");
}

export function applyLink(
  target: LinkTarget,
  targetId: number,
  employeeId: number | null,
): Promise<{ ok: boolean }> {
  return request("/api/hrms/linking/apply", {
    method: "POST",
    body: JSON.stringify({ target, targetId, employeeId }),
  });
}

export interface HseCertificateComparison {
  hse_manpower_id: number;
  hse_name: string;
  employee_id: number;
  employee_name: string;
  certificate_key: string;
  course_name: string;
  training_completed: string | null;
  training_expiry: string | null;
}

export function listHseCertificateComparison(): Promise<HseCertificateComparison[]> {
  return request<HseCertificateComparison[]>("/api/hrms/linking/hse-certificates");
}

// ─── Training targets (per department, per year) ───────────────────────

export interface TrainingTarget {
  department_id: number;
  department: string;
  year: number;
  target_hours: number;
}

export function listTrainingTargets(year?: number): Promise<TrainingTarget[]> {
  return request<TrainingTarget[]>(
    `/api/hrms/dashboard/targets${year ? `?year=${year}` : ""}`,
  );
}

export function setTrainingTarget(
  departmentId: number,
  year: number,
  targetHours: number,
): Promise<{ ok: boolean }> {
  return request("/api/hrms/dashboard/targets", {
    method: "PUT",
    body: JSON.stringify({ departmentId, year, targetHours }),
  });
}
