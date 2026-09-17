import { Router, type IRouter } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, usersTable, createSession } from "@workspace/db";
import { setSessionCookie } from "./auth";
import { logger } from "../lib/logger";

/* ── Development sign-in ──────────────────────────────────────────────────
   Lenog only accepts the published site's callback, so the workspace preview
   has no way in. This signs the developer in as ONE existing account, chosen
   by DEV_LOGIN_EMAIL, after they type DEV_LOGIN_CODE on the login page.

   Guards, all required:
   - never in production: NODE_ENV=production (how the published app always
     runs) disables it whatever the secrets say — and published apps inherit
     workspace secrets, so this check is what keeps it off the live site;
   - both secrets set, code at least 8 characters;
   - a real, approved account: the session is that person's, with their own
     role and module access, so nothing here grants anything extra;
   - wrong codes are rate-limited per IP, and every attempt is logged.
   Nothing is written to `users`; it only creates an ordinary session. */

const router: IRouter = Router();

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_FAILURES = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; until: number }>();

function settings(): { email: string; code: string } | null {
  if (process.env.NODE_ENV === "production") return null;
  const email = process.env.DEV_LOGIN_EMAIL?.trim().toLowerCase();
  const code = process.env.DEV_LOGIN_CODE ?? "";
  if (!email || code.length < 8) return null;
  return { email, code };
}

const digest = (s: string) => createHash("sha256").update(s).digest();

router.get("/auth/dev-login/config", (_req, res): void => {
  res.json({ enabled: settings() !== null });
});

router.post("/auth/dev-login", async (req, res): Promise<void> => {
  const s = settings();
  if (!s) {
    res.status(404).json({ error: "Not available" });
    return;
  }

  const ip = req.ip || "unknown";
  const now = Date.now();
  const f = failures.get(ip);
  if (f && f.until > now) {
    res.status(429).json({ error: "Too many wrong codes. Try again in 15 minutes." });
    return;
  }

  const code = typeof req.body?.code === "string" ? req.body.code : "";
  if (!timingSafeEqual(digest(code), digest(s.code))) {
    const count = (f && f.until <= now ? 0 : f?.count ?? 0) + 1;
    failures.set(ip, { count, until: count >= MAX_FAILURES ? now + LOCKOUT_MS : 0 });
    logger.warn({ ip, count }, "Development sign-in: wrong code");
    res.status(401).json({ error: "Wrong code" });
    return;
  }
  failures.delete(ip);

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, s.email));
  if (!user) {
    res.status(404).json({ error: "No account has the email in DEV_LOGIN_EMAIL" });
    return;
  }
  if (user.status !== "approved") {
    res.status(403).json({ error: "That account is not approved" });
    return;
  }

  const { token } = await createSession(user.id, { ttlMs: SESSION_TTL_MS });
  setSessionCookie(res, token, SESSION_TTL_MS);
  logger.info({ userId: user.id, ip }, "Development sign-in");
  res.json({ ok: true });
});

export default router;
