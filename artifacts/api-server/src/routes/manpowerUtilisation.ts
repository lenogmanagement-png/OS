import { Router, type IRouter } from "express";
import { eq, and, inArray } from "drizzle-orm";
import { db, contractsTable, manpowerProposalsTable } from "@workspace/db";
import { requireOperationOrSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/contracts/:id/manpower-utilisation", requireOperationOrSuperAdmin);

// Same total-line-item formula used everywhere else this table is read
// (see manpowerProposals.ts's computeProposal) — never trust the stored
// total_amount column directly, always recompute from qty × duration ×
// unitPrice, since that's the one formula every write path agrees on
// regardless of which convention (hours+rate vs total+1) a given row
// used when it was created.
function lineTotal(row: {
  qty: unknown;
  duration: unknown;
  unitPrice: unknown;
}): number {
  const qty = Number(row.qty ?? 1);
  const duration = Number(row.duration ?? 1);
  const unitPrice = Number(row.unitPrice ?? 0);
  return qty * duration * unitPrice;
}

/**
 * The two spellings of each OT line, because the table holds both.
 *
 * SoR-driven invoice lines are written "OT Normal" / "OT Sun/PH"; the older
 * proposal builder wrote "Normal OT Hours" / "Sun/PH OT Hours". Matching only
 * the second set — which is what this route used to do — silently skipped
 * every SoR invoice, and those are the ones carrying real hours, so both OT
 * columns read zero for them.
 */
const OT_NORMAL_TYPES = new Set(["OT Normal", "Normal OT Hours"]);
const OT_SUN_PH_TYPES = new Set(["OT Sun/PH", "Sun/PH OT Hours"]);

/**
 * Hours actually claimed on one OT line, read straight off the invoice.
 *
 * An OT line billed in Hours carries them: `duration` is the hours and
 * `unit_price` the rate, so `qty × duration` is the manhour figure and
 * `lineTotal` is the money — the two agree by construction.
 *
 * A line billed in anything else (the rate-card rows written "RM/Month")
 * states no hours, so there are none to report. This used to back-calculate
 * them from the worker's Basic Salary, which made the figure depend on a
 * number the invoice never claimed; utilisation is read entirely off the
 * invoice, so such a line contributes its amount and zero hours.
 */
function otHoursOf(row: {
  qty: unknown;
  duration: unknown;
  durationUnit: unknown;
}): number {
  const unit = String(row.durationUnit ?? "").trim().toLowerCase();
  if (unit !== "hours" && unit !== "hour" && unit !== "hrs") return 0;
  return Number(row.qty ?? 1) * Number(row.duration ?? 0);
}

router.get(
  "/contracts/:id/manpower-utilisation",
  async (req, res): Promise<void> => {
    const parentId = Number(req.params.id);
    if (!Number.isInteger(parentId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }

    // Only Monthly Manpower SRFs, and only once the invoice is past Draft
    // — "calculated after the invoice is finalised" per spec. Both
    // "Finalised" and "Approved" count; only "Draft" is excluded.
    //
    // Additional SRFs are deliberately NOT excluded here, unlike in the
    // planner and the PO/SRF Tracker. Those two ask "who is on this month",
    // where a second SRF naming the same people double-counts them. This one
    // asks what was claimed, and an OT-only SRF's claim is real money that
    // belongs to the worker's month — it is folded into the same cell as the
    // main SRF's below, because the matrix is keyed by worker and month and
    // adds into whatever is already there.
    const children = await db
      .select()
      .from(contractsTable)
      .where(
        and(
          eq(contractsTable.parentContractId, parentId),
          eq(contractsTable.type, "Monthly Manpower"),
        ),
      );
    const qualifying = children.filter(
      (c) => c.invoiceStatus && c.invoiceStatus !== "Draft" && c.invoiceDate,
    );

    if (qualifying.length === 0) {
      res.json({ months: [], workers: [] });
      return;
    }

    const childIds = qualifying.map((c) => c.id);
    const proposals = await db
      .select()
      .from(manpowerProposalsTable)
      .where(
        and(
          inArray(manpowerProposalsTable.contractId, childIds),
          eq(manpowerProposalsTable.category, "invoice"),
        ),
      );

    // month (YYYY-MM) comes from the SRF's own invoiceDate, not per-line —
    // "based on claim per month" means the whole claim lands in one month.
    const monthByContract = new Map<number, string>();
    for (const c of qualifying) {
      monthByContract.set(c.id, (c.invoiceDate as string).slice(0, 7));
    }

    // worker -> month -> { otHours, otCost, totalCost }
    const matrix = new Map<
      string,
      Map<string, { otHours: number; otCost: number; totalCost: number }>
    >();
    const monthSet = new Set<string>();

    // Group proposals by contract, then by worker within that contract.
    // The month a claim lands in is a property of its SRF, so the contract
    // has to stay in the picture even though every figure below is now read
    // straight off the line items.
    const byContract = new Map<number, typeof proposals>();
    for (const p of proposals) {
      if (!byContract.has(p.contractId)) byContract.set(p.contractId, []);
      byContract.get(p.contractId)!.push(p);
    }

    for (const [contractId, rows] of byContract) {
      const month = monthByContract.get(contractId);
      if (!month) continue;
      monthSet.add(month);

      const byWorker = new Map<string, typeof rows>();
      for (const r of rows) {
        const worker = r.workerName?.trim();
        if (!worker) continue;
        if (!byWorker.has(worker)) byWorker.set(worker, []);
        byWorker.get(worker)!.push(r);
      }

      for (const [worker, workerRows] of byWorker) {
        const sumOt = (types: Set<string>) => {
          let amount = 0;
          let hours = 0;
          for (const r of workerRows) {
            if (!types.has(r.rateType ?? "")) continue;
            amount += lineTotal(r);
            hours += otHoursOf(r);
          }
          return { amount, hours };
        };

        const normalOt = sumOt(OT_NORMAL_TYPES);
        const sunPhOt = sumOt(OT_SUN_PH_TYPES);

        const totalCost = workerRows.reduce((sum, r) => sum + lineTotal(r), 0);

        // Accumulated, never overwritten: a worker with more than one SRF in
        // a month — the usual case being an OT-only additional SRF alongside
        // the main one — has one row here, and it is the sum of both claims.
        if (!matrix.has(worker)) matrix.set(worker, new Map());
        const workerMonths = matrix.get(worker)!;
        const existing = workerMonths.get(month) ?? {
          otHours: 0,
          otCost: 0,
          totalCost: 0,
        };
        workerMonths.set(month, {
          otHours: existing.otHours + normalOt.hours + sunPhOt.hours,
          otCost: existing.otCost + normalOt.amount + sunPhOt.amount,
          totalCost: existing.totalCost + totalCost,
        });
      }
    }

    const months = Array.from(monthSet).sort();
    const workers = Array.from(matrix.entries())
      .map(([name, byMonth]) => ({
        name,
        byMonth: Object.fromEntries(
          Array.from(byMonth.entries()).map(([m, v]) => [
            m,
            {
              otHours: Math.round(v.otHours * 100) / 100,
              otCost: Math.round(v.otCost * 100) / 100,
              totalCost: Math.round(v.totalCost * 100) / 100,
            },
          ]),
        ),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    res.json({ months, workers });
  },
);

export default router;
