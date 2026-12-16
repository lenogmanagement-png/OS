import { Router, type IRouter } from "express";
import multer from "multer";
import {
  digitsOnly,
  nameKey,
  nameTokens,
  namesOverlap,
} from "../lib/workerNames";
import OpenAI from "openai";
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import {
  db,
  contractsTable,
  manpowerTable,
  hrPayrollSummaryLinesTable,
  type HrPayrollAdjustment,
} from "@workspace/db";
import { requireModule } from "../middlewares/auth";
import { activeInMonthSql } from "../lib/manpowerActivitySql";

const router: IRouter = Router();

router.use("/hr/payroll-summary", requireModule("hr_administration"));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 12 },
});

/** Money columns HR types, in the order the table shows them. */
const MONEY_FIELDS = [
  "basicSalary",
  "otNormal",
  "otSunPh",
  "empEpf",
  "empSocso",
  "empEis",
  "pcb",
  "emplyrEpf",
  "emplyrSocso",
  "emplyrEis",
  "hrdf",
] as const;
type MoneyField = (typeof MONEY_FIELDS)[number];

const num = (v: unknown): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v !== "string") return 0;
  // Payslips print "1,234.50", "RM 1,234.50" and "(120.00)" for a negative.
  const negative = /^\s*\(.*\)\s*$/.test(v);
  const n = Number(v.replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(n)) return 0;
  return negative ? -Math.abs(n) : n;
};

const round2 = (n: number) => parseFloat(n.toFixed(2));
const money = (n: number) => round2(n).toFixed(2);

/**
 * An additions or deductions list, normalised.
 *
 * Amounts are stored as MAGNITUDES in both lists: the list a row sits in is
 * what carries its sign — an addition adds, a deduction subtracts. Without
 * that rule a deduction written the accounting way, "(120.00)", parses to
 * −120 and is then subtracted, so an advance *raises* the worker's pay. A
 * negative in either list is a data-entry error rather than a meaningful
 * value; the way to reduce pay is a deduction, which is what the column is.
 * Mirrored client-side by `sumAdj` in `lib/hr-payroll-api.ts`.
 */
function adjustments(v: unknown): HrPayrollAdjustment[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((a) => {
      const o = (a ?? {}) as Record<string, unknown>;
      return {
        label: String(o["label"] ?? "").slice(0, 120),
        amount: round2(Math.abs(num(o["amount"]))),
      };
    })
    .filter((a) => a.label !== "" || a.amount !== 0)
    .slice(0, 20);
}

const sum = (list: HrPayrollAdjustment[]) =>
  list.reduce((t, a) => t + Math.abs(num(a.amount)), 0);

/**
 * Nett Wages and Total Cost, derived here and mirrored client-side in
 * `lib/hr-payroll-api.ts`. Never stored — see the schema comment.
 */
function totalsFor(line: {
  basicSalary: string | number;
  otNormal: string | number;
  otSunPh: string | number;
  empEpf: string | number;
  empSocso: string | number;
  empEis: string | number;
  pcb: string | number;
  emplyrEpf: string | number;
  emplyrSocso: string | number;
  emplyrEis: string | number;
  hrdf: string | number;
  otherDeduction?: string | number | null;
  skbbk?: string | number | null;
  zakat?: string | number | null;
  cp38?: string | number | null;
  additions: HrPayrollAdjustment[] | null;
  deductions: HrPayrollAdjustment[] | null;
}) {
  const gross =
    num(line.basicSalary) +
    num(line.otNormal) +
    num(line.otSunPh) +
    sum(line.additions ?? []) -
    sum(line.deductions ?? []);
  // Infotech's other employee deductions (ECS rows from HRMS) come off nett only.
  const nett =
    gross -
    num(line.empEpf) -
    num(line.empSocso) -
    num(line.empEis) -
    num(line.pcb) -
    num(line.otherDeduction) -
    num(line.skbbk) -
    num(line.zakat) -
    num(line.cp38);
  const total =
    gross +
    num(line.emplyrEpf) +
    num(line.emplyrSocso) +
    num(line.emplyrEis) +
    num(line.hrdf);
  return { gross: round2(gross), nettWages: round2(nett), totalCost: round2(total) };
}

/** Rejects a period that isn't a real month, so a bad URL can't create one. */
function parsePeriod(
  yearRaw: unknown,
  monthRaw: unknown,
): { year: number; month: number } | null {
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  return { year, month };
}

/**
 * Every worker the Payroll Summary covers in `month` (YYYY-MM, default the
 * current month in Malaysia): the manpower roster across every contract, not
 * discarded, and Active in that month by `activeInMonth`
 * (lib/db/src/manpowerActivity.ts). A leaver with a last working day stays
 * on the roster for every month up to and including that day's month, keyed
 * in or not, and leaves it from the next (Jason, 2026-12-14). A placement
 * made Inactive with no date is off every month, as before.
 *
 * Payroll rows already written for someone off the roster are still returned
 * (see the read below), so a leaver's history never disappears from the
 * month it belongs to.
 */
