import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  db,
  contractsTable,
  manpowerTable,
  hrManpowerRemarksTable,
  hrmsExternalManpowerTable,
} from "@workspace/db";
import {
  inactiveFromFor,
  isIsoDay,
  statusForInactiveFrom,
} from "@workspace/db/manpower-activity";
import { requireModule, requireSuperAdmin } from "../middlewares/auth";
import { linkedIdentities, manpowerIdentity } from "./manpower";

const router: IRouter = Router();

// Also what makes view-only stick: requireModule refuses writes from anyone
// who holds this module read-only, so the remark endpoint needs nothing extra.
router.use("/hr/manpower-database", requireModule("hr_administration"));

/** Long enough for a real note, short enough that a paste can't bloat a row. */
const REMARK_MAX = 2000;

/** Today in Malaysia as YYYY-MM-DD — the server clock is UTC, the contracts aren't. */
function todayMyt(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
}

/**
 * The master contracts behind the listed workers: each one's start date (the
 * register runs earliest contract first) and whether it is finished with.
 *
 * Finished is **Closed by the rule the contract's own status badge uses** —
 * `contractLifecycleStatus` in data-app's lib/contract-status.ts, fed by
 * `allSrfsClosed` in routes/contracts.ts: at least one non-cancelled SRF,
 * every one of them at SRF Submission "Complete", and a start date not still
 * in the future (that would read Pending). A cancelled master contract counts
 * as finished too. Reusing the badge's rule is the point: a contract this page
 * hides is one the contract pages call Closed.
 */
async function masterContracts(
  ids: number[],
): Promise<Map<number, { startDate: string | null; finished: boolean }>> {
  if (ids.length === 0) return new Map();
  const [masters, srfs] = await Promise.all([
    db
      .select({
        id: contractsTable.id,
        startDate: contractsTable.contractStartDate,
        cancelled: contractsTable.cancelled,
      })
      .from(contractsTable)
      .where(inArray(contractsTable.id, ids)),
    db
      .select({
        parentId: contractsTable.parentContractId,
        total: sql<number>`count(*)::int`,
        complete: sql<number>`(count(*) filter (where ${contractsTable.srfSubmission} = 'Complete'))::int`,
      })
      .from(contractsTable)
      .where(
        and(inArray(contractsTable.parentContractId, ids), eq(contractsTable.cancelled, false)),
      )
      .groupBy(contractsTable.parentContractId),
  ]);
  const allSrfsClosed = new Set(
    srfs.filter((s) => s.total > 0 && s.complete === s.total).map((s) => s.parentId),
  );
  const today = todayMyt();
  return new Map(
    masters.map((m) => {
      const start = m.startDate?.slice(0, 10) ?? null;
      const pending = start != null && start > today;
      return [
        m.id,
        { startDate: start, finished: m.cancelled || (allSrfsClosed.has(m.id) && !pending) },
      ];
    }),
  );
}

/**
 * What HRMS sent for the person a placement is linked to (lib/hrmsSync.ts).
 * HRMS owns the placement's position, attached-to, contract owner, contract
 * dates, phone and remark, and the sync has already written those onto it.
 * Name, IC and salary stay ODOS's — the contract side matches and
 * calculates on them — so HRMS's values are carried here for the page to
 * show beside them, with the HRMS-only fields (term, level, employer
 * contributions, allowances). Read-only: HRMS is where they are edited.
 */
