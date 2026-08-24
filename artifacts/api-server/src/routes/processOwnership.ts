import { Router, type IRouter } from "express";
import { eq, and, or, ne, isNull, isNotNull, lte, gte, sql, count } from "drizzle-orm";
import {
  db,
  processOwnersTable,
  usersTable,
  hseManpowerTable,
  contractsTable,
  manpowerTable,
  manpowerLeaveApplicationsTable,
  manpowerOvertimeRequestsTable,
  hrmsTrainingRecordsTable,
  insertProcessOwnerSchema,
} from "@workspace/db";
import { requireSuperAdmin, MODULE_KEYS, type ModuleKey } from "../middlewares/auth";
import { logger } from "../lib/logger";

const router: IRouter = Router();

/** Human labels for the modules, so the admin page and the bell agree. */
export const MODULE_LABELS: Record<ModuleKey, string> = {
  contract_management: "Contract Management",
  hse: "HSE",
  system: "System",
  hr_administration: "HR Administration",
  hrms: "HRMS",
  oebt: "OEBT",
  facility_management: "Facility Management",
};

/**
 * `process_owners` ships after this table's consumers, so a database that
 * hasn't had the schema pushed yet answers 503 rather than throwing a raw
 * Postgres error at the client — same guard hseManpower uses.
 */
async function tableReady(): Promise<boolean> {
  try {
    await db.execute(sql`SELECT 1 FROM process_owners LIMIT 1`);
    return true;
  } catch (err: any) {
    if (err?.code === "42P01") return false;
    throw err;
  }
}

/* ── Assignment (super admin only) ─────────────────────────────────────── */

router.get("/admin/process-owners", requireSuperAdmin, async (_req, res): Promise<void> => {
  if (!(await tableReady())) {
    res.status(503).json({ error: "Process Ownership not ready. Please re-publish the app." });
    return;
  }
  const rows = await db
    .select({
      id: processOwnersTable.id,
      moduleKey: processOwnersTable.moduleKey,
      userId: processOwnersTable.userId,
      assignedAt: processOwnersTable.assignedAt,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      email: usersTable.email,
      position: usersTable.position,
      department: usersTable.department,
    })
    .from(processOwnersTable)
    .innerJoin(usersTable, eq(usersTable.id, processOwnersTable.userId));

  // Rows for a module key that no longer exists are dropped rather than
  // returned — retiring a module shouldn't surface a row nothing can render.
  const valid = new Set<string>(MODULE_KEYS);
  res.json(rows.filter((r) => valid.has(r.moduleKey)));
});

/** The pool an owner can be picked from: approved staff accounts only. */
router.get("/admin/process-owners/candidates", requireSuperAdmin, async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: usersTable.id,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      email: usersTable.email,
      position: usersTable.position,
      department: usersTable.department,
    })
    .from(usersTable)
    .where(eq(usersTable.status, "approved"));
  res.json(rows);
});

router.post("/admin/process-owners", requireSuperAdmin, async (req, res): Promise<void> => {
  if (!(await tableReady())) {
    res.status(503).json({ error: "Process Ownership not ready. Please re-publish the app." });
    return;
  }
  const parsed = insertProcessOwnerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!(MODULE_KEYS as readonly string[]).includes(parsed.data.moduleKey)) {
    res.status(400).json({ error: "Unknown module" });
    return;
  }
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, parsed.data.userId));
  if (!user || user.status !== "approved") {
    res.status(400).json({ error: "Owner must be an approved user" });
    return;
  }
  try {
    const [created] = await db
      .insert(processOwnersTable)
      .values({ ...parsed.data, assignedBy: req.user?.id ?? null })
      .returning();
    res.status(201).json(created);
  } catch (err: any) {
    // The (module_key, user_id) unique constraint — assigning twice is a
    // no-op from the caller's point of view, not an error worth a toast.
    if (err?.cause?.code === "23505" || err?.code === "23505") {
      res.status(200).json({ ok: true, alreadyAssigned: true });
      return;
    }
    throw err;
  }
});

router.delete("/admin/process-owners/:id", requireSuperAdmin, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  await db.delete(processOwnersTable).where(eq(processOwnersTable.id, id));
  res.status(204).end();
});

/* ── Notifications ─────────────────────────────────────────────────────── */

