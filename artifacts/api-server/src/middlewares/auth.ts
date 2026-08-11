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
function toPublicUser<T extends { passwordHash: string }>(
  user: T,
): Omit<T, "passwordHash"> {
  const { passwordHash, ...rest } = user;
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
// The four grantable sidebar modules. "Admin" (Users) is intentionally not
// here — it's always super-admin-only regardless of grants, enforced by
// requireSuperAdmin instead.
export const MODULE_KEYS = [
  "contract_management",
  "hse",
  "system",
  "hr_administration",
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
