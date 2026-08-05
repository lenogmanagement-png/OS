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

    // Group proposals by contract, then by worker within that contract —
    // OT rate depends on that specific SRF's Basic Salary line for that
    // specific worker, so it has to be resolved per (contract, worker),
    // not globally.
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
        const basicSalaryRow = workerRows.find(
          (r) => r.rateType === "Basic Salary",
        );
        const salary = basicSalaryRow
          ? Number(basicSalaryRow.duration) || 0
          : 0;
        const hourlyRate = salary / 26 / 8;
        const normalOtRate = hourlyRate * 1.5;
        const sunPhOtRate = hourlyRate * 2.0;

        const normalOtAmount = workerRows
          .filter((r) => r.rateType === "Normal OT Hours")
          .reduce((sum, r) => sum + lineTotal(r), 0);
        const sunPhOtAmount = workerRows
          .filter((r) => r.rateType === "Sun/PH OT Hours")
          .reduce((sum, r) => sum + lineTotal(r), 0);

        const normalOtHours =
          normalOtRate > 0 ? normalOtAmount / normalOtRate : 0;
        const sunPhOtHours = sunPhOtRate > 0 ? sunPhOtAmount / sunPhOtRate : 0;

        const totalCost = workerRows.reduce((sum, r) => sum + lineTotal(r), 0);

        if (!matrix.has(worker)) matrix.set(worker, new Map());
        const workerMonths = matrix.get(worker)!;
        const existing = workerMonths.get(month) ?? {
          otHours: 0,
          otCost: 0,
          totalCost: 0,
        };
        workerMonths.set(month, {
          otHours: existing.otHours + normalOtHours + sunPhOtHours,
          otCost: existing.otCost + normalOtAmount + sunPhOtAmount,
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
