import { Router, type IRouter } from "express";
import { eq, desc, inArray } from "drizzle-orm";
import { z } from "zod/v4";
import {
  db,
  manpowerUsersTable,
  insertManpowerUserSchema,
  hashPassword,
  manpowerLeaveApplicationsTable,
  manpowerTable,
} from "@workspace/db";
import { requireAuth, requireModule } from "../middlewares/auth";

const router: IRouter = Router();

function toPublicManpowerUser<T extends { passwordHash: string }>(user: T) {
  const { passwordHash, ...rest } = user;
  return rest;
}

// Every route below requires an approved, authenticated super admin —
// same gate as every other admin route in this app.
router.use(
  "/admin/manpower-users",
  requireAuth,
  requireModule("hr_administration"),
);

const BALANCE_TRACKED_TYPES = [
  "Annual",
  "Compassionate",
  "Maternity/Paternity",
] as const;

router.get("/admin/manpower-users", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(manpowerUsersTable)
    .orderBy(desc(manpowerUsersTable.createdAt));

  if (rows.length === 0) {
    res.json([]);
    return;
  }

  // Same "used = sum of active + cancellation_requested applications"
  // logic as the Manpower-facing balance endpoint — a pending
  // cancellation still counts as used until HR actually approves it.
  const applications = await db
    .select()
    .from(manpowerLeaveApplicationsTable)
    .where(
      inArray(
        manpowerLeaveApplicationsTable.manpowerUserId,
        rows.map((r) => r.id),
      ),
    );

  const usedByUser = new Map<number, Record<string, number>>();
  for (const app of applications) {
    if (!(BALANCE_TRACKED_TYPES as readonly string[]).includes(app.leaveType))
      continue;
    if (!usedByUser.has(app.manpowerUserId)) {
      usedByUser.set(app.manpowerUserId, {
        Annual: 0,
        Compassionate: 0,
        "Maternity/Paternity": 0,
      });
    }
    usedByUser.get(app.manpowerUserId)![app.leaveType] +=
      Number(app.totalDays) || 0;
  }

  const withLeaveStats = rows.map((r) => {
    const used = usedByUser.get(r.id) ?? {
      Annual: 0,
      Compassionate: 0,
      "Maternity/Paternity": 0,
    };
    return {
      ...toPublicManpowerUser(r),
      leaveUsed: {
        annual: used.Annual,
        compassionate: used.Compassionate,
        maternityPaternity: used["Maternity/Paternity"],
      },
    };
  });

  const linkedIds = rows
    .map((r) => r.linkedManpowerId)
    .filter((id): id is number => id != null);

  let manpowerById = new Map<number, typeof manpowerTable.$inferSelect>();
  if (linkedIds.length > 0) {
    const manpowerRows = await db
      .select()
      .from(manpowerTable)
      .where(inArray(manpowerTable.id, linkedIds));
    manpowerById = new Map(manpowerRows.map((m) => [m.id, m]));
  }

  // Same formulas as the Active Manpower table itself (contract-workspace.tsx):
  // totalCost = salary × (1 + costMarkUp), claimRate = itemRate + claimMarkup,
  // profit = claimRate − totalCost. Kept in sync deliberately — these numbers
  // need to mean the same thing wherever they're shown.
  const withManpowerRecord = withLeaveStats.map((r) => {
    const m =
      r.linkedManpowerId != null
        ? manpowerById.get(r.linkedManpowerId)
        : undefined;
    if (!m) return { ...r, activeManpower: null };
    const salary = m.salary != null ? Number(m.salary) : null;
    const basicCosting = m.basicCosting != null ? Number(m.basicCosting) : null;
    const itemRate =
      m.contractItemRate != null ? Number(m.contractItemRate) : null;
    const claimMarkup = m.claimMarkup != null ? Number(m.claimMarkup) : null;
    const totalCost =
      salary != null && basicCosting != null
        ? salary * (basicCosting + 1)
        : null;
    const claimRate =
      itemRate != null || claimMarkup != null
        ? (itemRate ?? 0) + (claimMarkup ?? 0)
        : null;
    const profit =
      claimRate != null && totalCost != null ? claimRate - totalCost : null;
    return {
      ...r,
      activeManpower: {
        attachedTo: m.attachedTo,
        contractStartDate: m.contractStartDate,
        contractEndDate: m.contractEndDate,
        contractItem: m.contractItem,
        salary,
        totalCost,
        basicCosting,
        claimRate,
        profit,
        status: m.status,
      },
    };
  });

  res.json(withManpowerRecord);
});