async function roster(contractId?: number | null, month?: string) {
  return db
    .select({
      manpowerId: manpowerTable.id,
      name: manpowerTable.name,
      nric: manpowerTable.nric,
      position: manpowerTable.position,
      status: manpowerTable.status,
      inactiveFrom: manpowerTable.inactiveFrom,
      inactiveSource: manpowerTable.inactiveSource,
      contractId: manpowerTable.contractId,
      ctrNumber: contractsTable.ctrNumber,
      plant: contractsTable.plant,
      // Carried for the contract picker: two SRFs under the same Sub-CTR
      // share a ctrNumber and a plant, so those two alone cannot tell them
      // apart. See the label built in the contracts endpoint.
      parentContractId: contractsTable.parentContractId,
      runningNumber: contractsTable.runningNumber,
      subLocation: contractsTable.subLocation,
      contractDescription: contractsTable.description,
    })
    .from(manpowerTable)
    .leftJoin(contractsTable, eq(manpowerTable.contractId, contractsTable.id))
    .where(
      and(
        activeInMonthSql(month),
        // A scoped roster is the same roster narrowed, never a different
        // query — so "all contracts" and one contract can never disagree
        // about who is Active.
        contractId == null
          ? undefined
          : eq(manpowerTable.contractId, contractId),
      ),
    )
    .orderBy(asc(contractsTable.ctrNumber), asc(manpowerTable.name));
}

/** A parsed period as YYYY-MM, the month key `activeInMonth` reads. */
function periodKey(p: { year: number; month: number }): string {
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}

/** `?contractId=` when it names a real contract, null for "all contracts". */
function parseContractId(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * `GET /api/hr/payroll-summary/months?year=YYYY` — the twelve month cards.
 *
 * All twelve come back whatever the year, each with how many workers have
 * been keyed in and what they cost. The front page decides which to present
 * as current and which as backlog; the server does not hide a future month,
 * because a year keyed in advance is a legitimate thing to look at.
 */
router.get("/hr/payroll-summary/months", async (req, res): Promise<void> => {
  const year = Number(req.query["year"]);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    res.status(400).json({ error: "A valid ?year is required" });
    return;
  }

  const lines = await db
    .select()
    .from(hrPayrollSummaryLinesTable)
    .where(eq(hrPayrollSummaryLinesTable.periodYear, year));

  // Each card counts the roster of its own month: a leaver counts in the
  // months they worked and not after.
  const rosterSizes = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      roster(null, `${year}-${String(i + 1).padStart(2, "0")}`).then((r) => r.length),
    ),
  );
  const rosterSize = (await roster()).length;

  const months = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    const forMonth = lines.filter((l) => l.periodMonth === month);
    let totalCost = 0;
    let nettWages = 0;
    let latest: Date | null = null;
    for (const l of forMonth) {
      const t = totalsFor(l);
      totalCost += t.totalCost;
      nettWages += t.nettWages;
      if (!latest || l.updatedAt > latest) latest = l.updatedAt;
    }
    return {
      year,
      month,
      filledCount: forMonth.length,
      rosterCount: rosterSizes[i],
      totalCost: money(totalCost),
      nettWages: money(nettWages),
      updatedAt: latest ? latest.toISOString() : null,
    };
  });

  res.json({ year, rosterCount: rosterSize, months });
});

/** One contract as the pickers and the drill-down list show it. */
type ContractEntry = {
  contractId: number;
  ctrNumber: string | null;
  plant: string | null;
  isSrf: boolean;
  /** What to show — unique even between sibling SRFs. */
  label: string;
  description: string | null;
  headcount: number;
};

/**
 * Groups a roster into the contracts it hangs off.
 *
 * Shared by the picker endpoint and the month's contract breakdown so the two
 * can never disagree about how a contract is named or how many people are on
 * it. Manpower with no contract is counted, never dropped — someone has to be
 * able to see it is there.
 */
function groupByContract(people: Awaited<ReturnType<typeof roster>>): {
  contracts: ContractEntry[];
  unassigned: number;
  total: number;
} {
  const byContract = new Map<number, ContractEntry>();
  let unassigned = 0;

  for (const p of people) {
    if (p.contractId == null) {
      unassigned += 1;
      continue;
    }
    const hit = byContract.get(p.contractId);
    if (hit) {
      hit.headcount += 1;
      continue;
    }
    // An SRF inherits its parent's CTR number and plant, so two SRFs under
    // one Sub-CTR are identical on both. The running number and the job
    // description are what a person actually tells them apart by; the id is
    // the last resort so that no two entries can ever read the same.
    const isSrf = p.parentContractId != null;
    const parts = [
      p.ctrNumber,
      isSrf && p.runningNumber ? `SRF ${p.runningNumber}` : null,
      p.plant,
      p.subLocation,
    ].filter((v): v is string => typeof v === "string" && v.trim() !== "");
    const label = parts.length
      ? parts.join(" · ").slice(0, 120)
      : `${isSrf ? "SRF" : "Contract"} #${p.contractId}`;
    byContract.set(p.contractId, {
      contractId: p.contractId,
      ctrNumber: p.ctrNumber,
      plant: p.plant,
      isSrf,
      label,
      // Kept out of the label and shown beneath it: it is the longest thing
      // on the row and would push the identifying part out of the trigger.
      description: p.contractDescription,
      headcount: 1,
    });
  }

  // Anything still ambiguous gets its id appended rather than left to guess.
  const seen = new Map<string, number>();
  for (const e of byContract.values())
    seen.set(e.label, (seen.get(e.label) ?? 0) + 1);
  for (const e of byContract.values())
    if ((seen.get(e.label) ?? 0) > 1) e.label = `${e.label} (#${e.contractId})`;

  return {
    contracts: [...byContract.values()].sort((a, b) =>
      a.label.localeCompare(b.label),
    ),
    unassigned,
    total: people.length,
  };
}

