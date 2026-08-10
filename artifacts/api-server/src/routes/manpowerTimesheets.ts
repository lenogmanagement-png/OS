import { Router, type IRouter } from "express";
import { eq, and, asc, desc } from "drizzle-orm";
import {
  db,
  manpowerTimesheetPeriodsTable,
  insertManpowerTimesheetPeriodSchema,
  manpowerTimesheetEntriesTable,
  insertManpowerTimesheetEntrySchema,
  contractsTable,
  manpowerLeaveApplicationsTable,
  insertManpowerLeaveApplicationSchema,
  manpowerUsersTable,
} from "@workspace/db";
import { requireManpowerAuth } from "../middlewares/manpowerAuth";

const router: IRouter = Router();

router.use("/manpower/timesheet-periods", requireManpowerAuth);
router.use("/manpower/my-contract", requireManpowerAuth);

// Reference-only — just the CTR number, for display on the timesheet
// header. Deliberately narrow: a Manpower session has no business seeing
// the full contract record the way a staff session would.
router.get("/manpower/my-contract", async (req, res): Promise<void> => {
  const [contract] = await db
    .select({ id: contractsTable.id, ctrNumber: contractsTable.ctrNumber })
    .from(contractsTable)
    .where(eq(contractsTable.id, req.manpowerUser!.attachedContractId));
  res.json(contract ?? null);
});

// Fetches the period and, if found, verifies it actually belongs to the
// requesting Manpower user — every route below needs this same check, so
// one Manpower user can never read or edit another's timesheet just by
// guessing an id.
async function loadOwnedPeriod(periodId: number, manpowerUserId: number) {
  const [period] = await db
    .select()
    .from(manpowerTimesheetPeriodsTable)
    .where(eq(manpowerTimesheetPeriodsTable.id, periodId));
  if (!period || period.manpowerUserId !== manpowerUserId) return null;
  return period;
}

router.get("/manpower/timesheet-periods", async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(manpowerTimesheetPeriodsTable)
    .where(
      eq(manpowerTimesheetPeriodsTable.manpowerUserId, req.manpowerUser!.id),
    )
    .orderBy(desc(manpowerTimesheetPeriodsTable.dateStart));
  res.json(rows);
});

router.post("/manpower/timesheet-periods", async (req, res): Promise<void> => {
  const parsed = insertManpowerTimesheetPeriodSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db
    .insert(manpowerTimesheetPeriodsTable)
    .values({ ...parsed.data, manpowerUserId: req.manpowerUser!.id })
    .returning();
  res.status(201).json(created);
});

router.get(
  "/manpower/timesheet-periods/:id",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const period = await loadOwnedPeriod(id, req.manpowerUser!.id);
    if (!period) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const entries = await db
      .select()
      .from(manpowerTimesheetEntriesTable)
      .where(eq(manpowerTimesheetEntriesTable.periodId, id))
      .orderBy(asc(manpowerTimesheetEntriesTable.date));
    res.json({ ...period, entries });
  },
);

router.patch(
  "/manpower/timesheet-periods/:id",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const period = await loadOwnedPeriod(id, req.manpowerUser!.id);
    if (!period) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const merged = { ...period, ...req.body };
    const parsed = insertManpowerTimesheetPeriodSchema.safeParse(merged);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const [updated] = await db
      .update(manpowerTimesheetPeriodsTable)
      .set(parsed.data)
      .where(eq(manpowerTimesheetPeriodsTable.id, id))
      .returning();
    res.json(updated);
  },
);

// A Manpower user can delete their own timesheet — same ownership check
// as every other route on this period, so one account can never delete
// another's. Entries go first since nothing enforces a real foreign key
// here (matching this app's convention elsewhere), then the period
// itself.
router.delete(
  "/manpower/timesheet-periods/:id",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const period = await loadOwnedPeriod(id, req.manpowerUser!.id);
    if (!period) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    await db
      .delete(manpowerTimesheetEntriesTable)
      .where(eq(manpowerTimesheetEntriesTable.periodId, id));
    await db
      .delete(manpowerTimesheetPeriodsTable)
      .where(eq(manpowerTimesheetPeriodsTable.id, id));
    res.status(204).end();
  },
);

