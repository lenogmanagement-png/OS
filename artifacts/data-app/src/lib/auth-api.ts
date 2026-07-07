export type CompanyType = "lenog" | "other";
export type Department = "Operation" | "Finance" | "Project" | "Sales" | "Technical";
export type UserRole = "super_admin" | "user";
export type UserStatus = "pending" | "approved" | "rejected";

export interface PublicUser {
  id: number;
  firstName: string;
  lastName: string;
  companyType: CompanyType;
  department: Department | null;
  companyName: string | null;
  email: string;
  phone: string;
  role: UserRole;
  status: UserStatus;
  approvedBy: number | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RegisterInput {
  firstName: string;
  lastName: string;
  companyType: CompanyType;
  department?: Department;
  companyName?: string;
  email: string;
  phone: string;
  password: string;
}

class AuthApiError extends Error {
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

  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    throw new AuthApiError(res.status, body?.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export function registerUser(input: RegisterInput) {
  return request<{ status: "pending"; user: PublicUser }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function loginUser(email: string, password: string) {
  return request<
    | { status: "pending" }
    | { status: "rejected" }
    | { status: "approved"; user: PublicUser }
  >("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function logoutUser() {
  return request<{ ok: true }>("/api/auth/logout", { method: "POST" });
}

export function fetchCurrentUser() {
  return request<{ user: PublicUser }>("/api/auth/me");
}

export function adminListUsers(status?: UserStatus | "all") {
  const qs = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
  return request<PublicUser[]>(`/api/admin/users${qs}`);
}

export function adminApproveUser(id: number) {
  return request<PublicUser>(`/api/admin/users/${id}/approve`, { method: "PATCH" });
}

export function adminRejectUser(id: number) {
  return request<PublicUser>(`/api/admin/users/${id}/reject`, { method: "PATCH" });
}

export function adminResetPassword(id: number, password: string) {
  return request<PublicUser>(`/api/admin/users/${id}/reset-password`, {
    method: "PATCH",
    body: JSON.stringify({ password }),
  });
}

export { AuthApiError };
