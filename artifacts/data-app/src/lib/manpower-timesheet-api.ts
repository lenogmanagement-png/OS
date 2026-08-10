export interface TimesheetPeriod {
  id: number;
  manpowerUserId: number;
  dateStart: string;
  dateEnd: string;
  srfRef: string | null;
  location: string | null;
  client: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TimesheetEntry {
  id: number;
  periodId: number;
  date: string;
  timeIn: string | null;
  timeOut: string | null;
  isPublicHoliday: boolean;
  normalHours: string | null;
  normalOtHours: string | null;
  sunPhOtHours: string | null;
  workDescription: string | null;
  endUserSignRemark: string | null;
}

export const LEAVE_TYPES = [
  "Annual",
  "Compassionate",
  "Maternity/Paternity",
  "Unpaid",
] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export interface LeaveApplication {
  id: number;
  manpowerUserId: number;
  leaveType: LeaveType;
  dateFrom: string;
  dateTo: string;
  totalDays: string;
  remark: string | null;
  status: "active" | "cancellation_requested";
  cancellationRemark: string | null;
  annualLeaveBalance: string | null;
  compassionateLeaveBalance: string | null;
  maternityPaternityLeaveBalance: string | null;
  dateApplied: string;
}

export interface LeaveBalance {
  Annual: number;
  Compassionate: number;
  "Maternity/Paternity": number;
}

export interface TimesheetPeriodDetail extends TimesheetPeriod {
  entries: TimesheetEntry[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as T;
}

export const listTimesheetPeriods = () =>
  request<TimesheetPeriod[]>("/api/manpower/timesheet-periods");

export const createTimesheetPeriod = (input: {
  dateStart: string;
  dateEnd: string;
  srfRef?: string | null;
  location?: string | null;
  client?: string | null;
}) =>
  request<TimesheetPeriod>("/api/manpower/timesheet-periods", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const getTimesheetPeriod = (id: number) =>
  request<TimesheetPeriodDetail>(`/api/manpower/timesheet-periods/${id}`);

export const deleteTimesheetPeriod = (id: number) =>
  request<void>(`/api/manpower/timesheet-periods/${id}`, { method: "DELETE" });

export const updateTimesheetPeriod = (
  id: number,
  patch: Partial<
    Pick<
      TimesheetPeriod,
      "srfRef" | "location" | "client" | "dateStart" | "dateEnd"
    >
  >,
) =>
  request<TimesheetPeriod>(`/api/manpower/timesheet-periods/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });

export const upsertTimesheetEntry = (
  periodId: number,
  date: string,
  patch: Partial<Omit<TimesheetEntry, "id" | "periodId" | "date">>,
) =>
  request<TimesheetEntry>(
    `/api/manpower/timesheet-periods/${periodId}/entries/${date}`,
    { method: "PUT", body: JSON.stringify(patch) },
  );

export const getMyContract = () =>
  request<{ id: number; ctrNumber: string | null } | null>(
    "/api/manpower/my-contract",
  );

export const listLeaveApplications = () =>
  request<LeaveApplication[]>("/api/manpower/leave-applications");

export const getLeaveBalance = () =>
  request<LeaveBalance>("/api/manpower/leave-balance");

export const createLeaveApplication = (input: {
  leaveType: LeaveType;
  dateFrom: string;
  dateTo: string;
  totalDays: string;
  remark?: string | null;
}) =>
  request<LeaveApplication>("/api/manpower/leave-applications", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const requestLeaveCancellation = (id: number, remark: string) =>
  request<LeaveApplication>(
    `/api/manpower/leave-applications/${id}/request-cancellation`,
    { method: "POST", body: JSON.stringify({ remark }) },
  );

export interface LeaveAttachment {
  id: number;
  leaveApplicationId: number;
  filename: string;
  originalName: string;
  mimeType: string | null;
  fileSize: number | null;
  createdAt: string;
}

export const listLeaveAttachments = (leaveApplicationId: number) =>
  request<LeaveAttachment[]>(
    `/api/manpower/leave-applications/${leaveApplicationId}/attachments`,
  );

export async function uploadLeaveAttachments(
  leaveApplicationId: number,
  files: FileList | File[],
): Promise<LeaveAttachment[]> {
  const form = new FormData();
  Array.from(files).forEach((f) => form.append("files", f));
  const res = await fetch(
    `/api/manpower/leave-applications/${leaveApplicationId}/attachments`,
    { method: "POST", credentials: "include", body: form },
  );
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as LeaveAttachment[];
}

export const deleteLeaveAttachment = (id: number) =>
  request<{ ok: true }>(`/api/manpower/leave-attachments/${id}`, {
    method: "DELETE",
  });

export const leaveAttachmentFileUrl = (id: number) =>
  `/api/manpower/leave-attachments/${id}/file`;

export interface OvertimeRequest {
  id: number;
  manpowerUserId: number;
  companyName: string | null;
  dateOt: string;
  timeFrom: string;
  timeTo: string;
  purpose: string;
  status: "active" | "cancellation_requested";
  cancellationRemark: string | null;
  dateApplied: string;
}

export const listOvertimeRequests = () =>
  request<OvertimeRequest[]>("/api/manpower/overtime-requests");

export const createOvertimeRequest = (input: {
  companyName?: string | null;
  dateOt: string;
  timeFrom: string;
  timeTo: string;
  purpose: string;
}) =>
  request<OvertimeRequest>("/api/manpower/overtime-requests", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const requestOvertimeCancellation = (id: number, remark: string) =>
  request<OvertimeRequest>(
    `/api/manpower/overtime-requests/${id}/request-cancellation`,
    { method: "POST", body: JSON.stringify({ remark }) },
  );
