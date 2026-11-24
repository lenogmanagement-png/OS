import { Router, type IRouter } from "express";
import { eq, inArray } from "drizzle-orm";
import { db, usersTable, signaturesTable, type PublicUser } from "@workspace/db";
import { isDepartment, type Department } from "@workspace/db/user-departments";
import { currentAccountPermissions } from "@workspace/db/permissions";
import {
  requireAuth,
  requireSuperAdmin,
  MODULE_KEYS,
  hasModuleAccess,
  type ModuleKey,
} from "../middlewares/auth";

const router: IRouter = Router();

/**
 * The account profile — one assembled view of everything the system knows
 * about a person's account. The fields come from three places: `users` for
 * identity and provenance, `signatures` for the specimen signature, and the
 * module-access rules in middlewares/auth for the permission list. Nothing
 * here is stored twice; this endpoint is a read model over what already
 * exists.
 *
 * Who may fill which part is the important split. A super admin owns the
 * factual fields (name, department, alternative email, position, reporting manager) via the
 * admin submodule below. The person themselves owns exactly one thing: their
 * signature image, which they upload from their own profile page (see
 * `/signatures/me` in routes/signatures.ts). Everything else is read-only to
 * them — including the permission list, which is a display of what a super
 * admin granted, never an input.
 */

type NamedRef = { id: number; name: string } | null;

/** Resolves a set of users.id values to display names in one query. */
async function namesFor(ids: (number | null)[]): Promise<Map<number, string>> {
  const wanted = [...new Set(ids.filter((id): id is number => id != null))];
  if (wanted.length === 0) return new Map();
  const rows = await db
    .select({
      id: usersTable.id,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
    })
    .from(usersTable)
    .where(inArray(usersTable.id, wanted));
  return new Map(rows.map((r) => [r.id, `${r.firstName} ${r.lastName}`]));
}

/**
 * The modules this user can actually reach right now, as opposed to the raw
 * `moduleAccess` column. The two differ for super admins (everything), HR
 * super admins (HRMS regardless) and unmanaged accounts (null means full
 * access — see hasModuleAccess). The profile page shows this resolved list,
 * because the raw column would tell people the wrong thing about themselves.
 */
function effectiveModules(user: PublicUser): ModuleKey[] {
  return MODULE_KEYS.filter((key) => hasModuleAccess(user, key));
}

async function buildProfile(user: PublicUser) {
  const permissions = currentAccountPermissions(user);
  const [signature] = await db
    .select()
    .from(signaturesTable)
    .where(eq(signaturesTable.userId, user.id));

  const names = await namesFor([
    user.reportingManagerId,
    user.createdBy,
    user.updatedBy,
    signature?.uploadedBy ?? null,
  ]);
  const ref = (id: number | null): NamedRef =>
    id == null ? null : { id, name: names.get(id) ?? `User #${id}` };

  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    alternativeEmail: user.alternativeEmail,
    phone: user.phone,
    position: user.position,
    companyType: user.companyType,
    companyName: user.companyName,
    department: user.department,
    subDepartment: user.subDepartment,
    role: permissions.role,
    status: user.status,
    reportingManager: ref(user.reportingManagerId),

    // Permission list, both as granted and as resolved — the page shows the
    // resolved list and uses the raw one only to explain *why* (an unmanaged
    // account reads "full access by default" rather than listing modules).
    moduleAccess: permissions.moduleAccess,
    moduleViewOnly: permissions.moduleViewOnly,
    effectiveModules: effectiveModules(user),

    signature: signature
      ? {
          id: signature.id,
          originalName: signature.originalName,
          mimeType: signature.mimeType,
          uploadedAt: signature.updatedAt,
          uploadedBy: ref(signature.uploadedBy),
        }
      : null,

    createdAt: user.createdAt,
    // NULL here means the account came through self-registration, which is
    // how every account is made today. The client renders that distinction.
    createdBy: ref(user.createdBy),
    updatedAt: user.updatedAt,
    updatedBy: ref(user.updatedBy),
  };
}

/** The signed-in user's own profile. */
router.get("/account/profile", requireAuth, async (req, res): Promise<void> => {
  res.json(await buildProfile(req.user!));
});