/**
 * `GET /api/hr/payroll-summary/contracts` — the contracts to choose between.
 *
 * Only contracts that actually have Active manpower on them: a contract with
 * nobody to pay is not a payroll import target, and listing every contract
 * ever raised would bury the handful that matter. Master contracts and SRFs
 * both appear — manpower hangs off whichever row it was registered against.
 */
router.get("/hr/payroll-summary/contracts", async (_req, res): Promise<void> => {
  res.json(groupByContract(await roster()));
});

/**
 * `GET /api/hr/payroll-summary/:year/:month/contracts` — the month, split by
 * contract. The step between picking a month and keying in a worker list.
 *
 * A month's keyed-in figures are attributed to whatever contract the worker
 * sits on *now*, including someone already keyed in who has since left the
 * roster — the scoped worker list returns those same leavers, so a card's
 * figures and the list it opens always agree. The unassigned bucket and the
 * overall totals are returned alongside rather than being left for the client
 * to derive, so "Overall" reads the same number the cards add up to.
 */
router.get(
  "/hr/payroll-summary/:year/:month/contracts",
  async (req, res): Promise<void> => {
    const period = parsePeriod(req.params.year, req.params.month);
    if (!period) {
      res.status(400).json({ error: "Invalid period" });
      return;
    }

    const [people, lines] = await Promise.all([
      roster(null, periodKey(period)),
      db
        .select()
        .from(hrPayrollSummaryLinesTable)
        .where(
          and(
            eq(hrPayrollSummaryLinesTable.periodYear, period.year),
            eq(hrPayrollSummaryLinesTable.periodMonth, period.month),
          ),
        ),
    ]);

    const grouped = groupByContract(people);

    // Where each keyed-in worker's money belongs. Anyone keyed in who is no
    // longer on the roster is looked up individually, the same way the worker
    // list picks up its strays.
    const contractOf = new Map<number, number | null>(
      people.map((p) => [p.manpowerId, p.contractId]),
    );
    const strayIds = lines
      .map((l) => l.manpowerId)
      .filter((id) => !contractOf.has(id));
    if (strayIds.length) {
      const strays = await db
        .select({ manpowerId: manpowerTable.id, contractId: manpowerTable.contractId })
        .from(manpowerTable)
        .where(inArray(manpowerTable.id, strayIds));
      for (const s of strays) contractOf.set(s.manpowerId, s.contractId);
    }

    type Tally = {
      filledCount: number;
      totalCost: number;
      nettWages: number;
      updatedAt: Date | null;
    };
    const blank = (): Tally => ({
      filledCount: 0,
      totalCost: 0,
      nettWages: 0,
      updatedAt: null,
    });
    const tallies = new Map<number, Tally>();
    const unassignedTally = blank();
    const overallTally = blank();

    const add = (t: Tally, totalCost: number, nettWages: number, at: Date) => {
      t.filledCount += 1;
      t.totalCost += totalCost;
      t.nettWages += nettWages;
      if (!t.updatedAt || at > t.updatedAt) t.updatedAt = at;
    };

    for (const l of lines) {
      const t = totalsFor(l);
      add(overallTally, t.totalCost, t.nettWages, l.updatedAt);
      const cid = contractOf.get(l.manpowerId) ?? null;
      if (cid == null) {
        add(unassignedTally, t.totalCost, t.nettWages, l.updatedAt);
        continue;
      }
      let tally = tallies.get(cid);
      if (!tally) {
        tally = blank();
        tallies.set(cid, tally);
      }
      add(tally, t.totalCost, t.nettWages, l.updatedAt);
    }

    const shape = (t: Tally) => ({
      filledCount: t.filledCount,
      totalCost: money(t.totalCost),
      nettWages: money(t.nettWages),
      updatedAt: t.updatedAt ? t.updatedAt.toISOString() : null,
    });

    res.json({
      year: period.year,
      month: period.month,
      contracts: grouped.contracts.map((c) => ({
        ...c,
        ...shape(tallies.get(c.contractId) ?? blank()),
      })),
      unassigned: { headcount: grouped.unassigned, ...shape(unassignedTally) },
      overall: { headcount: grouped.total, ...shape(overallTally) },
    });
  },
);

/**
 * `GET /api/hr/payroll-summary/:year/:month` — the month's worker list.
 *
 * Every rostered worker comes back whether or not they have been keyed in;
 * an unkeyed worker's figures are all blank, which is what "not connected to
 * any contract" means in practice — nothing is pre-filled from the contract,
 * the quotation or the claim.
 */
