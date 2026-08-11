export interface ManpowerUserAdminView {
  id: number;
  name: string;
  nric: string;
  idName: string;
  position: string | null;
  attachedContractId: number;
  linkedManpowerId: number | null;
  annualLeaveEntitlement: string;
  compassionateLeaveEntitlement: string;
  maternityPaternityLeaveEntitlement: string;
  leaveUsed: {
    annual: number;
    compassionate: number;
    maternityPaternity: number;
  };
  activeManpower: {
    attachedTo: string | null;
    contractStartDate: string | null;
    contractEndDate: string | null;
    contractItem: string | null;
    salary: number | null;
    totalCost: number | null;
    basicCosting: number | null;
    claimRate: number | null;
    profit: number | null;
    status: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateManpowerUserInput {
  name: string;
  nric: string;
  idName: string;
  password: string;
  position: string | null;
  attachedContractId: number;
  linkedManpowerId?: number | null;
  annualLeaveEntitlement?: string;
  compassionateLeaveEntitlement?: string;
  maternityPaternityLeaveEntitlement?: string;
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

export const adminListManpowerUsers = () =>
  request<ManpowerUserAdminView[]>("/api/admin/manpower-users");

export const adminCreateManpowerUser = (input: CreateManpowerUserInput) =>
  request<ManpowerUserAdminView>("/api/admin/manpower-users", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const adminResetManpowerUserPassword = (id: number, password: string) =>
  request<ManpowerUserAdminView>(
    `/api/admin/manpower-users/${id}/reset-password`,
    {
      method: "PATCH",
      body: JSON.stringify({ password }),
    },
  );

export const adminUpdateLeaveEntitlement = (
  id: number,
  entitlement: {
    annualLeaveEntitlement: string;
    compassionateLeaveEntitlement: string;
    maternityPaternityLeaveEntitlement: string;
  },
) =>
  request<ManpowerUserAdminView>(
    `/api/admin/manpower-users/${id}/leave-entitlement`,
    {
      method: "PATCH",
      body: JSON.stringify(entitlement),
    },
  );

export const adminUpdateLinkedManpower = (
  id: number,
  linkedManpowerId: number | null,
) =>
  request<ManpowerUserAdminView>(
    `/api/admin/manpower-users/${id}/linked-manpower`,
    {
      method: "PATCH",
      body: JSON.stringify({ linkedManpowerId }),
    },
  );

export interface ActiveManpowerOption {
  id: number;
  contractId: number;
  name: string | null;
  position: string;
  contractItem: string | null;
}

export const adminListActiveManpowerForContract = (contractId: number) =>
  request<ActiveManpowerOption[]>(`/api/contracts/${contractId}/manpower`);

export const adminDeleteManpowerUser = (id: number) =>
  request<void>(`/api/admin/manpower-users/${id}`, { method: "DELETE" });

export interface LeaveCancellationRequest {
  id: number;
  manpowerUserId: number;
  manpowerUserName: string;
  leaveType: string;
  dateFrom: string;
  dateTo: string;
  totalDays: string;
  remark: string | null;
  cancellationRemark: string | null;
  dateApplied: string;
}

export const adminListLeaveCancellationRequests = () =>
  request<LeaveCancellationRequest[]>(
    "/api/admin/leave-applications/cancellation-requests",
  );

export const adminApproveLeaveCancellation = (id: number) =>
  request<void>(`/api/admin/leave-applications/${id}/approve-cancellation`, {
    method: "POST",
  });

export const adminRejectLeaveCancellation = (id: number) =>
  request<void>(`/api/admin/leave-applications/${id}/reject-cancellation`, {
    method: "POST",
  });

export interface OvertimeCancellationRequest {
  id: number;
  manpowerUserId: number;
  manpowerUserName: string;
  companyName: string | null;
  dateOt: string;
  timeFrom: string;
  timeTo: string;
  purpose: string;
  cancellationRemark: string | null;
  dateApplied: string;
}

export const adminListOvertimeCancellationRequests = () =>
  request<OvertimeCancellationRequest[]>(
    "/api/admin/overtime-requests/cancellation-requests",
  );

export const adminApproveOvertimeCancellation = (id: number) =>
  request<void>(`/api/admin/overtime-requests/${id}/approve-cancellation`, {
    method: "POST",
  });

export const adminRejectOvertimeCancellation = (id: number) =>
  request<void>(`/api/admin/overtime-requests/${id}/reject-cancellation`, {
    method: "POST",
  });
