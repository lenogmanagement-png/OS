import { Router, type IRouter } from "express";
import { eq, gte, and, count, max } from "drizzle-orm";
import { z } from "zod/v4";
import {
  db,
  usersTable,
  subDepartmentsTable,
  loginLogsTable,
  loginFailedAttemptsTable,
  blockedIpsTable,
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
} from "@workspace/db";
import { asc } from "drizzle-orm";
import { SESSION_COOKIE_NAME, requireSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

// Public — the registration page needs this before a session exists.
router.get("/auth/sub-departments", async (req, res): Promise<void> => {
  const department =
    typeof req.query.department === "string" ? req.query.department : undefined;
  const rows = department
    ? await db
        .select()
        .from(subDepartmentsTable)
        .where(eq(subDepartmentsTable.department, department))
        .orderBy(asc(subDepartmentsTable.name))
    : await db
        .select()
        .from(subDepartmentsTable)
        .orderBy(
          asc(subDepartmentsTable.department),
          asc(subDepartmentsTable.name),
        );
  res.json(rows);
});

const isProduction = process.env.NODE_ENV === "production";
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // matches SESSION_TTL_MS in session.ts

function setSessionCookie(
  res: import("express").Response,
  token: string,
): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    maxAge: COOKIE_MAX_AGE_MS,
    path: "/",
  });
}

function clearSessionCookie(res: import("express").Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
}

function toPublicUser<T extends { passwordHash: string }>(user: T) {
  const { passwordHash, ...rest } = user;
  return rest;
}

const DEPARTMENTS = [
  "Operation",
  "Finance",
  "Project",
  "Sales",
  "Technical",
] as const;

const registerSchema = z
  .object({
    firstName: z.string().trim().min(1, "First name is required"),
    lastName: z.string().trim().min(1, "Last name is required"),
    companyType: z.enum(["lenog", "other"]),
    department: z.enum(DEPARTMENTS).optional(),
    subDepartment: z.string().trim().optional(),
    companyName: z.string().trim().min(1).optional(),
    email: z.string().trim().toLowerCase().email("Enter a valid email address"),
    phone: z.string().trim().min(1, "Phone number is required"),
    password: z.string().min(8, "Password must be at least 8 characters"),
  })
  .superRefine((val, ctx) => {
    if (val.companyType === "lenog" && !val.department) {
      ctx.addIssue({
        code: "custom",
        path: ["department"],
        message: "Department is required for Lenog Sdn Bhd",
      });
    }
    if (val.companyType === "other" && !val.companyName) {
      ctx.addIssue({
        code: "custom",
        path: ["companyName"],
        message: "Company name is required",
      });
    }
  });

router.post("/auth/register", async (req, res): Promise<void> => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const body = parsed.data;

  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, body.email));
  if (existing) {
    res
      .status(409)
      .json({ error: "An account with this email already exists" });
    return;
  }

  const passwordHash = await hashPassword(body.password);

  const [created] = await db
    .insert(usersTable)
    .values({
      firstName: body.firstName,
      lastName: body.lastName,
      companyType: body.companyType,
      department: body.companyType === "lenog" ? body.department! : null,
      subDepartment:
        body.companyType === "lenog" ? body.subDepartment || null : null,
      companyName: body.companyType === "other" ? body.companyName! : null,
      email: body.email,
      phone: body.phone,
      passwordHash,
      role: "user",
      status: "pending",
    })
    .returning();

  // No session is created here — registration only ever produces a
  // pending account. Access is granted at login, only once approved.
  res.status(201).json({ status: "pending", user: toPublicUser(created) });
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

const FAILED_ATTEMPT_LIMIT = 5;