router.get("/hr/payroll-summary/:year/:month", async (req, res): Promise<void> => {
  const period = parsePeriod(req.params.year, req.params.month);
  if (!period) {
    res.status(400).json({ error: "Invalid period" });
    return;
  }

  const contractId = parseContractId(req.query["contractId"]);

  const [people, lines] = await Promise.all([
    roster(contractId, periodKey(period)),
    db
      .select()
      .from(hrPayrollSummaryLinesTable)
      .where(
        and(
          eq(hrPayrollSummaryLinesTable.periodYear, period.year),
          eq(hrPayrollSummaryLinesTable.periodMonth, period.month),
        ),
      ),
  ]);

  const byManpower = new Map(lines.map((l) => [l.manpowerId, l]));
  const onRoster = new Set(people.map((p) => p.manpowerId));

  // A worker who has left the roster but was already keyed into this month
  // still belongs to it. Their record is fetched individually rather than
  // widening the roster query, so the roster stays "who is Active that month".
  const strayIds = lines.map((l) => l.manpowerId).filter((id) => !onRoster.has(id));
  const strays = strayIds.length
    ? await db
        .select({
          manpowerId: manpowerTable.id,
          name: manpowerTable.name,
          nric: manpowerTable.nric,
          position: manpowerTable.position,
          status: manpowerTable.status,
          inactiveFrom: manpowerTable.inactiveFrom,
          inactiveSource: manpowerTable.inactiveSource,
          contractId: manpowerTable.contractId,
          ctrNumber: contractsTable.ctrNumber,
          plant: contractsTable.plant,
        })
        .from(manpowerTable)
        .leftJoin(contractsTable, eq(manpowerTable.contractId, contractsTable.id))
        .where(
          and(
            inArray(manpowerTable.id, strayIds),
            // A stray is scoped the same way the roster is, or picking a
            // contract would still show leavers from every other one.
            contractId == null
              ? undefined
              : eq(manpowerTable.contractId, contractId),
          ),
        )
    : [];

  const rows = [...people, ...strays].map((p) => {
    const line = byManpower.get(p.manpowerId) ?? null;
    const figures = line
      ? {
          empCode: line.empCode,
          basicSalary: line.basicSalary,
          otNormal: line.otNormal,
          otSunPh: line.otSunPh,
          empEpf: line.empEpf,
          empSocso: line.empSocso,
          empEis: line.empEis,
          pcb: line.pcb,
          emplyrEpf: line.emplyrEpf,
          emplyrSocso: line.emplyrSocso,
          emplyrEis: line.emplyrEis,
          hrdf: line.hrdf,
          additions: line.additions ?? [],
          deductions: line.deductions ?? [],
          remark: line.remark,
          otherDeduction: line.otherDeduction,
          skbbk: line.skbbk,
          zakat: line.zakat,
          cp38: line.cp38,
          ecsStatus: line.ecsStatus,
          ecsSource: line.ecsSource,
          importedAt: line.importedAt ? line.importedAt.toISOString() : null,
          importedFrom: line.importedFrom,
          updatedAt: line.updatedAt.toISOString(),
        }
      : null;
    return {
      ...p,
      onRoster: onRoster.has(p.manpowerId),
      filled: line !== null,
      ...(figures ?? {
        empCode: null,
        basicSalary: null,
        otNormal: null,
        otSunPh: null,
        empEpf: null,
        empSocso: null,
        empEis: null,
        pcb: null,
        emplyrEpf: null,
        emplyrSocso: null,
        emplyrEis: null,
        hrdf: null,
        additions: [] as HrPayrollAdjustment[],
        deductions: [] as HrPayrollAdjustment[],
        remark: null,
        otherDeduction: null,
        skbbk: null,
        zakat: null,
        cp38: null,
        ecsStatus: null,
        ecsSource: null,
        importedAt: null,
        importedFrom: null,
        updatedAt: null,
      }),
    };
  });

  res.json({ year: period.year, month: period.month, contractId, rows });
});

/**
 * A row HRMS's ECS payroll wrote is HRMS's: it is corrected there, through
 * its review and approval, never edited, cleared or re-imported here.
 */
async function ecsLocked(year: number, month: number, manpowerId: number): Promise<string | null> {
  const [row] = await db
    .select({ status: hrPayrollSummaryLinesTable.ecsStatus, id: hrPayrollSummaryLinesTable.ecsWorkerMonthId })
    .from(hrPayrollSummaryLinesTable)
    .where(
      and(
        eq(hrPayrollSummaryLinesTable.periodYear, year),
        eq(hrPayrollSummaryLinesTable.periodMonth, month),
        eq(hrPayrollSummaryLinesTable.manpowerId, manpowerId),
      ),
    );
  return row?.id != null ? (row.status ?? "reviewed") : null;
}

const ECS_LOCKED_ERROR =
  "This month comes from HRMS ECS payroll and is locked here. Correct it in HRMS (ECS Payroll Review & Approval).";

/** The stored shape of one keyed-in row, from whatever the client sent. */
function normalizeBody(body: Record<string, unknown>) {
  const figures = {} as Record<MoneyField, string>;
  for (const f of MONEY_FIELDS) figures[f] = money(num(body[f]));
  const empCode =
    typeof body["empCode"] === "string" && body["empCode"].trim() !== ""
      ? body["empCode"].trim().slice(0, 60)
      : null;
  const remark =
    typeof body["remark"] === "string" && body["remark"].trim() !== ""
      ? body["remark"].trim().slice(0, 500)
      : null;
  return {
    ...figures,
    empCode,
    remark,
    additions: adjustments(body["additions"]),
    deductions: adjustments(body["deductions"]),
  };
}

/**
 * `PUT /api/hr/payroll-summary/:year/:month/:manpowerId` — key in one worker.
 *
 * An upsert rather than a create/update pair: the month's table shows a row
 * for every rostered worker whether or not one exists yet, so the client has
 * no way to know which it is doing and should not have to.
 */