export type NotificationItem = {
  id: string;
  moduleKey: string;
  moduleLabel: string;
  severity: "critical" | "warning";
  title: string;
  detail: string;
  /**
   * Where to go to act on it. Null when the page that fixes it is
   * super-admin-only and the viewer isn't one: the item is still worth
   * knowing about, but a link they'd bounce off is worse than no link.
   */
  href: string | null;
  count: number;
};

/** An item before the viewer's role decides whether its link survives. */
type ProbeItem = Omit<NotificationItem, "href"> & { href: string; superAdminOnly?: boolean };

const EXPIRING_SOON_DAYS = 30;

/** How close to month end before "no PO for next month" is worth raising. */
const NEXT_MONTH_PO_WARNING_DAYS = 10;

/**
 * Today in the server's local timezone, not UTC.
 *
 * `toISOString()` would be UTC, and these probes compare against dates that
 * were entered as local calendar days — on a UTC server that is a whole day
 * out for eight hours of every Malaysian day, which at a month boundary
 * moves the alert into the wrong month entirely.
 */
function todayLocalIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Whole days from today to the last day of this month (0 on the last day). */
function daysLeftInMonth(): number {
  const d = new Date();
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return lastDay - d.getDate();
}

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Active manpower with no PO raised for this month / next month.
 *
 * Mirrors the PO/SRF tracker in the Active Manpower tab
 * (manpower-po-srf-tracking.tsx), including its one real limitation:
 * coverage is matched by NAME, because Stage 1's Manpower Details table
 * stores only the selected person's name on the SRF. (`monthlyManpowerIds`
 * exists but nothing ever writes it.) A month belongs to whichever of
 * `dateStart` / `srfDate` is set, same as the tracker.
 *
 * Matching is scoped per parent contract, so two contracts that happen to
 * have a same-named worker can't cover for each other.
 *
 * Roster rows with no name are skipped rather than counted as uncovered:
 * they cannot be matched to an SRF by name at all, so counting them would
 * raise a permanent alert nobody can clear — the exact failure mode that
 * kept this module silent before.
 */
async function monthlyPoCoverage(): Promise<{
  missingCurrent: number;
  missingNext: number;
}> {
  const now = new Date();
  const currentKey = monthKey(now);
  const nextKey = monthKey(new Date(now.getFullYear(), now.getMonth() + 1, 1));

  const roster = await db
    .select({
      contractId: manpowerTable.contractId,
      name: manpowerTable.name,
    })
    .from(manpowerTable)
    .where(
      and(
        isNull(manpowerTable.discardedAt),
        eq(manpowerTable.status, "Active"),
      ),
    );

  const srfs = await db
    .select({
      parentContractId: contractsTable.parentContractId,
      manpowerRows: contractsTable.manpowerRows,
      dateStart: contractsTable.dateStart,
      srfDate: contractsTable.srfDate,
      poNo: contractsTable.poNo,
    })
    .from(contractsTable)
    .where(
      and(
        isNotNull(contractsTable.parentContractId),
        eq(contractsTable.type, "Monthly Manpower"),
        eq(contractsTable.cancelled, false),
      ),
    );

  // "contractId|month|name" for every person an SRF *with a PO* covers.
  const covered = new Set<string>();
  for (const srf of srfs) {
    if (!srf.poNo?.trim() || srf.parentContractId == null) continue;
    const raw = srf.dateStart || srf.srfDate;
    if (!raw) continue;
    const d = new Date(raw);
    if (isNaN(d.getTime())) continue;
    const mk = monthKey(d);
    if (mk !== currentKey && mk !== nextKey) continue;
    for (const row of srf.manpowerRows ?? []) {
      const name = (row?.name || "").trim().toLowerCase();
      if (name) covered.add(`${srf.parentContractId}|${mk}|${name}`);
    }
  }

  let missingCurrent = 0;
  let missingNext = 0;
  for (const person of roster) {
    const name = (person.name || "").trim().toLowerCase();
    if (!name) continue;
    if (!covered.has(`${person.contractId}|${currentKey}|${name}`))
      missingCurrent++;
    if (!covered.has(`${person.contractId}|${nextKey}|${name}`)) missingNext++;
  }
  return { missingCurrent, missingNext };
}

