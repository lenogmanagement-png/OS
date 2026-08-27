import type { Request, Response, NextFunction, RequestHandler } from "express";
import {
  getUserBySessionToken,
  db,
  loginLogsTable,
  type PublicUser,
} from "@workspace/db";
const SESSION_COOKIE = "session";
declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
    }
  }
}
function toPublicUser<
  T extends { passwordHash: string; passwordResetToken?: string | null },
>(user: T): Omit<T, "passwordHash" | "passwordResetToken"> {
  // The reset token is a credential in its own right — it never leaves
  // the one response that mints it.
  const { passwordHash, passwordResetToken, ...rest } = user;
  return rest;
}

// In-memory "already checked in today" cache — userId -> date string
// (YYYY-MM-DD, server-local time). This exists purely so attachUser (which
// runs on every single authenticated request) doesn't hit the database on
// every request just to check whether today's row already exists; it only
// writes once per user per day, the very first time they're seen. A server
// restart just clears this cache, which is harmless — the next request
// after a restart re-checks and writes at most once more than strictly
// necessary, then goes back to being free again for the rest of the day.
const lastCheckInDate = new Map<number, string>();

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function recordDailyCheckIn(userId: number): void {
  const today = todayKey();
  if (lastCheckInDate.get(userId) === today) return;
  // Set optimistically before the write finishes — a burst of near-
  // simultaneous requests from the same user (very normal, a page loads
  // several API calls at once) would otherwise all race to insert before
  // any of them see the cache updated.
  lastCheckInDate.set(userId, today);
  db.insert(loginLogsTable)
    .values({ userId })
    .catch(() => {
      // Never let check-in logging affect the actual request. If this
      // fails, the in-memory flag is already set for today regardless —
      // worst case is one missed day of monitoring data, not a broken app.
    });
}

/**
 * Reads the session cookie, if present, and attaches the corresponding
 * approved-or-not user to `req.user`. Never blocks the request — routes
 * that need to require auth use `requireAuth` / `requireSuperAdmin` below.
 *
 * Also doubles as the single place that records "this person was active
 * today" for Login Monitoring — deliberately not tied to the login request
 * itself, since sessions last 7 days and most days someone is "logged in"
 * without ever hitting the login endpoint at all.
 */
export const attachUser: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return next();
  const user = await getUserBySessionToken(token);
  if (user) {
    req.user = toPublicUser(user);
    recordDailyCheckIn(user.id);
  }
  next();
};
export const requireAuth: RequestHandler = (req, res, next) => {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (req.user.status !== "approved") {
    res.status(403).json({ error: "Account is not approved" });
    return;
  }
  next();
};
export const requireSuperAdmin: RequestHandler = (req, res, next) => {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (req.user.role !== "super_admin") {
    res.status(403).json({ error: "Super admin access required" });
    return;
  }
  next();
};

/**
 * The account roles. `role` is a plain text column with no database
 * constraint, so this list is the only thing defining what is valid — keep
 * the check in `PATCH /admin/users/:id/role` in step with it.
 *
 * Neither departmental super admin is a weaker `super_admin`: each confers
 * its own module and one specific privilege inside it, and nothing else.
 *
 * `hr_super_admin` exists for exactly one reason — compensation. Salary bands
 * are readable only by `super_admin` and `hr_super_admin`; everyone else,
 * including staff who hold the `hrms` module grant, gets them redacted. NRIC
 * is not part of this and stays visible to the whole module.
 *
 * `hse_super_admin` exists for exactly one reason — deleting HSE records
 * outright (UAUC reports, open action items). Everything else in HSE is open
 * to anyone holding the module, because those records are a documentation
 * trail: closing one is a status change, removing one destroys the record
 * that the observation or action ever existed. Only these two roles may do it.
 */
export const USER_ROLES = [
  "super_admin",
  "hr_super_admin",
  "hse_super_admin",
  "user",
] as const;
export type UserRole = (typeof USER_ROLES)[number];

/**
 * May this user see grade salary bands and anything derived from them?
 *
 * Used both to redact fields and to withhold whole response sections. Any new
 * endpoint that returns `hrms_grades.monthly_band`, or a figure computed from
 * it, must gate on this — the module grant alone is not sufficient.
 */
export function canReadCompensation(user: PublicUser): boolean {
  return user.role === "super_admin" || user.role === "hr_super_admin";
}