router.put(
  "/hr/payroll-summary/:year/:month/:manpowerId",
  async (req, res): Promise<void> => {
    const period = parsePeriod(req.params.year, req.params.month);
    const manpowerId = Number(req.params.manpowerId);
    if (!period || !Number.isInteger(manpowerId)) {
      res.status(400).json({ error: "Invalid period or worker" });
      return;
    }

    const [worker] = await db
      .select({ id: manpowerTable.id })
      .from(manpowerTable)
      .where(eq(manpowerTable.id, manpowerId))
      .limit(1);
    if (!worker) {
      res.status(404).json({ error: "Manpower record not found" });
      return;
    }

    if (await ecsLocked(period.year, period.month, manpowerId)) {
      res.status(409).json({ error: ECS_LOCKED_ERROR });
      return;
    }
    const values = normalizeBody((req.body ?? {}) as Record<string, unknown>);
    const [row] = await db
      .insert(hrPayrollSummaryLinesTable)
      .values({
        periodYear: period.year,
        periodMonth: period.month,
        manpowerId,
        ...values,
      })
      .onConflictDoUpdate({
        target: [
          hrPayrollSummaryLinesTable.periodYear,
          hrPayrollSummaryLinesTable.periodMonth,
          hrPayrollSummaryLinesTable.manpowerId,
        ],
        // A hand edit clears the import marks: once a human has been through
        // the figures they are no longer "as read off a PDF".
        set: { ...values, importedAt: null, importedFrom: null },
      })
      .returning();

    res.json({ ...row, ...totalsFor(row) });
  },
);

/** `DELETE /api/hr/payroll-summary/:year/:month/:manpowerId` — clear a row. */
router.delete(
  "/hr/payroll-summary/:year/:month/:manpowerId",
  async (req, res): Promise<void> => {
    const period = parsePeriod(req.params.year, req.params.month);
    const manpowerId = Number(req.params.manpowerId);
    if (!period || !Number.isInteger(manpowerId)) {
      res.status(400).json({ error: "Invalid period or worker" });
      return;
    }
    if (await ecsLocked(period.year, period.month, manpowerId)) {
      res.status(409).json({ error: ECS_LOCKED_ERROR });
      return;
    }
    await db
      .delete(hrPayrollSummaryLinesTable)
      .where(
        and(
          eq(hrPayrollSummaryLinesTable.periodYear, period.year),
          eq(hrPayrollSummaryLinesTable.periodMonth, period.month),
          eq(hrPayrollSummaryLinesTable.manpowerId, manpowerId),
        ),
      );
    res.json({ success: true });
  },
);

// ─── PDF import ─────────────────────────────────────────────────────────
//
// The PDF is rendered to page images in the browser (pdfjs-dist, the same way
// mcs-editor.tsx feeds the timesheet OCR) and posted here as images. Doing the
// rasterising client-side keeps the server bundle free of a PDF renderer —
// esbuild bundles this server into one file, so a dependency that loads its
// own worker or native binding is a problem here and not there.

function getOpenAI() {
  const apiKey = process.env["AI_INTEGRATIONS_OPENAI_API_KEY"];
  const baseURL = process.env["AI_INTEGRATIONS_OPENAI_BASE_URL"];
  if (!apiKey || !baseURL)
    throw new Error("Replit OpenAI integration is not configured");
  return new OpenAI({ apiKey, baseURL });
}

/** Workers read out of one page. A payroll report page rarely holds more. */
const MAX_ROWS_PER_PAGE = 40;

const OCR_PROMPT = `You are reading a Malaysian monthly payroll report or payslip summary from an image.

The page may be a printed payroll register with one row per employee, or a
single employee's payslip. Read both the same way.

Return ONLY valid JSON, no markdown, no explanation, no code fences:

{
  "month": number (1-12) or null,
  "year": number (e.g. 2026) or null,
  "rows": [
    {
      "name": "string — the employee's name exactly as printed",
      "empCode": "string or null — payroll/staff number if printed",
      "nric": "string or null — IC number if printed",
      "basicSalary": number,
      "otNormal": number,
      "otSunPh": number,
      "empEpf": number,
      "empSocso": number,
      "empEis": number,
      "pcb": number,
      "emplyrEpf": number,
      "emplyrSocso": number,
      "emplyrEis": number,
      "hrdf": number,
      "additions": [{ "label": "string", "amount": number }],
      "deductions": [{ "label": "string", "amount": number }],
      "confidence": "high" | "medium" | "low"
    }
  ]
}

WHICH NUMBER GOES WHERE:
- "basicSalary" is basic/monthly salary only — NOT gross, NOT nett, NOT total.
- "otNormal" is normal-rate overtime (often "OT 1.5"). "otSunPh" is Sunday,
  rest-day or public-holiday overtime (often "OT 2.0" or "OT 3.0").
- EPF/KWSP, SOCSO/PERKESO and EIS/SIP each appear TWICE — once deducted from
  the employee and once paid by the employer. Employee amounts go in
  "empEpf"/"empSocso"/"empEis"; employer amounts go in the "emplyr" fields.
  Employer EPF is the larger of the two EPF figures. If only one side is
  printed, fill that side and leave the other 0 — never copy one into both.
- "pcb" is monthly tax deduction (PCB/MTD). "hrdf" is the HRD levy, employer side.
- Any other earning (allowance, bonus, claim, arrears) goes in "additions"
  with its printed label. A figure you have already put in one of the fields
  above must NOT be repeated here — an OT column reported both as "otNormal"
  and as an addition labelled "OT 1.5" is the same money counted twice. Any other deduction (advance, loan, zakat, unpaid
  leave) goes in "deductions" with its printed label, as a POSITIVE amount.
- Do NOT report gross, nett, or total-cost columns at all. They are computed
  from the fields above and anything you put there would be double-counted.

NUMBER RULES:
- Return plain numbers: 1234.5, not "RM 1,234.50".
- A blank, a dash or "-" is 0.
- A figure in brackets is a deduction; report it as a positive amount in the
  right field, never as a negative.
- Never invent a figure you cannot see. 0 is the correct answer for absent.

ROW RULES:
- One object per DISTINCT person; never merge two people into one row.
- Skip subtotal, total, department-header and page-footer lines entirely.
- Never return more than ${MAX_ROWS_PER_PAGE} rows from one image.

CONFIDENCE — rate each row honestly. A human reviews every row before anything
is saved, and uses this to decide what to check first.
- "high": the whole row is clearly legible.
- "medium": mostly legible, a digit or a column heading was ambiguous.
- "low": faint, skewed, handwritten or you had to guess which column a figure
  belonged to.`;