/**
 * Action-needed probes, one per module.
 *
 * These are DERIVED on every read rather than stored, for the same reason
 * `pimsValidity` and open-action-item `overdue` are: a stored notification
 * goes stale the moment someone fixes the underlying record, and keeping it
 * fresh would need a scheduler this deployment doesn't have. Nothing to
 * mark read, nothing to clean up — an item disappears when the condition
 * that raised it clears.
 *
 * Only the modules with a probe below raise anything; the rest are assigned
 * but silent until a probe is written for them.
 */
const PROBES: Partial<Record<ModuleKey, () => Promise<ProbeItem[]>>> = {
  hse: async () => {
    const rows = await db
      .select()
      .from(hseManpowerTable)
      .where(isNull(hseManpowerTable.archivedAt));

    const PIMS = ["ogspValidity", "cidbValidity", "medicalValidity", "eVettingValidity", "safetyBriefingValidity"] as const;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let expired = 0;
    let expiring = 0;
    let incomplete = 0;
    for (const r of rows) {
      const dates = PIMS.map((f) => r[f]).filter((d): d is string => Boolean(d));
      if (dates.length < PIMS.length) {
        incomplete++;
        continue;
      }
      const earliest = dates.reduce((a, d) => (d < a ? d : a));
      const days = Math.round(
        (new Date(earliest + "T00:00:00").getTime() - today.getTime()) / 86_400_000,
      );
      if (days < 0) expired++;
      else if (days <= EXPIRING_SOON_DAYS) expiring++;
    }

    const items: ProbeItem[] = [];
    if (expired > 0)
      items.push({
        id: "hse-manpower-expired",
        moduleKey: "hse",
        moduleLabel: MODULE_LABELS.hse,
        severity: "critical",
        title: `${expired} ${expired === 1 ? "person has" : "people have"} expired plant entry`,
        detail: "PIMS validity has already lapsed — they cannot enter the plant.",
        href: "/hse/manpower",
        count: expired,
      });
    if (expiring > 0)
      items.push({
        id: "hse-manpower-expiring",
        moduleKey: "hse",
        moduleLabel: MODULE_LABELS.hse,
        severity: "warning",
        title: `${expiring} plant entry ${expiring === 1 ? "validity expires" : "validities expire"} within 30 days`,
        detail: "Renew before the date to avoid a gap in access.",
        href: "/hse/manpower",
        count: expiring,
      });
    if (incomplete > 0)
      items.push({
        id: "hse-manpower-incomplete",
        moduleKey: "hse",
        moduleLabel: MODULE_LABELS.hse,
        severity: "warning",
        title: `${incomplete} ${incomplete === 1 ? "record is" : "records are"} missing a PIMS certificate`,
        detail: "No PIMS validity can be computed until all five base certificates are on file.",
        href: "/hse/manpower",
        count: incomplete,
      });
    return items;
  },

  /*
   * Three rules, given by the business — see the note that used to stand
   * here: the workflow-status columns (`quotation_review_status`,
   * `quotation_submission_status`, `invoice_status`) are still unusable as
   * probe inputs, sitting at their default on essentially every row because
   * they shipped after the records did. None of the three below reads them.
   *
   *   1. SRFs past their end date that were never submitted Complete.
   *   2. Active manpower with no PO for NEXT month, once the current month
   *      is nearly over.
   *   3. Active manpower with no PO for the CURRENT month — the job is
   *      already being worked with nothing raised against it.
   */
  contract_management: async () => {
    const items: ProbeItem[] = [];
    const today = todayLocalIso();

    // ── 1. Pending closure ──────────────────────────────────────────────
    // The same reading as the "Pending Closure" card on the SRF list
    // (STATUS_PREDICATES.closure in srf-list.tsx): the job's end date has
    // passed but the SRF submission never reached Complete. isNull is
    // needed alongside `ne` because an SRF that never had a submission
    // status set has NULL there, and `ne` does not match NULL.
    const [closure] = await db
      .select({ n: count() })
      .from(contractsTable)
      .where(
        and(
          isNotNull(contractsTable.parentContractId),
          eq(contractsTable.cancelled, false),
          or(
            isNull(contractsTable.srfSubmission),
            ne(contractsTable.srfSubmission, "Complete"),
          ),
          isNotNull(contractsTable.dateEnd),
          sql`${contractsTable.dateEnd} < ${today}`,
        ),
      );
    if ((closure?.n ?? 0) > 0)
      items.push({
        id: "cm-pending-closure",
        moduleKey: "contract_management",
        moduleLabel: MODULE_LABELS.contract_management,
        severity: "warning",
        title: `${closure.n} SRF${closure.n === 1 ? "" : "s"} pending closure`,
        detail:
          "The job is past its end date but the SRF submission is not Complete.",
        href: "/contracts",
        count: closure.n,
      });

    // ── 2 & 3. Monthly manpower PO coverage ─────────────────────────────
    const { missingCurrent, missingNext } = await monthlyPoCoverage();
    const daysLeft = daysLeftInMonth();

    if (missingCurrent > 0)
      items.push({
        id: "cm-manpower-no-po-current",
        moduleKey: "contract_management",
        moduleLabel: MODULE_LABELS.contract_management,
        severity: "critical",
        title: `${missingCurrent} active manpower ${missingCurrent === 1 ? "has" : "have"} no PO for this month`,
        detail:
          "They are on site this month with nothing raised to bill against. Raise the Monthly Manpower SRF and its PO now.",
        href: "/contracts",
        count: missingCurrent,
      });

    // Only worth raising once the month is nearly out — earlier than that
    // there is still plenty of time and the alert is just noise.
    if (daysLeft <= NEXT_MONTH_PO_WARNING_DAYS && missingNext > 0)
      items.push({
        id: "cm-manpower-no-po-next",
        moduleKey: "contract_management",
        moduleLabel: MODULE_LABELS.contract_management,
        severity: "warning",
        title: `${missingNext} active manpower ${missingNext === 1 ? "has" : "have"} no PO for next month`,
        detail: `${daysLeft} day${daysLeft === 1 ? "" : "s"} left in this month — raise next month's SRF and PO before it starts.`,
        href: "/contracts",
        count: missingNext,
      });

    return items;
  },

  system: async () => {
    const items: ProbeItem[] = [];

    const [pending] = await db
      .select({ n: count() })
      .from(usersTable)
      .where(eq(usersTable.status, "pending"));
    if ((pending?.n ?? 0) > 0)
      items.push({
        id: "sys-pending-registrations",
        moduleKey: "system",
        moduleLabel: MODULE_LABELS.system,
        severity: "warning",
        title: `${pending.n} staff registration${pending.n === 1 ? "" : "s"} awaiting approval`,
        detail: "A pending account has no session — they can't sign in until approved.",
        href: "/admin/users",
        count: pending.n,
        superAdminOnly: true,
      });

    // Requested, and not yet allowed since that request. An older
    // allowedAt from a previous reset must not mask a fresh request.
    const [resets] = await db
      .select({ n: count() })
      .from(usersTable)
      .where(
        and(
          isNotNull(usersTable.passwordResetRequestedAt),
          or(
            isNull(usersTable.passwordResetAllowedAt),
            lte(usersTable.passwordResetAllowedAt, usersTable.passwordResetRequestedAt),
          ),
        ),
      );
    if ((resets?.n ?? 0) > 0)
      items.push({
        id: "sys-password-resets",
        moduleKey: "system",
        moduleLabel: MODULE_LABELS.system,
        severity: "warning",
        title: `${resets.n} password reset request${resets.n === 1 ? "" : "s"} waiting`,
        detail: "Each one needs a super admin to allow it before the user can reset.",
        href: "/admin/users",
        count: resets.n,
        superAdminOnly: true,
      });

    return items;
  },

  hr_administration: async () => {
    const items: ProbeItem[] = [];

    const [leave] = await db
      .select({ n: count() })
      .from(manpowerLeaveApplicationsTable)
      .where(eq(manpowerLeaveApplicationsTable.status, "cancellation_requested"));
    if ((leave?.n ?? 0) > 0)
      items.push({
        id: "hr-leave-cancellations",
        moduleKey: "hr_administration",
        moduleLabel: MODULE_LABELS.hr_administration,
        severity: "warning",
        title: `${leave.n} leave cancellation${leave.n === 1 ? "" : "s"} to action`,
        detail: "The leave stays booked until the cancellation is approved.",
        href: "/admin/leave-cancellations",
        count: leave.n,
        superAdminOnly: true,
      });

    const [ot] = await db
      .select({ n: count() })
      .from(manpowerOvertimeRequestsTable)
      .where(eq(manpowerOvertimeRequestsTable.status, "cancellation_requested"));
    if ((ot?.n ?? 0) > 0)
      items.push({
        id: "hr-ot-cancellations",
        moduleKey: "hr_administration",
        moduleLabel: MODULE_LABELS.hr_administration,
        severity: "warning",
        title: `${ot.n} overtime cancellation${ot.n === 1 ? "" : "s"} to action`,
        detail: "The overtime stays on record until the cancellation is approved.",
        href: "/admin/overtime-cancellations",
        count: ot.n,
        superAdminOnly: true,
      });

    return items;
  },

  hrms: async () => {
    const items: ProbeItem[] = [];
    const today = new Date().toISOString().slice(0, 10);
    const in30 = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

    // A record with no expiry date never expires — excluded by isNotNull
    // rather than being counted as overdue.
    const [expired] = await db
      .select({ n: count() })
      .from(hrmsTrainingRecordsTable)
      .where(
        and(
          isNotNull(hrmsTrainingRecordsTable.expiryDate),
          sql`${hrmsTrainingRecordsTable.expiryDate} < ${today}`,
        ),
      );
    if ((expired?.n ?? 0) > 0)
      items.push({
        id: "hrms-training-expired",
        moduleKey: "hrms",
        moduleLabel: MODULE_LABELS.hrms,
        severity: "critical",
        title: `${expired.n} training record${expired.n === 1 ? "" : "s"} expired`,
        detail: "The competency is no longer valid until it is renewed.",
        href: "/hrms/training",
        count: expired.n,
      });

    const [expiring] = await db
      .select({ n: count() })
      .from(hrmsTrainingRecordsTable)
      .where(
        and(
          isNotNull(hrmsTrainingRecordsTable.expiryDate),
          gte(hrmsTrainingRecordsTable.expiryDate, today),
          lte(hrmsTrainingRecordsTable.expiryDate, in30),
        ),
      );
    if ((expiring?.n ?? 0) > 0)
      items.push({
        id: "hrms-training-expiring",
        moduleKey: "hrms",
        moduleLabel: MODULE_LABELS.hrms,
        severity: "warning",
        title: `${expiring.n} training record${expiring.n === 1 ? "" : "s"} expiring within 30 days`,
        detail: "Book the renewal before the competency lapses.",
        href: "/hrms/training",
        count: expiring.n,
      });

    return items;
  },
};