// Upsert — one call handles both "first time filling this date" and
// "editing a date already filled in", matching "fill in everyday also
// can, one go also can": the frontend never needs to know in advance
// whether a row exists yet.
router.put(
  "/manpower/timesheet-periods/:id/entries/:date",
  async (req, res): Promise<void> => {
    const periodId = Number(req.params.id);
    if (!Number.isInteger(periodId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const period = await loadOwnedPeriod(periodId, req.manpowerUser!.id);
    if (!period) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const parsed = insertManpowerTimesheetEntrySchema.safeParse({
      ...req.body,
      periodId,
      date: req.params.date,
    });
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const [existing] = await db
      .select()
      .from(manpowerTimesheetEntriesTable)
      .where(
        and(
          eq(manpowerTimesheetEntriesTable.periodId, periodId),
          eq(manpowerTimesheetEntriesTable.date, req.params.date),
        ),
      );

    if (existing) {
      const [updated] = await db
        .update(manpowerTimesheetEntriesTable)
        .set(parsed.data)
        .where(eq(manpowerTimesheetEntriesTable.id, existing.id))
        .returning();
      res.json(updated);
      return;
    }

    const [created] = await db
      .insert(manpowerTimesheetEntriesTable)
      .values(parsed.data)
      .returning();
    res.status(201).json(created);
  },
);

// ── Leave applications ──────────────────────────────────────────────
router.use("/manpower/leave-applications", requireManpowerAuth);
router.use("/manpower/leave-balance", requireManpowerAuth);

const BALANCE_TRACKED_TYPES = [
  "Annual",
  "Compassionate",
  "Maternity/Paternity",
] as const;
type BalanceTrackedType = (typeof BALANCE_TRACKED_TYPES)[number];

// Balance is always derived, never stored as a mutable counter —
// entitlement (set by HR on the account) minus the sum of totalDays
// across that person's "active" applications for that type.
// "cancellation_requested" rows still count against the balance until
// HR actually approves the cancellation (deletes the row) — the leave
// isn't restored just because someone asked to cancel it.
async function computeLeaveBalance(manpowerUserId: number) {
  const [user] = await db
    .select()
    .from(manpowerUsersTable)
    .where(eq(manpowerUsersTable.id, manpowerUserId));
  if (!user) return null;

  const applications = await db
    .select()
    .from(manpowerLeaveApplicationsTable)
    .where(eq(manpowerLeaveApplicationsTable.manpowerUserId, manpowerUserId));

  const usedByType: Record<BalanceTrackedType, number> = {
    Annual: 0,
    Compassionate: 0,
    "Maternity/Paternity": 0,
  };
  for (const app of applications) {
    if ((BALANCE_TRACKED_TYPES as readonly string[]).includes(app.leaveType)) {
      usedByType[app.leaveType as BalanceTrackedType] +=
        Number(app.totalDays) || 0;
    }
  }

  return {
    Annual: Number(user.annualLeaveEntitlement) - usedByType.Annual,
    Compassionate:
      Number(user.compassionateLeaveEntitlement) - usedByType.Compassionate,
    "Maternity/Paternity":
      Number(user.maternityPaternityLeaveEntitlement) -
      usedByType["Maternity/Paternity"],
  };
}

router.get("/manpower/leave-balance", async (req, res): Promise<void> => {
  const balance = await computeLeaveBalance(req.manpowerUser!.id);
  if (!balance) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(balance);
});

router.get("/manpower/leave-applications", async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(manpowerLeaveApplicationsTable)
    .where(
      eq(manpowerLeaveApplicationsTable.manpowerUserId, req.manpowerUser!.id),
    )
    .orderBy(desc(manpowerLeaveApplicationsTable.dateApplied));
  res.json(rows);
});

router.post("/manpower/leave-applications", async (req, res): Promise<void> => {
  const parsed = insertManpowerLeaveApplicationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const balanceBefore = await computeLeaveBalance(req.manpowerUser!.id);
  if (!balanceBefore) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  // Unpaid leave isn't tracked against any entitlement — unlimited by
  // definition. Every other type must have enough remaining balance.
  if (
    (BALANCE_TRACKED_TYPES as readonly string[]).includes(parsed.data.leaveType)
  ) {
    const type = parsed.data.leaveType as BalanceTrackedType;
    const requested = Number(parsed.data.totalDays);
    if (requested > balanceBefore[type]) {
      res.status(400).json({
        error: `Not enough ${type} leave balance — ${balanceBefore[type]} day(s) remaining, ${requested} requested.`,
      });
      return;
    }
  }

  const [created] = await db
    .insert(manpowerLeaveApplicationsTable)
    .values({
      ...parsed.data,
      manpowerUserId: req.manpowerUser!.id,
      status: "active",
      dateApplied: new Date().toISOString().slice(0, 10),
      // Snapshot the balance AFTER this application, for the printed
      // form — computed once here, never recalculated retroactively.
      annualLeaveBalance: String(
        balanceBefore.Annual -
          (parsed.data.leaveType === "Annual"
            ? Number(parsed.data.totalDays)
            : 0),
      ),
      compassionateLeaveBalance: String(
        balanceBefore.Compassionate -
          (parsed.data.leaveType === "Compassionate"
            ? Number(parsed.data.totalDays)
            : 0),
      ),
      maternityPaternityLeaveBalance: String(
        balanceBefore["Maternity/Paternity"] -
          (parsed.data.leaveType === "Maternity/Paternity"
            ? Number(parsed.data.totalDays)
            : 0),
      ),
    })
    .returning();
  res.status(201).json(created);
});

// Manpower requests cancellation — does NOT restore the balance or
// delete anything by itself. Only a super admin approving it does that
// (see adminManpowerLeave.ts). This just flips status and records why,
// so HR has something to review.
router.post(
  "/manpower/leave-applications/:id/request-cancellation",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const remark =
      typeof req.body?.remark === "string" ? req.body.remark.trim() : "";
    if (!remark) {
      res
        .status(400)
        .json({ error: "A reason for the cancellation is required" });
      return;
    }
    const [app] = await db
      .select()
      .from(manpowerLeaveApplicationsTable)
      .where(eq(manpowerLeaveApplicationsTable.id, id));
    if (!app || app.manpowerUserId !== req.manpowerUser!.id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (app.status !== "active") {
      res.status(400).json({ error: "This application isn't active" });
      return;
    }
    const [updated] = await db
      .update(manpowerLeaveApplicationsTable)
      .set({ status: "cancellation_requested", cancellationRemark: remark })
      .where(eq(manpowerLeaveApplicationsTable.id, id))
      .returning();
    res.json(updated);
  },
);

export default router;