type OcrRow = {
  name: string;
  empCode: string | null;
  nric: string | null;
  confidence: "high" | "medium" | "low";
  additions: HrPayrollAdjustment[];
  deductions: HrPayrollAdjustment[];
} & Record<MoneyField, number>;

/**
 * Labels that name a figure the row already has its own column for.
 *
 * A payroll register prints OT (and sometimes the statutory columns) as named
 * money columns, and the model reads them into the dedicated field *and*
 * repeats them as a labelled addition. Left alone that counts the same money
 * twice: gross, nett and total cost all come out high. Seen in the wild on 24
 * of the first 68 imported rows, always as "OT 1.5 AMOUNT" / "OT 2.0 AMOUNT".
 */
const FIELD_LABEL_PATTERNS: { re: RegExp; fields: MoneyField[] }[] = [
  { re: /\bo\.?\s?t\b|overtime|lebih\s*masa/i, fields: ["otNormal", "otSunPh"] },
  { re: /\bepf\b|kwsp/i, fields: ["empEpf", "emplyrEpf"] },
  { re: /socso|perkeso/i, fields: ["empSocso", "emplyrSocso"] },
  { re: /\beis\b|\bsip\b/i, fields: ["empEis", "emplyrEis"] },
  { re: /\bpcb\b|\bmtd\b/i, fields: ["pcb"] },
  { re: /\bhrdf\b|hrd\s*levy/i, fields: ["hrdf"] },
  { re: /basic\s*(salary|pay|wage)/i, fields: ["basicSalary"] },
];

/**
 * Drop an adjustment that is provably a second copy of a figure already in
 * its own field: the label names that field *and* the amount equals it.
 *
 * Deliberately narrow. A payroll can legitimately carry an "OT ARREARS" line
 * that is not the month's OT, so a label match alone is not enough to throw
 * anything away — only a label match with an identical amount is proof of a
 * duplicate rather than a guess.
 */
function withoutDuplicatedFields(
  list: HrPayrollAdjustment[],
  figures: Record<MoneyField, number>,
): HrPayrollAdjustment[] {
  return list.filter((a) => {
    const rule = FIELD_LABEL_PATTERNS.find((r) => r.re.test(a.label));
    if (!rule) return true;
    return !rule.fields.some(
      (f) => figures[f] > 0 && Math.abs(figures[f] - Math.abs(a.amount)) < 0.005,
    );
  });
}

function normalizeOcrRow(raw: unknown): OcrRow | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  const name = String(o["name"] ?? "").trim();
  if (!name) return null;

  const figures = {} as Record<MoneyField, number>;
  for (const f of MONEY_FIELDS) figures[f] = round2(Math.abs(num(o[f])));

  const conf = String(o["confidence"] ?? "").toLowerCase();
  const str = (v: unknown) => {
    const s = String(v ?? "").trim();
    return s && s !== "null" ? s : null;
  };

  return {
    name,
    empCode: str(o["empCode"]),
    nric: str(o["nric"]),
    confidence: conf === "high" || conf === "low" ? conf : "medium",
    additions: withoutDuplicatedFields(adjustments(o["additions"]), figures),
    deductions: withoutDuplicatedFields(adjustments(o["deductions"]), figures),
    ...figures,
  };
}

type RosterPerson = Awaited<ReturnType<typeof roster>>[number];

/** "lp 102", "LP102 " → "LP102". Null when there is no code to compare. */
function empCodeKey(v: unknown): string | null {
  const s = String(v ?? "").toUpperCase().replace(/\s+/g, "");
  return s ? s : null;
}

/**
 * Emp Code → the rostered workers it has been saved against, in any month.
 *
 * The roster itself knows nothing of payroll's codes, but every applied
 * import (and every hand-keyed row with a code) stores one on its line. So
 * the first import of a sheet matches on names, and from then on the same
 * code finds the same worker even when the payroll spells the name
 * differently from the roster.
 */