/**
 * What the signed-in user is being asked to act on, across every module they
 * own. Super admins see every module's items — they own the whole system by
 * definition — everyone else sees only what they were assigned.
 */
router.get("/notifications", async (req, res): Promise<void> => {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: "Not signed in" });
    return;
  }

  let owned: ModuleKey[];
  if (user.role === "super_admin") {
    owned = [...MODULE_KEYS];
  } else if (!(await tableReady())) {
    res.json({ items: [], modules: [] });
    return;
  } else {
    const rows = await db
      .select({ moduleKey: processOwnersTable.moduleKey })
      .from(processOwnersTable)
      .where(eq(processOwnersTable.userId, user.id));
    const valid = new Set<string>(MODULE_KEYS);
    owned = rows.map((r) => r.moduleKey).filter((k): k is ModuleKey => valid.has(k));
  }

  const isSuperAdmin = user.role === "super_admin";
  const raw: ProbeItem[] = [];
  for (const key of owned) {
    const probe = PROBES[key];
    if (!probe) continue;
    try {
      raw.push(...(await probe()));
    } catch (err) {
      // One broken probe must not take the whole bell down.
      logger.warn(`notification probe failed for ${key}`, err as any);
    }
  }

  const items: NotificationItem[] = raw.map(({ superAdminOnly, href, ...rest }) => ({
    ...rest,
    href: superAdminOnly && !isSuperAdmin ? null : href,
  }));

  items.sort((a, b) => (a.severity === b.severity ? b.count - a.count : a.severity === "critical" ? -1 : 1));
  res.json({ items, modules: owned });
});

export default router;
