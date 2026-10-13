import type { ModuleKey, UserRole, UserStatus } from "@/lib/auth-api";

/**
 * Client for the account profile and its admin submodule. Hand-written in
 * the same shape as the other `*-api.ts` clients here — these endpoints are
 * not in `openapi.yaml`, so there are no generated hooks for them.
 */

export type NamedRef = { id: number; name: string } | null;

export interface AccountProfile {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  alternativeEmail: string | null;
  phone: string;
  position: string | null;
  companyType: "lenog" | "other";
  companyName: string | null;
  department: string | null;
  subDepartment: string | null;
  role: UserRole;
  status: UserStatus;
  reportingManager: NamedRef;

  // What a super admin granted. null means the account has never been
  // managed, which the server treats as full access — the page says so in
  // words rather than listing every module as if it had been chosen.
  moduleAccess: ModuleKey[] | null;
  moduleViewOnly: ModuleKey[] | null;
  // The modules this person can actually open, after role and the
  // null-means-everything rule are applied.
  effectiveModules: ModuleKey[];

  signature: {
    id: number;
    originalName: string;
    mimeType: string | null;
    uploadedAt: string;
    uploadedBy: NamedRef;
  } | null;

  createdAt: string;
  createdBy: NamedRef;
  updatedAt: string;
  updatedBy: NamedRef;
}

export interface ProfilePatch {
  alternativeEmail?: string | null;
  position?: string | null;
  reportingManagerId?: number | null;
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

/** The signed-in user's own profile. */
export function fetchMyProfile() {
  return request<AccountProfile>("/api/account/profile");
}

export function adminListProfiles() {
  return request<AccountProfile[]>("/api/admin/user-profiles");
}

export function adminUpdateProfile(id: number, patch: ProfilePatch) {
  return request<AccountProfile>(`/api/admin/user-profiles/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

/**
 * Upload your own signature. Multipart, so `request` (which forces a JSON
 * content-type) is deliberately not used — the browser has to set its own
 * multipart boundary.
 */
export async function uploadMySignature(file: File): Promise<void> {
  const form = new FormData();
  form.append("signature", file);
  const res = await fetch("/api/signatures/me", {
    method: "POST",
    credentials: "include",
    body: form,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || "Signature upload failed");
  }
}

export async function deleteMySignature(): Promise<void> {
  const res = await fetch("/api/signatures/me", {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok && res.status !== 404) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || "Could not remove signature");
  }
}

/** Display labels for the permission list. Mirrors the sidebar's sections. */
export const MODULE_LABELS: Record<ModuleKey, string> = {
  contract_management: "Contract Management",
  hrms: "HRMS",
  hr_administration: "HR Contract Administration",
  hse: "HSE MS",
  system: "System",
  oebt: "OEBT",
  operation_report: "Operation Report",
  facility_management: "Facility Management",
};

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: "Super Admin",
  hr_super_admin: "HR Super Admin",
  hse_super_admin: "HSE Super Admin",
  dc_super_admin: "DC Super Admin",
  user: "User",
};