async function empCodeIndex(people: RosterPerson[]): Promise<Map<string, Set<number>>> {
  const index = new Map<string, Set<number>>();
  if (people.length === 0) return index;
  const lines = await db
    .select({
      manpowerId: hrPayrollSummaryLinesTable.manpowerId,
      empCode: hrPayrollSummaryLinesTable.empCode,
    })
    .from(hrPayrollSummaryLinesTable)
    .where(
      and(
        isNotNull(hrPayrollSummaryLinesTable.empCode),
        inArray(
          hrPayrollSummaryLinesTable.manpowerId,
          people.map((p) => p.manpowerId),
        ),
      ),
    );
  for (const l of lines) {
    const code = empCodeKey(l.empCode);
    if (!code) continue;
    const set = index.get(code) ?? new Set<number>();
    set.add(l.manpowerId);
    index.set(code, set);
  }
  return index;
}

/**
 * Which rostered worker an OCR'd row is about.
 *
 * IC is checked first and is decisive — it is the one identifier on a payslip
 * that cannot belong to two people. Failing that, the name is matched on its
 * tokens rather than as a string, because a payroll report prints "BIN"/"A/L"
 * and honorifics that the roster does not, and prints given and family names
 * in either order. A partial token match is reported as such rather than
 * applied quietly: `match` says how it was found, and the review screen is
 * where a human accepts it.
 */
function matchWorker(
  row: OcrRow,
  people: RosterPerson[],
  byEmpCode: Map<string, Set<number>> = new Map(),
): {
  person: RosterPerson | null;
  match: "nric" | "empCode" | "exact" | "partial" | "none";
  alternatives: number[];
} {
  const rowNric = digitsOnly(row.nric);
  if (rowNric.length >= 12) {
    const hit = people.filter((p) => digitsOnly(p.nric) === rowNric);
    if (hit.length === 1) return { person: hit[0]!, match: "nric", alternatives: [] };
  }
  // Payroll's own employee code, as remembered from an earlier month's row
  // for this worker. Trusted only when exactly one rostered worker has ever
  // carried it — a code that two people have been keyed under is a typo
  // somewhere, and falls through to the name.
  const code = empCodeKey(row.empCode);
  if (code) {
    const ids = byEmpCode.get(code);
    if (ids && ids.size === 1) {
      const [id] = [...ids];
      const person = people.find((p) => p.manpowerId === id);
      if (person) return { person, match: "empCode", alternatives: [] };
    }
  }

  const tokens = nameTokens(row.name);
  if (tokens.length === 0) return { person: null, match: "none", alternatives: [] };
  const key = nameKey(row.name);

  const exact = people.filter((p) => nameKey(p.name) === key);
  if (exact.length === 1) return { person: exact[0]!, match: "exact", alternatives: [] };
  if (exact.length > 1)
    return { person: null, match: "none", alternatives: exact.map((p) => p.manpowerId) };

  const partial = people.filter((p) => namesOverlap(row.name, p.name));
  if (partial.length === 1) return { person: partial[0]!, match: "partial", alternatives: [] };
  return { person: null, match: "none", alternatives: partial.map((p) => p.manpowerId) };
}

/**
 * `POST /api/hr/payroll-summary/:year/:month/import/page` — read ONE page.
 * **Writes nothing.** Returns the raw rows the model saw, unmatched.
 *
 * One page per request, deliberately. A vision read of a dense payroll
 * register takes the better part of a minute, so a twelve-page PDF batched
 * into a single call sits for ten minutes and is cut off by the proxy long
 * before it answers — which looks exactly like "it scanned and then nothing
 * happened". `/api/timesheets/ocr` has always worked this way; the client
 * loops the pages and shows progress as each one lands.
 */
router.post(
  "/hr/payroll-summary/:year/:month/import/page",
  upload.single("page"),
  async (req, res): Promise<void> => {
    const period = parsePeriod(req.params.year, req.params.month);
    if (!period) {
      res.status(400).json({ error: "Invalid period" });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "No page provided" });
      return;
    }

    let openai: OpenAI;
    try {
      openai = getOpenAI();
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : "OCR is not available",
      });
      return;
    }

    try {
      const response = await openai.chat.completions.create({
        model: "gpt-4o",
        max_tokens: 16000,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: OCR_PROMPT },
              {
                type: "image_url",
                image_url: {
                  url: `data:${file.mimetype || "image/jpeg"};base64,${file.buffer.toString("base64")}`,
                  detail: "high",
                },
              },
            ],
          },
        ],
      });

      const choice = response.choices[0];
      const raw = choice?.message?.content ?? "";
      // A page whose JSON ran past the token cap comes back truncated and
      // unparseable. Saying so beats "could not parse", which sends whoever
      // reads it looking at the scan quality instead of the row count.
      if (choice?.finish_reason === "length")
        throw new Error(
          "The page holds more rows than one read can return — split it and upload the halves separately",
        );
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch)
        throw new Error(
          raw.trim()
            ? "The OCR reply was not JSON"
            : "The OCR returned nothing for this page",
        );
      const obj = JSON.parse(jsonMatch[0]) as Record<string, unknown>;

      const m = Number(obj["month"]);
      const y = Number(obj["year"]);
      const rawRows = Array.isArray(obj["rows"]) ? obj["rows"] : [];
      const rows: OcrRow[] = [];
      for (const r of rawRows.slice(0, MAX_ROWS_PER_PAGE)) {
        const row = normalizeOcrRow(r);
        if (row) rows.push(row);
      }

      res.json({
        documentMonth: m >= 1 && m <= 12 ? m : null,
        documentYear: y >= 2000 && y <= 2100 ? y : null,
        rows,
      });
    } catch (err) {
      // 422, not 500: the request was fine, the page was not readable. The
      // reason is passed through so the review screen can print it — a page
      // that failed silently is what made this hard to diagnose the first time.
      res.status(422).json({
        error: err instanceof Error ? err.message : "Could not read this page",
      });
    }
  },
);

