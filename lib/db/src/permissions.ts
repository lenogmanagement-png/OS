/** Browser-safe authorization policy. No database or server imports here. */
export const OPS_MODULES = [
  { key: "contract_management", label: "Contract Management", href: "/dashboard" },
  { key: "hr_administration", label: "HR Contract Administration", href: "/admin/manpower-database" },
  { key: "oebt", label: "OEBT", href: "/oebt/improvement-plans" },
  { key: "operation_report", label: "Operation Report", href: "/operation-report" },
  { key: "facility_management", label: "Facility Management", href: "/facility/bookings" },
  { key: "system", label: "System", href: "/activity" },
] as const;

export type OpsModuleKey = (typeof OPS_MODULES)[number]["key"];
export type ModuleKey = OpsModuleKey;
export const MODULE_KEYS: readonly ModuleKey[] = OPS_MODULES.map(({ key }) => key);
export const MODULE_LABELS = Object.fromEntries(
  OPS_MODULES.map(({ key, label }) => [key, label]),
) as Record<ModuleKey, string>;
export type SidebarModuleKey = OpsModuleKey | "admin";

export const USER_ROLES = [
  "super_admin", "hr_super_admin", "dc_super_admin", "user",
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
    (user.role === "dc_super_admin" && key === "contract_management");
}

export function hasModuleAccess(
  user: PermissionUser | null | undefined,
  key: ModuleKey | "admin",
): boolean {
  if (!user || user.status !== "approved") return false;
  if (key === "admin") return hasAdminAccess(user);
  if (!isModuleKey(key)) return false;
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

/** Expose current permissions for accounts that still carry retired values. */
export function currentAccountPermissions(user: PermissionUser) {
  return {
    role: USER_ROLES.find((role) => role === user.role) ?? "user",
    moduleAccess: user.moduleAccess === null ? null : (user.moduleAccess ?? []).filter(isModuleKey),
    moduleViewOnly: user.moduleViewOnly?.filter(isModuleKey) ?? null,
  };
}