const HRMS_COLUMNS = {
  hrmsId: hrmsExternalManpowerTable.hrmsId,
  deletedAt: hrmsExternalManpowerTable.deletedAt,
  name: hrmsExternalManpowerTable.name,
  icNumber: hrmsExternalManpowerTable.icNumber,
  phone: hrmsExternalManpowerTable.phone,
  position: hrmsExternalManpowerTable.position,
  attachedTo: hrmsExternalManpowerTable.attachedToName,
  contractPic: hrmsExternalManpowerTable.contractPic,
  contractTerm: hrmsExternalManpowerTable.contractTerm,
  level: hrmsExternalManpowerTable.level,
  age: hrmsExternalManpowerTable.age,
  basicSalary: hrmsExternalManpowerTable.basicSalary,
  basicEpf: hrmsExternalManpowerTable.basicEpf,
  basicSocso: hrmsExternalManpowerTable.basicSocso,
  basicEis: hrmsExternalManpowerTable.basicEis,
  otherAllowances: hrmsExternalManpowerTable.otherAllowances,
  contractStartDate: hrmsExternalManpowerTable.contractStartDate,
  contractEndDate: hrmsExternalManpowerTable.contractEndDate,
  remark: hrmsExternalManpowerTable.remark,
  lastWorkingDay: hrmsExternalManpowerTable.lastWorkingDay,
  terminationReason: hrmsExternalManpowerTable.terminationReason,
};

type HrmsColumns = { [K in keyof typeof HRMS_COLUMNS]: (typeof HRMS_COLUMNS)[K]["_"]["data"] | null };

function hrmsView(h: HrmsColumns | null) {
  if (!h || h.hrmsId == null) return null;
  const { deletedAt, ...fields } = h;
  return {
    ...fields,
    status: deletedAt
      ? ("removed" as const)
      : fields.lastWorkingDay
        ? ("terminated" as const)
        : ("linked" as const),
  };
}

/**
 * `GET /api/hr/manpower-database` — HR Contract Administration → Overall
 * Manpower Database: every worker on every contract's Active Manpower list,
 * in one place — except contracts that are finished with (asked for
 * 2026-10-06): a closed or cancelled contract's namelist is left out, by the
 * rule in `masterContracts` above.
 *
 * A read over `manpower`, not a table of its own: workers are added and
 * edited on their contract, and a second copy kept by HR would drift from the
 * one Payroll Summary and the MCS read. Active and Inactive both come back
 * (the page filters); discarded rows do not, exactly as on the contract.
 *
 * Basic salary is included (asked for 2026-10-06): this module's Payroll
 * Summary already shows every holder of it what each worker is paid, so it
 * widens nothing. The contract's commercial figures — claim rates, markup,
 * margin — stay out, as does the personal-details table beyond the IC that
 * `manpowerIdentity` already falls back to. The one thing HR writes here, the
 * remark, rides along from `hr_manpower_remarks`.
 */
router.get("/hr/manpower-database", async (_req, res): Promise<void> => {
  const [rows, linked] = await Promise.all([
    db
      .select({
        id: manpowerTable.id,
        name: manpowerTable.name,
        nric: manpowerTable.nric,
        position: manpowerTable.position,
        attachedTo: manpowerTable.attachedTo,
        reportingDepartment: manpowerTable.reportingDepartment,
        // `numeric`, so it arrives as a string and stays one in transit — the
        // client converts at the point of display, as Payroll Summary does.
        salary: manpowerTable.salary,
        contractStartDate: manpowerTable.contractStartDate,
        contractEndDate: manpowerTable.contractEndDate,
        status: manpowerTable.status,
        inactiveFrom: manpowerTable.inactiveFrom,
        inactiveSource: manpowerTable.inactiveSource,
        contractId: manpowerTable.contractId,
        // Null when the contract row no longer exists. Such workers are still
        // listed — someone has to be able to see they are there.
        contractRowId: contractsTable.id,
        parentContractId: contractsTable.parentContractId,
        ctrNumber: contractsTable.ctrNumber,
        runningNumber: contractsTable.runningNumber,
        plant: contractsTable.plant,
        subLocation: contractsTable.subLocation,
        contractDescription: contractsTable.description,
        remark: hrManpowerRemarksTable.remark,
        remarkUpdatedBy: hrManpowerRemarksTable.updatedByName,
        remarkUpdatedAt: hrManpowerRemarksTable.updatedAt,
        hrms: HRMS_COLUMNS,
      })
      .from(manpowerTable)
      .leftJoin(contractsTable, eq(contractsTable.id, manpowerTable.contractId))
      .leftJoin(
        hrManpowerRemarksTable,
        eq(hrManpowerRemarksTable.manpowerId, manpowerTable.id),
      )
      .leftJoin(
        hrmsExternalManpowerTable,
        eq(hrmsExternalManpowerTable.hrmsId, manpowerTable.hrmsId),
      )
      .where(isNull(manpowerTable.discardedAt))
      .orderBy(asc(manpowerTable.name), asc(manpowerTable.id)),
    linkedIdentities(),
  ]);

  // Workers hang off a master contract in practice; one registered against
  // an SRF is judged by the SRF's parent, which is where it would close.
  const masterOf = (r: (typeof rows)[number]) =>
    r.contractRowId == null ? null : (r.parentContractId ?? r.contractRowId);
  const masters = await masterContracts([
    ...new Set(rows.map(masterOf).filter((id): id is number => id != null)),
  ]);

  res.json(
    rows
      // Workers whose contract row is gone are kept: there is no contract to
      // call closed, and someone has to be able to see they are there.
      .filter((r) => {
        const id = masterOf(r);
        return id == null || !masters.get(id)?.finished;
      })
      .map((r) => {
        const id = masterOf(r);
        const { nric, contractRowId, hrms, ...row } = r;
        return {
          ...row,
          hrms: hrmsView(hrms),
          ...manpowerIdentity(nric, linked.get(row.id)),
          contractFound: contractRowId != null,
          /** The master contract's start date — what the register is ordered by. */
          masterContractStartDate: id == null ? null : (masters.get(id)?.startDate ?? null),
        };
      }),
  );
});

