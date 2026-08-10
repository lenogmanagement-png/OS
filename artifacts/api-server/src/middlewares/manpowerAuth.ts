import type { Request, Response, NextFunction, RequestHandler } from "express";
import {
  getManpowerUserBySessionToken,
  type ManpowerUser,
} from "@workspace/db";

const MANPOWER_SESSION_COOKIE = "manpower_session";

declare global {
  namespace Express {
    interface Request {
      manpowerUser?: Omit<ManpowerUser, "passwordHash">;
    }
  }
}

function toPublicManpowerUser(
  user: ManpowerUser,
): Omit<ManpowerUser, "passwordHash"> {
  const { passwordHash, ...rest } = user;
  return rest;
}

/**
 * Reads the Manpower session cookie, if present, and attaches the user to
 * req.manpowerUser. Never blocks the request — routes that need to
 * require a logged-in Manpower user use requireManpowerAuth below.
 * Deliberately a completely separate cookie and separate attach step
 * from attachUser (staff) — a Manpower session can never populate
 * req.user, and a staff session can never populate req.manpowerUser.
 */
export const attachManpowerUser: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const token = req.cookies?.[MANPOWER_SESSION_COOKIE];
  if (!token) return next();
  const user = await getManpowerUserBySessionToken(token);
  if (user) {
    req.manpowerUser = toPublicManpowerUser(user);
  }
  next();
};

export const requireManpowerAuth: RequestHandler = (req, res, next) => {
  if (!req.manpowerUser) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  next();
};

export const MANPOWER_SESSION_COOKIE_NAME = MANPOWER_SESSION_COOKIE;
