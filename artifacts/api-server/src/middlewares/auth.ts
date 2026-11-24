import { hasModuleAccess, hasAdminAccess, isModuleViewOnly } from "@workspace/db/permissions";
export { MODULE_KEYS, USER_ROLES, hasModuleAccess, isModuleViewOnly } from "@workspace/db/permissions";
import type { ModuleKey } from "@workspace/db/permissions";
export type { ModuleKey, UserRole } from "@workspace/db/permissions";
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
  if (!hasAdminAccess(req.user)) {
    res.status(403).json({ error: "Super admin access required" });
    return;
  }
  next();
};

/** Whether this account can perform super-admin actions in Contract Management. */
export function canAdministerContracts(user: PublicUser): boolean {
  return user.role === "super_admin" || user.role === "dc_super_admin";
}

/**
 * Gate for the Contract Management actions that were super-admin-only before
 * DC super admin existed: MCS and claim approval, Discard All, deleting an
 * archived quotation revision or a transmittal.
 */
export const requireContractSuperAdmin: RequestHandler = (req, res, next) => {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (!canAdministerContracts(req.user)) {
    res.status(403).json({
      error: "Super admin access required",
    });
    return;
  }
  next();
};

/** Anything that can change data. Everything else is a read. */
export function isMutatingMethod(method: string): boolean {
  return method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
}

/**
 * The message a blocked write returns. One string so the client can recognise
 * it, and so it reads the same wherever the block happened.
 */
export const VIEW_ONLY_ERROR =
  "You have view-only access to this module. Ask a super admin for edit access.";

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
    // View-only is enforced here rather than route by route, so it applies to
    // every endpoint mounted behind this gate — including ones added later,
    // which is the whole point of putting it at the gate.
    if (isMutatingMethod(req.method) && isModuleViewOnly(req.user, moduleKey)) {
      res.status(403).json({ error: VIEW_ONLY_ERROR });
      return;
    }
    next();
  };
}
export const SESSION_COOKIE_NAME = SESSION_COOKIE;