router.post("/admin/manpower-users", async (req, res): Promise<void> => {
  const parsed = insertManpowerUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // Required for every new account from here on — per the updated
  // workflow, an account can only be created FROM an existing Active
  // Manpower record, never as a free-standing entry. The column itself
  // stays nullable (see the schema file) only for backward compatibility
  // with accounts that predate this rule.
  if (parsed.data.linkedManpowerId == null) {
    res.status(400).json({
      error:
        "Select an Active Manpower record to create this account from — accounts can no longer be created without one.",
    });
    return;
  }

  const [record] = await db
    .select()
    .from(manpowerTable)
    .where(eq(manpowerTable.id, parsed.data.linkedManpowerId));
  if (!record || record.discardedAt) {
    res
      .status(400)
      .json({ error: "That Active Manpower record doesn't exist" });
    return;
  }
  if (record.contractId !== parsed.data.attachedContractId) {
    res.status(400).json({
      error: "That record doesn't belong to the selected contract",
    });
    return;
  }

  const [alreadyLinked] = await db
    .select()
    .from(manpowerUsersTable)
    .where(
      eq(manpowerUsersTable.linkedManpowerId, parsed.data.linkedManpowerId),
    );
  if (alreadyLinked) {
    res.status(409).json({
      error: "This person already has an account on this contract",
    });
    return;
  }

  const [existingIdName] = await db
    .select()
    .from(manpowerUsersTable)
    .where(eq(manpowerUsersTable.idName, parsed.data.idName));
  if (existingIdName) {
    res.status(409).json({ error: "That ID name is already in use" });
    return;
  }

  const {
    password,
    name: _clientName,
    position: _clientPosition,
    ...rest
  } = parsed.data;
  const passwordHash = await hashPassword(password);

  // Name and Position are always copied from the Active Manpower record
  // itself, never taken from whatever the client sent — that's what
  // "details shall be copied from the active manpower" actually means:
  // the server is the one doing the copying, not just trusting the form.
  const [created] = await db
    .insert(manpowerUsersTable)
    .values({
      ...rest,
      name: record.name || "(no name on record)",
      position: record.position,
      passwordHash,
    })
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

const linkedManpowerSchema = z.object({
  linkedManpowerId: z.number().int().nullable(),
});

router.patch(
  "/admin/manpower-users/:id/linked-manpower",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const parsed = linkedManpowerSchema.safeParse(req.body);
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
    if (parsed.data.linkedManpowerId != null) {
      const [record] = await db
        .select()
        .from(manpowerTable)
        .where(eq(manpowerTable.id, parsed.data.linkedManpowerId));
      if (
        !record ||
        record.discardedAt ||
        record.contractId !== existing.attachedContractId
      ) {
        res.status(400).json({
          error:
            "That record doesn't belong to this account's attached contract",
        });
        return;
      }
      const [alreadyLinked] = await db
        .select()
        .from(manpowerUsersTable)
        .where(
          eq(manpowerUsersTable.linkedManpowerId, parsed.data.linkedManpowerId),
        );
      if (alreadyLinked && alreadyLinked.id !== id) {
        res.status(409).json({
          error: "That record is already linked to a different account",
        });
        return;
      }
      // Refresh name/position from the record — same authoritative-copy
      // rule as account creation, so relinking to a different person
      // doesn't leave the old name/position stuck on the account.
      const [updated] = await db
        .update(manpowerUsersTable)
        .set({
          linkedManpowerId: parsed.data.linkedManpowerId,
          name: record.name || "(no name on record)",
          position: record.position,
        })
        .where(eq(manpowerUsersTable.id, id))
        .returning();
      res.json(toPublicManpowerUser(updated));
      return;
    }
    const [updated] = await db
      .update(manpowerUsersTable)
      .set({ linkedManpowerId: parsed.data.linkedManpowerId })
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
