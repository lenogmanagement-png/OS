export interface TimesheetPeriod {
  id: number;
  manpowerUserId: number;
  dateStart: string;
  dateEnd: string;
  srfRef: string | null;
  location: string | null;
  client: string | null;
  verified: boolean;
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
  verified: boolean;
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

export interface TimesheetAttachment {
  id: number;
  periodId: number;
  filename: string;
  originalName: string;
  mimeType: string | null;
  fileSize: number | null;
  createdAt: string;
}

export const listTimesheetAttachments = (periodId: number) =>
  request<TimesheetAttachment[]>(
    `/api/manpower/timesheet-periods/${periodId}/attachments`,
  );

export async function uploadTimesheetAttachments(
  periodId: number,
  files: FileList | File[],
): Promise<TimesheetAttachment[]> {
  const form = new FormData();
  Array.from(files).forEach((f) => form.append("files", f));
  const res = await fetch(
    `/api/manpower/timesheet-periods/${periodId}/attachments`,
    { method: "POST", credentials: "include", body: form },
  );
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as TimesheetAttachment[];
}

export const deleteTimesheetAttachment = (id: number) =>
  request<{ ok: true }>(`/api/manpower/timesheet-attachments/${id}`, {
    method: "DELETE",
  });

export const timesheetAttachmentFileUrl = (id: number) =>
  `/api/manpower/timesheet-attachments/${id}/file`;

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
  verified: boolean;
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

// Staff (super admin) reading a specific Manpower account's records —
// deliberately separate functions from the ones above, which always
// operate on the CURRENT session's own Manpower user. These hit a
// different backend route (adminManpowerRecords.ts), gated by staff
// auth, not Manpower auth.
export const adminListManpowerUserTimesheetPeriods = (manpowerUserId: number) =>
  request<TimesheetPeriod[]>(
    `/api/admin/manpower-users/${manpowerUserId}/timesheet-periods`,
  );

export const adminGetManpowerUserTimesheetPeriod = (
  manpowerUserId: number,
  periodId: number,
) =>
  request<TimesheetPeriodDetail>(
    `/api/admin/manpower-users/${manpowerUserId}/timesheet-periods/${periodId}`,
  );

export const adminListManpowerUserLeaveApplications = (
  manpowerUserId: number,
) =>
  request<LeaveApplication[]>(
    `/api/admin/manpower-users/${manpowerUserId}/leave-applications`,
  );

export const adminListManpowerUserOvertimeRequests = (manpowerUserId: number) =>
  request<OvertimeRequest[]>(
    `/api/admin/manpower-users/${manpowerUserId}/overtime-requests`,
  );

export const adminVerifyTimesheetPeriod = (
  manpowerUserId: number,
  periodId: number,
  verified: boolean,
) =>
  request<TimesheetPeriod>(
    `/api/admin/manpower-users/${manpowerUserId}/timesheet-periods/${periodId}/verify`,
    { method: "PATCH", body: JSON.stringify({ verified }) },
  );

export const adminVerifyLeaveApplication = (
  manpowerUserId: number,
  applicationId: number,
  verified: boolean,
) =>
  request<LeaveApplication>(
    `/api/admin/manpower-users/${manpowerUserId}/leave-applications/${applicationId}/verify`,
    { method: "PATCH", body: JSON.stringify({ verified }) },
  );

export const adminVerifyOvertimeRequest = (
  manpowerUserId: number,
  requestId: number,
  verified: boolean,
) =>
  request<OvertimeRequest>(
    `/api/admin/manpower-users/${manpowerUserId}/overtime-requests/${requestId}/verify`,
    { method: "PATCH", body: JSON.stringify({ verified }) },
  );

export interface OvertimeAttachment {
  id: number;
  overtimeRequestId: number;
  filename: string;
  originalName: string;
  mimeType: string | null;
  fileSize: number | null;
  createdAt: string;
}

export const listOvertimeAttachments = (overtimeRequestId: number) =>
  request<OvertimeAttachment[]>(
    `/api/manpower/overtime-requests/${overtimeRequestId}/attachments`,
  );

export async function uploadOvertimeAttachments(
  overtimeRequestId: number,
  files: FileList | File[],
): Promise<OvertimeAttachment[]> {
  const form = new FormData();
  Array.from(files).forEach((f) => form.append("files", f));
  const res = await fetch(
    `/api/manpower/overtime-requests/${overtimeRequestId}/attachments`,
    { method: "POST", credentials: "include", body: form },
  );
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as OvertimeAttachment[];
}

export const deleteOvertimeAttachment = (id: number) =>
  request<{ ok: true }>(`/api/manpower/overtime-attachments/${id}`, {
    method: "DELETE",
  });

export const overtimeAttachmentFileUrl = (id: number) =>
  `/api/manpower/overtime-attachments/${id}/file`;

// Staff (super admin) viewing attachments already uploaded by a
// Manpower user — read-only, no upload capability on this side.
export const adminListManpowerUserTimesheetAttachments = (
  manpowerUserId: number,
  periodId: number,
) =>
  request<TimesheetAttachment[]>(
    `/api/admin/manpower-users/${manpowerUserId}/timesheet-periods/${periodId}/attachments`,
  );

export const adminTimesheetAttachmentFileUrl = (
  manpowerUserId: number,
  attachmentId: number,
) =>
  `/api/admin/manpower-users/${manpowerUserId}/timesheet-attachments/${attachmentId}/file`;

export const adminListManpowerUserLeaveAttachments = (
  manpowerUserId: number,
  applicationId: number,
) =>
  request<LeaveAttachment[]>(
    `/api/admin/manpower-users/${manpowerUserId}/leave-applications/${applicationId}/attachments`,
  );

export const adminLeaveAttachmentFileUrl = (
  manpowerUserId: number,
  attachmentId: number,
) =>
  `/api/admin/manpower-users/${manpowerUserId}/leave-attachments/${attachmentId}/file`;

export const adminListManpowerUserOvertimeAttachments = (
  manpowerUserId: number,
  requestId: number,
) =>
  request<OvertimeAttachment[]>(
    `/api/admin/manpower-users/${manpowerUserId}/overtime-requests/${requestId}/attachments`,
  );

export const adminOvertimeAttachmentFileUrl = (
  manpowerUserId: number,
  attachmentId: number,
) =>
  `/api/admin/manpower-users/${manpowerUserId}/overtime-attachments/${attachmentId}/file`;

// ── Expense claims ──────────────────────────────────────────────────────
// A claim is a header plus its expense lines; the server always sends the
// lines and a `totalAmount` summed from them, so nothing on this side adds
// money up itself.

export const CLAIM_CATEGORIES = [
  "Medical",
  "Travel",
  "Meal",
  "Accommodation",
  "PPE",
  "Other",
] as const;
export type ClaimCategory = (typeof CLAIM_CATEGORIES)[number];

export interface ClaimLine {
  id: number;
  claimId: number;
  expenseDate: string;
  category: ClaimCategory;
  description: string;
  amount: string;
  createdAt: string;
}

export interface ClaimSubmission {
  id: number;
  manpowerUserId: number;
  companyName: string | null;
  purpose: string;
  status: "active" | "cancellation_requested";
  cancellationRemark: string | null;
  verified: boolean;
  verifiedByUserId: number | null;
  verifiedByName: string | null;
  verifiedByPosition: string | null;
  verifiedSignedAt: string | null;
  dateApplied: string;
  lines: ClaimLine[];
  totalAmount: string;
}

export interface NewClaimLine {
  expenseDate: string;
  category: ClaimCategory;
  description: string;
  amount: string;
}

export const listClaims = () => request<ClaimSubmission[]>("/api/manpower/claims");

export const createClaim = (input: {
  companyName?: string | null;
  purpose: string;
  lines: NewClaimLine[];
}) =>
  request<ClaimSubmission>("/api/manpower/claims", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const requestClaimCancellation = (id: number, remark: string) =>
  request<ClaimSubmission>(`/api/manpower/claims/${id}/request-cancellation`, {
    method: "POST",
    body: JSON.stringify({ remark }),
  });

export interface ClaimAttachment {
  id: number;
  claimId: number;
  filename: string;
  originalName: string;
  mimeType: string | null;
  fileSize: number | null;
  createdAt: string;
}

export const listClaimAttachments = (claimId: number) =>
  request<ClaimAttachment[]>(`/api/manpower/claims/${claimId}/attachments`);

export async function uploadClaimAttachments(
  claimId: number,
  files: FileList | File[],
): Promise<ClaimAttachment[]> {
  const form = new FormData();
  Array.from(files).forEach((f) => form.append("files", f));
  const res = await fetch(`/api/manpower/claims/${claimId}/attachments`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as ClaimAttachment[];
}

export const deleteClaimAttachment = (id: number) =>
  request<{ ok: true }>(`/api/manpower/claim-attachments/${id}`, {
    method: "DELETE",
  });

export const claimAttachmentFileUrl = (id: number) =>
  `/api/manpower/claim-attachments/${id}/file`;

// Staff (HR) side — same split as the leave/OT admin helpers above.
export const adminListManpowerUserClaims = (manpowerUserId: number) =>
  request<ClaimSubmission[]>(`/api/admin/manpower-users/${manpowerUserId}/claims`);

export const adminVerifyClaim = (
  manpowerUserId: number,
  claimId: number,
  verified: boolean,
) =>
  request<ClaimSubmission>(
    `/api/admin/manpower-users/${manpowerUserId}/claims/${claimId}/verify`,
    { method: "PATCH", body: JSON.stringify({ verified }) },
  );

export const adminSignClaim = (manpowerUserId: number, claimId: number) =>
  request<ClaimSubmission>(
    `/api/admin/manpower-users/${manpowerUserId}/claims/${claimId}/sign`,
    { method: "POST" },
  );

export const adminUnsignClaim = (manpowerUserId: number, claimId: number) =>
  request<ClaimSubmission>(
    `/api/admin/manpower-users/${manpowerUserId}/claims/${claimId}/sign`,
    { method: "DELETE" },
  );

export const adminListManpowerUserClaimAttachments = (
  manpowerUserId: number,
  claimId: number,
) =>
  request<ClaimAttachment[]>(
    `/api/admin/manpower-users/${manpowerUserId}/claims/${claimId}/attachments`,
  );

export const adminClaimAttachmentFileUrl = (
  manpowerUserId: number,
  attachmentId: number,
) =>
  `/api/admin/manpower-users/${manpowerUserId}/claim-attachments/${attachmentId}/file`;