router.post("/auth/login", async (req, res): Promise<void> => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid email and password" });
    return;
  }

  const ip = req.ip || "unknown";

  const [blocked] = await db
    .select()
    .from(blockedIpsTable)
    .where(eq(blockedIpsTable.ipAddress, ip));
  if (blocked) {
    res.status(403).json({
      error:
        "Too many failed login attempts from this network. Ask a super admin to unblock it.",
    });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, parsed.data.email));

  // Deliberately generic — never reveal whether the email exists.
  const invalidCredentials = async () => {
    await db.insert(loginFailedAttemptsTable).values({
      ipAddress: ip,
      emailAttempted: parsed.data.email,
    });
    const [{ value: failedCount }] = await db
      .select({ value: count() })
      .from(loginFailedAttemptsTable)
      .where(eq(loginFailedAttemptsTable.ipAddress, ip));
    if (failedCount >= FAILED_ATTEMPT_LIMIT) {
      // onConflictDoNothing — a race between two near-simultaneous failed
      // requests from the same IP should never crash on the unique
      // constraint, it should just result in one block row either way.
      await db
        .insert(blockedIpsTable)
        .values({
          ipAddress: ip,
          failedAttemptCount: failedCount,
          lastEmailAttempted: parsed.data.email,
        })
        .onConflictDoNothing();
    }
    res.status(401).json({ error: "Invalid email or password" });
  };

  if (!user) {
    await invalidCredentials();
    return;
  }

  const validPassword = await verifyPassword(
    parsed.data.password,
    user.passwordHash,
  );
  if (!validPassword) {
    await invalidCredentials();
    return;
  }

  // Correct credentials from a previously-troubled IP — clear its failed
  // history so past mistakes don't count toward a future block.
  await db
    .delete(loginFailedAttemptsTable)
    .where(eq(loginFailedAttemptsTable.ipAddress, ip));

  // Credentials are correct — from here on, the response can reveal
  // this account's own status, since only its owner reaches this point.
  if (user.status === "pending") {
    res.status(200).json({ status: "pending" });
    return;
  }
  if (user.status === "rejected") {
    res.status(200).json({ status: "rejected" });
    return;
  }

  const { token } = await createSession(user.id);
  setSessionCookie(res, token);
  // Check-in logging moved to attachUser (the auth middleware) — it now
  // records the first activity of the day for anyone with a valid session,
  // not just a fresh login. This matters because sessions last 7 days, so
  // most days someone is "logged in" without ever hitting this endpoint at
  // all; recording only here would miss almost everyone's daily activity.
  res.status(200).json({ status: "approved", user: toPublicUser(user) });
});

router.post("/auth/logout", async (req, res): Promise<void> => {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (token) await destroySession(token);
  clearSessionCookie(res);
  res.status(200).json({ ok: true });
});

router.get("/auth/me", async (req, res): Promise<void> => {
  if (!req.user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  res.json({ user: req.user });
});

// ── Login Monitoring (super admin only) ─────────────────────────────────
// Everyone is monitored — no role/department is excluded from these views.

const STALE_AFTER_DAYS = 7;

// Per-user summary: last login time, how long it's been, and whether
// that's long enough to flag as "gone quiet".
router.get(
  "/auth/login-logs/summary",
  requireSuperAdmin,
  async (_req, res): Promise<void> => {
    const users = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.status, "approved"));
    // One row per user (their latest check-in) instead of reading the whole
    // login history into memory, which grows every day.
    const lastLogins = await db
      .select({
        userId: loginLogsTable.userId,
        loggedInAt: max(loginLogsTable.loggedInAt),
      })
      .from(loginLogsTable)
      .groupBy(loginLogsTable.userId);

    const lastLoginByUser = new Map<number, Date>();
    for (const row of lastLogins) {
      if (row.loggedInAt) lastLoginByUser.set(row.userId, row.loggedInAt);
    }

    const now = Date.now();
    const result = users.map((u) => {
      const last = lastLoginByUser.get(u.id) ?? null;
      const daysSince = last
        ? Math.floor((now - last.getTime()) / 86400000)
        : null;
      return {
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        email: u.email,
        department: u.department,
        lastLogin: last ? last.toISOString() : null,
        daysSinceLastLogin: daysSince,
        isStale: daysSince == null || daysSince >= STALE_AFTER_DAYS,
      };
    });

    res.json({ staleAfterDays: STALE_AFTER_DAYS, users: result });
  },
);

// Daily check-in times — for each of the last `days` days, the time of
// each user's FIRST login that day (blank if they didn't log in at all).
router.get(
  "/auth/login-logs/daily",
  requireSuperAdmin,
  async (req, res): Promise<void> => {
    const days = Math.min(31, Math.max(1, Number(req.query["days"]) || 14));
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - (days - 1));

    const users = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.status, "approved"));
    const logs = await db
      .select({
        userId: loginLogsTable.userId,
        loggedInAt: loginLogsTable.loggedInAt,
      })
      .from(loginLogsTable)
      .where(gte(loginLogsTable.loggedInAt, since))
      .orderBy(loginLogsTable.loggedInAt);

    // dateKey (YYYY-MM-DD) -> userId -> earliest login time that day
    const firstLoginByDateAndUser = new Map<string, Map<number, Date>>();
    for (const log of logs) {
      const dateKey = log.loggedInAt.toISOString().slice(0, 10);
      if (!firstLoginByDateAndUser.has(dateKey))
        firstLoginByDateAndUser.set(dateKey, new Map());
      const byUser = firstLoginByDateAndUser.get(dateKey)!;
      if (!byUser.has(log.userId)) byUser.set(log.userId, log.loggedInAt);
    }

    const dates: string[] = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(since);
      d.setDate(d.getDate() + i);
      dates.push(d.toISOString().slice(0, 10));
    }

    const result = users.map((u) => ({
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      checkIns: Object.fromEntries(
        dates.map((dateKey) => {
          const t = firstLoginByDateAndUser.get(dateKey)?.get(u.id);
          return [dateKey, t ? t.toISOString() : null];
        }),
      ),
    }));

    res.json({ dates, users: result });
  },
);

export default router;
