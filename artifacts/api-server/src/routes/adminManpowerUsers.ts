import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { z } from "zod/v4";
import {
  db,
  manpowerUsersTable,
  insertManpowerUserSchema,
  hashPassword,
} from "@workspace/db";
import { requireAuth, requireSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function toPublicManpowerUser<T extends { passwordHash: string }>(user: T) {
  const { passwordHash, ...rest } = user;
  return rest;
}

// Every route below requires an approved, authenticated super admin —
// same gate as every other admin route in this app.
router.use("/admin/manpower-users", requireAuth, requireSuperAdmin);

router.get("/admin/manpower-users", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(manpowerUsersTable)
    .orderBy(desc(manpowerUsersTable.createdAt));
  res.json(rows.map(toPublicManpowerUser));
});

router.post("/admin/manpower-users", async (req, res): Promise<void> => {
  const parsed = insertManpowerUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(manpowerUsersTable)
    .where(eq(manpowerUsersTable.idName, parsed.data.idName));
  if (existing) {
    res.status(409).json({ error: "That ID name is already in use" });
    return;
  }

  const { password, ...rest } = parsed.data;
  const passwordHash = await hashPassword(password);

  const [created] = await db
    .insert(manpowerUsersTable)
    .values({ ...rest, passwordHash })
    .returning();

  res.status(201).json(toPublicManpowerUser(created));
});

router.patch(
  "/admin/manpower-users/:id/reset-password",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const password =
      typeof req.body?.password === "string" ? req.body.password : "";
    if (password.length < 6) {
      res.status(400).json({ error: "Password must be at least 6 characters" });
      return;
    }
    const [existing] = await db
      .select()
      .from(manpowerUsersTable)
      .where(eq(manpowerUsersTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const passwordHash = await hashPassword(password);
    const [updated] = await db
      .update(manpowerUsersTable)
      .set({ passwordHash })
      .where(eq(manpowerUsersTable.id, id))
      .returning();
    res.json(toPublicManpowerUser(updated));
  },
);

const leaveEntitlementSchema = z.object({
  annualLeaveEntitlement: z.string().regex(/^\d+(\.\d)?$/, "Enter a number"),
  compassionateLeaveEntitlement: z
    .string()
    .regex(/^\d+(\.\d)?$/, "Enter a number"),
  maternityPaternityLeaveEntitlement: z
    .string()
    .regex(/^\d+(\.\d)?$/, "Enter a number"),
});

router.patch(
  "/admin/manpower-users/:id/leave-entitlement",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const parsed = leaveEntitlementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const [existing] = await db
      .select()
      .from(manpowerUsersTable)
      .where(eq(manpowerUsersTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const [updated] = await db
      .update(manpowerUsersTable)
      .set(parsed.data)
      .where(eq(manpowerUsersTable.id, id))
      .returning();
    res.json(toPublicManpowerUser(updated));
  },
);

router.delete("/admin/manpower-users/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(manpowerUsersTable)
    .where(eq(manpowerUsersTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  await db.delete(manpowerUsersTable).where(eq(manpowerUsersTable.id, id));
  res.status(204).end();
});

export default router;
