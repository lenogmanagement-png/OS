import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { z } from "zod/v4";
import {
  db,
  usersTable,
  subDepartmentsTable,
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
} from "@workspace/db";
import { asc } from "drizzle-orm";
import { SESSION_COOKIE_NAME } from "../middlewares/auth";

const router: IRouter = Router();

// Public — the registration page needs this before a session exists.
router.get("/auth/sub-departments", async (req, res): Promise<void> => {
  const department = typeof req.query.department === "string" ? req.query.department : undefined;
  const rows = department
    ? await db.select().from(subDepartmentsTable).where(eq(subDepartmentsTable.department, department)).orderBy(asc(subDepartmentsTable.name))
    : await db.select().from(subDepartmentsTable).orderBy(asc(subDepartmentsTable.department), asc(subDepartmentsTable.name));
  res.json(rows);
});

const isProduction = process.env.NODE_ENV === "production";
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // matches SESSION_TTL_MS in session.ts

function setSessionCookie(res: import("express").Response, token: string): void {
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

const DEPARTMENTS = ["Operation", "Finance", "Project", "Sales", "Technical"] as const;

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
      ctx.addIssue({ code: "custom", path: ["department"], message: "Department is required for Lenog Sdn Bhd" });
    }
    if (val.companyType === "other" && !val.companyName) {
      ctx.addIssue({ code: "custom", path: ["companyName"], message: "Company name is required" });
    }
  });

router.post("/auth/register", async (req, res): Promise<void> => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const body = parsed.data;

  const [existing] = await db.select().from(usersTable).where(eq(usersTable.email, body.email));
  if (existing) {
    res.status(409).json({ error: "An account with this email already exists" });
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
      subDepartment: body.companyType === "lenog" ? (body.subDepartment || null) : null,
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

router.post("/auth/login", async (req, res): Promise<void> => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid email and password" });
    return;
  }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.email, parsed.data.email));

  // Deliberately generic — never reveal whether the email exists.
  const invalidCredentials = () => res.status(401).json({ error: "Invalid email or password" });

  if (!user) {
    invalidCredentials();
    return;
  }

  const validPassword = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!validPassword) {
    invalidCredentials();
    return;
  }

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

export default router;