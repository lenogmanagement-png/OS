import type { Request, Response, NextFunction, RequestHandler } from "express";
import { getUserBySessionToken, type PublicUser } from "@workspace/db";

const SESSION_COOKIE = "session";

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
    }
  }
}

function toPublicUser<T extends { passwordHash: string }>(user: T): Omit<T, "passwordHash"> {
  const { passwordHash, ...rest } = user;
  return rest;
}

/**
 * Reads the session cookie, if present, and attaches the corresponding
 * approved-or-not user to `req.user`. Never blocks the request — routes
 * that need to require auth use `requireAuth` / `requireSuperAdmin` below.
 */
export const attachUser: RequestHandler = async (req: Request, _res: Response, next: NextFunction) => {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return next();

  const user = await getUserBySessionToken(token);
  if (user) req.user = toPublicUser(user);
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

// HSE is a sub-department of Operation. Everyone else stays out, super
// admin always has access regardless of their own department.
export const requireOperationOrSuperAdmin: RequestHandler = (req, res, next) => {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  if (req.user.role === "super_admin") {
    next();
    return;
  }
  if (req.user.companyType !== "lenog" || req.user.department !== "Operation") {
    res.status(403).json({ error: "This module is restricted to the Operation department" });
    return;
  }
  next();
};

export const SESSION_COOKIE_NAME = SESSION_COOKIE;