/**
 * May this user delete an HSE record outright, rather than close it?
 *
 * Deliberately narrow: holding the HSE module lets you file and close UAUC
 * reports and action items, but removing one erases the observation or the
 * action itself, so it stops at the two super admin roles.
 */
export function canDeleteHseRecord(user: PublicUser): boolean {
  return user.role === "super_admin" || user.role === "hse_super_admin";
}

export const requireHseSuperAdmin: RequestHandler = (req, res, next) => {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (!canDeleteHseRecord(req.user)) {
    res.status(403).json({
      error: "Deleting an HSE record is restricted to HSE super admins.",
    });
    return;
  }
  next();
};

/**
 * May this user destroy an employee record outright, rather than record an
 * exit against it?
 *
 * Deliberately narrow, and narrower than who may create one. `employees` is
 * the person master: deleting a row cascades away that person's employment
 * history and every training/competency record they hold, and severs the links
 * from their HSE certificate record, worker-portal login, PPE issuances and
 * survey responses. Recording an exit is the normal way to remove someone from
 * the active workforce and keeps all of that intact — this is for the case an
 * exit cannot fix, a row created in error.
 *
 * Same shape as `canDeleteHseRecord`: the module grant lets you file and close
 * records, but erasing one stops at the role that owns the module.
 */
export function canDeleteEmployee(user: PublicUser): boolean {
  return user.role === "super_admin" || user.role === "hr_super_admin";
}

/**
 * Gate for the destructive and history-rewriting HRMS operations: permanent
 * employee deletion, and editing an employment period after the fact.
 */
export const requireHrSuperAdmin: RequestHandler = (req, res, next) => {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (!canDeleteEmployee(req.user)) {
    res.status(403).json({
      error:
        "This is restricted to HR super admins. Recording an exit is available to everyone who holds the HRMS module.",
    });
    return;
  }
  next();
};

export const requireCompensation: RequestHandler = (req, res, next) => {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (!canReadCompensation(req.user)) {
    res.status(403).json({
      error: "Salary information is restricted to HR super admins.",
    });
    return;
  }
  next();
};
// The grantable sidebar modules. "Admin" (Users) is intentionally not
// here — it's always super-admin-only regardless of grants, enforced by
// requireSuperAdmin instead.
export const MODULE_KEYS = [
  "contract_management",
  "hse",
  "system",
  "hr_administration",
  "hrms",
  "oebt",
  "facility_management",
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];
// A user with moduleAccess === null has never been managed by a super admin
// under the new granting system, and keeps full access to every module —
// this is what makes rolling this feature out non-destructive: nobody who
// could already use the app loses access the moment this ships. Once a
// super admin explicitly sets a user's moduleAccess (even to []), only the
// modules actually listed apply to them from then on.
export function hasModuleAccess(
  user: PublicUser,
  moduleKey: ModuleKey,
): boolean {
  if (user.role === "super_admin") return true;
  // An HR super admin always holds HRMS — that is what the role is — but
  // gains nothing elsewhere, so the normal rules still decide every other
  // module for them.
  if (user.role === "hr_super_admin" && moduleKey === "hrms") return true;
  // Same bargain for HSE: the role carries its own module and nothing more.
  if (user.role === "hse_super_admin" && moduleKey === "hse") return true;
  if (user.moduleAccess == null) return true;
  return user.moduleAccess.includes(moduleKey);
}
export function requireModule(moduleKey: ModuleKey): RequestHandler {
  return (req, res, next) => {
    if (!req.user) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    if (!hasModuleAccess(req.user, moduleKey)) {
      res.status(403).json({
        error:
          "You don't have access to this module. Ask a super admin to grant it.",
      });
      return;
    }
    next();
  };
}
// HSE is a sub-department of Operation. Everyone else stays out, super
// admin always has access regardless of their own department. Also allows
// through anyone explicitly granted the "hse" module, so a super admin can
// grant HSE access to someone outside the Operation department too.
export const requireOperationOrSuperAdmin: RequestHandler = (
  req,
  res,
  next,
) => {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (req.user.role === "super_admin") {
    next();
    return;
  }
  if (hasModuleAccess(req.user, "hse")) {
    next();
    return;
  }
  if (req.user.companyType !== "lenog" || req.user.department !== "Operation") {
    res
      .status(403)
      .json({ error: "This module is restricted to the Operation department" });
    return;
  }
  next();
};
export const SESSION_COOKIE_NAME = SESSION_COOKIE;
