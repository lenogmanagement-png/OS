/** Browser-safe authorization policy. No database or server imports here. */
export const OPS_MODULES = [
  { key: "contract_management", label: "Contract Management", href: "/dashboard" },
  { key: "hr_administration", label: "HR Contract Administration", href: "/admin/manpower-database" },
  { key: "oebt", label: "OEBT", href: "/oebt/improvement-plans" },
  { key: "operation_report", label: "Operation Report", href: "/operation-report" },
  { key: "facility_management", label: "Facility Management", href: "/facility/bookings" },
  { key: "system", label: "System", href: "/activity" },
] as const;

// Retain legacy keys in persisted accounts. HSE and HRMS now run separately.
export const MODULE_KEYS = [
  "contract_management", "hse", "system", "hr_administration", "hrms",
  "oebt", "operation_report", "facility_management",
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];
export type OpsModuleKey = (typeof OPS_MODULES)[number]["key"];
export type SidebarModuleKey = OpsModuleKey | "admin";

export const USER_ROLES = [
  "super_admin", "hr_super_admin", "hse_super_admin", "dc_super_admin", "user",
] as const;
export type UserRole = (typeof USER_ROLES)[number];

export interface PermissionUser {
  role: string;
  status: string;
  moduleAccess: readonly string[] | null;
  moduleViewOnly?: readonly string[] | null;
}

export function hasAdminAccess(user?: PermissionUser | null): boolean {
  return user?.status === "approved" && user.role === "super_admin";
}

function ownsModule(user: PermissionUser, key: ModuleKey): boolean {
  return user.role === "super_admin" ||
    (user.role === "dc_super_admin" && key === "contract_management") ||
    (user.role === "hr_super_admin" && key === "hrms") ||
    (user.role === "hse_super_admin" && key === "hse");
}

export function hasModuleAccess(
  user: PermissionUser | null | undefined,
  key: ModuleKey | "admin",
): boolean {
  if (!user || user.status !== "approved") return false;
  if (key === "admin") return hasAdminAccess(user);
  // NULL is an existing, deliberately broad legacy grant. Never provision
  // a new LOS account with NULL or replace an explicit list with it.
  return ownsModule(user, key) || user.moduleAccess === null ||
    user.moduleAccess?.includes(key) === true;
}

export function isModuleViewOnly(user: PermissionUser, key: ModuleKey): boolean {
  return hasModuleAccess(user, key) && !ownsModule(user, key) &&
    user.moduleViewOnly?.includes(key) === true;
}

export function canWriteModule(user: PermissionUser | null | undefined, key: ModuleKey): boolean {
  return !!user && hasModuleAccess(user, key) && !isModuleViewOnly(user, key);
}

/** A safe landing page for users granted a module other than Contracts. */
export function defaultOpsPath(user: PermissionUser): string {
  if (hasModuleAccess(user, "contract_management")) return "/";
  return OPS_MODULES.find((m) => hasModuleAccess(user, m.key))?.href ?? "/account/profile";
}

/** Validate without silently discarding typos, ADMIN, or unsupported keys. */
export function isModuleKey(value: unknown): value is ModuleKey {
  return typeof value === "string" && (MODULE_KEYS as readonly string[]).includes(value);
}