/**
 * `PUT /api/hr/manpower-database/:id/remark` — `{ remark }` sets the worker's
 * remark; a blank one clears it (the row is removed, so "no remark" is the
 * absence of one rather than an empty string). Returns the stored state.
 */
router.put(
  "/hr/manpower-database/:id/remark",
  async (req, res): Promise<void> => {
    const manpowerId = Number(req.params["id"]);
    if (!Number.isInteger(manpowerId) || manpowerId <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const raw: unknown = req.body?.remark;
    if (raw != null && typeof raw !== "string") {
      res.status(400).json({ error: "remark must be text" });
      return;
    }
    const remark = (raw ?? "").trim();
    if (remark.length > REMARK_MAX) {
      res
        .status(400)
        .json({ error: `A remark can be at most ${REMARK_MAX} characters` });
      return;
    }

    // Only a worker the database actually lists can carry a remark.
    const [worker] = await db
      .select({ id: manpowerTable.id, hrmsDeletedAt: hrmsExternalManpowerTable.deletedAt, hrmsId: hrmsExternalManpowerTable.hrmsId })
      .from(manpowerTable)
      .leftJoin(
        hrmsExternalManpowerTable,
        eq(hrmsExternalManpowerTable.hrmsId, manpowerTable.hrmsId),
      )
      .where(
        and(eq(manpowerTable.id, manpowerId), isNull(manpowerTable.discardedAt)),
      );
    if (!worker) {
      res.status(404).json({ error: "Worker not found" });
      return;
    }
    // HRMS's remark arrives with every sync; one written here would be lost.
    if (worker.hrmsId != null && worker.hrmsDeletedAt == null) {
      res.status(409).json({ error: "This worker's remark comes from HRMS. Change it there." });
      return;
    }

    if (!remark) {
      await db
        .delete(hrManpowerRemarksTable)
        .where(eq(hrManpowerRemarksTable.manpowerId, manpowerId));
      res.json({ remark: null, remarkUpdatedBy: null, remarkUpdatedAt: null });
      return;
    }

    const updatedByName =
      [req.user?.firstName, req.user?.lastName].filter(Boolean).join(" ") ||
      null;
    const [saved] = await db
      .insert(hrManpowerRemarksTable)
      .values({ manpowerId, remark, updatedByName })
      .onConflictDoUpdate({
        target: hrManpowerRemarksTable.manpowerId,
        set: { remark, updatedByName, updatedAt: new Date() },
      })
      .returning();
    res.json({
      remark: saved.remark,
      remarkUpdatedBy: saved.updatedByName,
      remarkUpdatedAt: saved.updatedAt,
    });
  },
);

/**
 * `PUT /api/hr/manpower-database/:id/inactive-date` — `{ lastWorkingDay }`
 * gives a placement its last working day in ODOS, or `null` clears it.
 * Super admins only (Jason, 2026-12-14).
 *
 * The date is what keeps a leaver in the months they worked: a placement made
 * Inactive with no date is hidden from every month, including the ones it was
 * billed and paid in. This is how those older Inactive rows get a date, and
 * how a person leaving one contract while staying on another is recorded.
 *
 * A date HRMS set (a termination) is refused: HRMS is where it is changed,
 * and the next sync would put it back.
 */
router.put(
  "/hr/manpower-database/:id/inactive-date",
  requireSuperAdmin,
  async (req, res): Promise<void> => {
    const manpowerId = Number(req.params["id"]);
    if (!Number.isInteger(manpowerId) || manpowerId <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const raw: unknown = req.body?.lastWorkingDay;
    if (raw !== null && !isIsoDay(raw)) {
      res.status(400).json({ error: "Last working day must be a date (YYYY-MM-DD), or null to clear it." });
      return;
    }
    const [worker] = await db
      .select({
        id: manpowerTable.id,
        status: manpowerTable.status,
        inactiveSource: manpowerTable.inactiveSource,
        contractStartDate: manpowerTable.contractStartDate,
      })
      .from(manpowerTable)
      .where(and(eq(manpowerTable.id, manpowerId), isNull(manpowerTable.discardedAt)));
    if (!worker) {
      res.status(404).json({ error: "Worker not found" });
      return;
    }
    if (worker.inactiveSource === "hrms_termination") {
      res.status(409).json({ error: "This date comes from a termination in HRMS. Change it there." });
      return;
    }
    const start = worker.contractStartDate?.slice(0, 10);
    if (raw && start && isIsoDay(start) && raw < start) {
      res.status(400).json({ error: "The last working day cannot be before the contract start date." });
      return;
    }
    const values = raw
      ? (() => {
          const inactiveFrom = inactiveFromFor(raw);
          return { inactiveFrom, inactiveSource: "manual", status: statusForInactiveFrom(inactiveFrom) };
        })()
      : // Clearing the date keeps the status as it is: an Inactive worker
        // stays Inactive, just without a date, as before this screen existed.
        { inactiveFrom: null, inactiveSource: null };
    const [row] = await db
      .update(manpowerTable)
      .set(values)
      .where(eq(manpowerTable.id, manpowerId))
      .returning({
        id: manpowerTable.id,
        status: manpowerTable.status,
        inactiveFrom: manpowerTable.inactiveFrom,
        inactiveSource: manpowerTable.inactiveSource,
      });
    res.json(row);
  },
);

/**
 * `GET /api/hr/manpower-database/hrms-unplaced` — people in HRMS's External
 * Manpower Database who are on no ODOS contract: no live placement links to
 * them. ODOS can't create a placement without a contract, so they are listed
 * here until someone adds them to one — with the same IC, which links them on
 * the next sync. Basic salary rides along under the same reasoning as the
 * main list's.
 */
router.get("/hr/manpower-database/hrms-unplaced", async (_req, res): Promise<void> => {
  const rows = await db
    .select(HRMS_COLUMNS)
    .from(hrmsExternalManpowerTable)
    .where(
      and(
        isNull(hrmsExternalManpowerTable.deletedAt),
        sql`not exists (select 1 from ${manpowerTable} where ${manpowerTable.hrmsId} = ${hrmsExternalManpowerTable.hrmsId} and ${manpowerTable.discardedAt} is null)`,
      ),
    )
    .orderBy(asc(hrmsExternalManpowerTable.name), asc(hrmsExternalManpowerTable.hrmsId));
  res.json(rows.map((r) => hrmsView(r)!));
});

export default router;