/* ─── Admin submodule ─────────────────────────────────────────────────────
 *
 * Super admins fill in the parts of a profile that the person cannot set for
 * themselves. Kept separate from the existing /admin/users/:id/* mutations
 * (approve, role, module-access) because those are access-control decisions,
 * whereas these are the person's particulars.
 */

router.use("/admin/user-profiles", requireAuth, requireSuperAdmin);

/** Every account, in the same assembled shape, for the admin submodule. */
router.get("/admin/user-profiles", async (_req, res): Promise<void> => {
  const rows = await db.select().from(usersTable);
  const profiles = await Promise.all(
    rows.map(({ passwordHash: _passwordHash, ...user }) => buildProfile(user)),
  );
  // Alphabetical — this page is looked at by name, not by signup order.
  profiles.sort((a, b) =>
    `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`),
  );
  res.json(profiles);
});

router.get("/admin/user-profiles/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid user id" });
    return;
  }
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, id));
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  const { passwordHash: _passwordHash, ...rest } = user;
  res.json(await buildProfile(rest));
});

/**
 * Fill in a user's particulars. Every field is optional, and only the keys
 * actually present in the body are written — sending `{position: "COO"}`
 * leaves the reporting manager alone rather than clearing it.
 */
router.patch("/admin/user-profiles/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid user id" });
    return;
  }

  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  const patch: {
    firstName?: string;
    lastName?: string;
    department?: Department | null;
    subDepartment?: null;
    alternativeEmail?: string | null;
    position?: string | null;
    reportingManagerId?: number | null;
    updatedBy: number;
  } = { updatedBy: req.user!.id };

  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    res.status(400).json({ error: "A profile update is required" });
    return;
  }

  if ("firstName" in req.body) {
    if (typeof req.body.firstName !== "string" || !req.body.firstName.trim()) {
      res.status(400).json({ error: "First name is required" });
      return;
    }
    patch.firstName = req.body.firstName.trim();
  }
  if ("lastName" in req.body) {
    if (typeof req.body.lastName !== "string") {
      res.status(400).json({ error: "Last name must be text" });
      return;
    }
    patch.lastName = req.body.lastName.trim();
  }
  if ("department" in req.body) {
    const department: unknown = req.body.department;
    if (department !== null && !isDepartment(department)) {
      res.status(400).json({ error: "Select a valid department" });
      return;
    }
    if (department !== null && existing.companyType !== "lenog") {
      res.status(400).json({ error: "Departments can only be assigned to Lenog users" });
      return;
    }
    patch.department = department;
    if (department !== existing.department) patch.subDepartment = null;
  }

  // Blank strings mean "clear this", not "store an empty string" — the
  // column is nullable and the profile page renders NULL as "Not set".
  const text = (v: unknown): string | null => {
    if (typeof v !== "string") return null;
    const trimmed = v.trim();
    return trimmed === "" ? null : trimmed;
  };

  if ("alternativeEmail" in req.body) {
    const value = text(req.body.alternativeEmail);
    if (value !== null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
      res.status(400).json({ error: "Alternative email is not a valid address" });
      return;
    }
    patch.alternativeEmail = value;
  }

  if ("position" in req.body) patch.position = text(req.body.position);

  if ("reportingManagerId" in req.body) {
    const raw = req.body.reportingManagerId;
    if (raw === null || raw === "") {
      patch.reportingManagerId = null;
    } else {
      const managerId = Number(raw);
      if (!Number.isInteger(managerId)) {
        res.status(400).json({ error: "Invalid reporting manager" });
        return;
      }
      // Someone reporting to themselves would render as a one-person loop in
      // every org view built on this column later.
      if (managerId === id) {
        res
          .status(400)
          .json({ error: "A user cannot be their own reporting manager" });
        return;
      }
      const [manager] = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.id, managerId));
      if (!manager) {
        res.status(404).json({ error: "Reporting manager not found" });
        return;
      }
      patch.reportingManagerId = managerId;
    }
  }

  const [updated] = await db
    .update(usersTable)
    .set(patch)
    .where(eq(usersTable.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  const { passwordHash: _passwordHash, ...rest } = updated;
  res.json(await buildProfile(rest));
});

export default router;
