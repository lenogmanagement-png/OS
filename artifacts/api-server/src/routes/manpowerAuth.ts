import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { z } from "zod/v4";
import {
  db,
  manpowerUsersTable,
  verifyPassword,
  createManpowerSession,
  destroyManpowerSession,
} from "@workspace/db";
import { MANPOWER_SESSION_COOKIE_NAME } from "../middlewares/manpowerAuth";

const router: IRouter = Router();

const isProduction = process.env.NODE_ENV === "production";
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // matches SESSION_TTL_MS in manpower-session.ts

function setManpowerSessionCookie(
  res: import("express").Response,
  token: string,
): void {
  res.cookie(MANPOWER_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    maxAge: COOKIE_MAX_AGE_MS,
    path: "/",
  });
}

function clearManpowerSessionCookie(res: import("express").Response): void {
  res.clearCookie(MANPOWER_SESSION_COOKIE_NAME, { path: "/" });
}

function toPublicManpowerUser<T extends { passwordHash: string }>(user: T) {
  const { passwordHash, ...rest } = user;
  return rest;
}

const loginSchema = z.object({
  idName: z.string().min(1),
  password: z.string().min(1),
});

// No self-registration — accounts are only ever created by a super admin
// (see routes/adminManpowerUsers.ts), so there is no /manpower-auth/register.
//
// CAPTCHA is deliberately not implemented yet — deferred per explicit
// instruction ("scratch off first"), not forgotten. If this route is
// revisited, that's the first thing to add back.
router.post("/manpower-auth/login", async (req, res): Promise<void> => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter your ID name and password" });
    return;
  }

  const [user] = await db
    .select()
    .from(manpowerUsersTable)
    .where(eq(manpowerUsersTable.idName, parsed.data.idName));

  // Deliberately generic — never reveal whether the ID name exists.
  const invalidCredentials = () =>
    res.status(401).json({ error: "Invalid ID name or password" });

  if (!user) {
    invalidCredentials();
    return;
  }

  const validPassword = await verifyPassword(
    parsed.data.password,
    user.passwordHash,
  );
  if (!validPassword) {
    invalidCredentials();
    return;
  }

  const { token } = await createManpowerSession(user.id);
  setManpowerSessionCookie(res, token);
  res.status(200).json({ user: toPublicManpowerUser(user) });
});

router.post("/manpower-auth/logout", async (req, res): Promise<void> => {
  const token = req.cookies?.[MANPOWER_SESSION_COOKIE_NAME];
  if (token) await destroyManpowerSession(token);
  clearManpowerSessionCookie(res);
  res.status(200).json({ ok: true });
});

router.get("/manpower-auth/me", async (req, res): Promise<void> => {
  if (!req.manpowerUser) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  res.json({ user: req.manpowerUser });
});

export default router;