/**
 * `POST /api/hr/payroll-summary/:year/:month/import/match` — match the rows
 * read from every page against the roster. **Writes nothing.**
 *
 * Separate from the page read because matching needs all the pages at once:
 * two rows claiming the same worker can sit on different pages, and only a
 * whole-document view can spot that.
 */
router.post(
  "/hr/payroll-summary/:year/:month/import/match",
  async (req, res): Promise<void> => {
    const period = parsePeriod(req.params.year, req.params.month);
    if (!period) {
      res.status(400).json({ error: "Invalid period" });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawRows = Array.isArray(body["rows"]) ? body["rows"] : [];
    const parsed: OcrRow[] = [];
    for (const r of rawRows) {
      const row = normalizeOcrRow(r);
      if (row) parsed.push(row);
    }

    // Scoping the match to one contract is the point of choosing one: twenty
    // OCR'd names weighed against that contract's dozen workers rather than
    // the whole company's roster is both far more likely to be right and far
    // less able to attach a figure to a stranger who happens to share a name.
    const contractId = parseContractId(body["contractId"]);
    const people = await roster(contractId, periodKey(period));
    const byEmpCode = await empCodeIndex(people);
    const claimed = new Set<number>();
    const proposals = parsed.map((row, index) => {
      const { person, match, alternatives } = matchWorker(row, people, byEmpCode);
      // Two OCR rows must never propose to overwrite the same worker — the
      // second is left unmatched for a human to place rather than silently
      // winning.
      const duplicate = person !== null && claimed.has(person.manpowerId);
      if (person && !duplicate) claimed.add(person.manpowerId);
      const resolved = duplicate ? null : person;
      const totals = totalsFor({
        ...row,
        additions: row.additions,
        deductions: row.deductions,
      });
      return {
        index,
        ...row,
        ...totals,
        manpowerId: resolved?.manpowerId ?? null,
        matchedName: resolved?.name ?? null,
        matchedCtrNumber: resolved?.ctrNumber ?? null,
        match: duplicate ? ("duplicate" as const) : match,
        alternatives,
      };
    });

    res.json({
      year: period.year,
      month: period.month,
      contractId,
      proposals,
      candidates: people.map((p) => ({
        manpowerId: p.manpowerId,
        name: p.name,
        position: p.position,
        ctrNumber: p.ctrNumber,
      })),
    });
  },
);

/**
 * `POST /api/hr/payroll-summary/:year/:month/import/apply` — write the rows a
 * human confirmed on the review screen.
 *
 * Takes the figures back from the client rather than caching the OCR result
 * server-side, because the reviewer may have corrected them, and a corrected
 * figure is the one that should be saved.
 */
router.post(
  "/hr/payroll-summary/:year/:month/import/apply",
  async (req, res): Promise<void> => {
    const period = parsePeriod(req.params.year, req.params.month);
    if (!period) {
      res.status(400).json({ error: "Invalid period" });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rows = Array.isArray(body["rows"]) ? body["rows"] : [];
    if (rows.length === 0) {
      res.status(400).json({ error: "No rows to apply" });
      return;
    }
    const sourceName =
      typeof body["sourceName"] === "string" && body["sourceName"].trim()
        ? body["sourceName"].trim().slice(0, 200)
        : "Uploaded PDF";

    const valid = new Set(
      (await db.select({ id: manpowerTable.id }).from(manpowerTable)).map((r) => r.id),
    );

    const importedAt = new Date();
    let applied = 0;
    const skipped: { manpowerId: unknown; reason: string }[] = [];
    const seen = new Set<number>();

    for (const raw of rows) {
      const r = (raw ?? {}) as Record<string, unknown>;
      const manpowerId = Number(r["manpowerId"]);
      if (!Number.isInteger(manpowerId) || !valid.has(manpowerId)) {
        skipped.push({ manpowerId: r["manpowerId"], reason: "Unknown manpower record" });
        continue;
      }
      if (seen.has(manpowerId)) {
        skipped.push({ manpowerId, reason: "Assigned to the same worker twice" });
        continue;
      }
      seen.add(manpowerId);
      if (await ecsLocked(period.year, period.month, manpowerId)) {
        skipped.push({ manpowerId, reason: "From HRMS ECS payroll (locked)" });
        continue;
      }

      const values = normalizeBody(r);
      await db
        .insert(hrPayrollSummaryLinesTable)
        .values({
          periodYear: period.year,
          periodMonth: period.month,
          manpowerId,
          ...values,
          importedAt,
          importedFrom: sourceName,
        })
        .onConflictDoUpdate({
          target: [
            hrPayrollSummaryLinesTable.periodYear,
            hrPayrollSummaryLinesTable.periodMonth,
            hrPayrollSummaryLinesTable.manpowerId,
          ],
          set: { ...values, importedAt, importedFrom: sourceName },
        });
      applied++;
    }

    res.json({ success: true, applied, skipped });
  },
);

export default router;
