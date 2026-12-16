import { withMcsInvoicePeriods } from "../lib/mcsInvoicePeriods";
import { sorTypeOf } from "../lib/mcsStage";
import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import { assertProposalUnlocked, handleLocked } from "../lib/documentRevisions";
import { samurHours, samurDaysFromEntry } from "@workspace/db/samur-claims";
import {
  db,
  manpowerProposalsTable,
  contractsTable,
  mcsSheets,
  timesheetEntries,
} from "@workspace/db";

const router: IRouter = Router();

function getRawId(req: { params: { id: string | string[] } }): string {
  return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
}

// Once a quotation/invoice is Approved, its line items are locked along
// with the summary value — editing a line item would otherwise silently
// bypass the lock via recomputeQuotationTotal below. A super admin can
// still make direct changes if genuinely needed.
/**
 * The approval lock for a quotation or invoice line.
 *
 * Was a local check against `contract.quotationStatus`, a column the schema
 * itself marks "legacy, unused by the new flow" — it never leaves "Draft", so
 * the quotation lock had never once fired. It now goes through
 * `lib/documentRevisions.ts`, the single place that decides whether any of
 * the three documents is approved.
 */

function computeProposal(row: Record<string, any>): Record<string, any> {
  const salary = Number(row.proposedSalary ?? 0);
  const rate = Number(row.contractItemRate ?? 0);

  const epfRate = Number(row.epfRate ?? 12.0);
  const socsoRate = Number(row.socsoRate ?? 1.75);
  const eisRate = Number(row.eisRate ?? 0.2);
  const mgmtRate = Number(row.managementFeeRate ?? 10.0);
  const adminRate = Number(row.adminFeeRate ?? 5.0);
  const ohRate = Number(row.overheadRate ?? 1.0);

  const epfAmount = salary * (epfRate / 100);
  const socsoAmount = salary * (socsoRate / 100);
  const eisAmount = salary * (eisRate / 100);
  const statutory = epfAmount + socsoAmount + eisAmount;

  const baseCost = salary + statutory;
  const mgmtFee = baseCost * (mgmtRate / 100);
  const adminFee = baseCost * (adminRate / 100);
  const overhead = baseCost * (ohRate / 100);

  const totalCost = baseCost + mgmtFee + adminFee + overhead;
  const margin = rate - totalCost;
  const marginPercent = rate > 0 ? (margin / rate) * 100 : 0;
  const isViable = margin > 0;

  // ── QT line-item total ──
  const qty = Number(row.qty ?? 1);
  const duration = Number(row.duration ?? 1);
  const unitPrice = Number(row.unitPrice ?? 0);
  const totalAmount = qty * duration * unitPrice;

  // Normalize Drizzle numeric strings to numbers for the API response
  const toNum = (v: any) => (v == null ? null : parseFloat(String(v)));

  return {
    ...row,
    proposedSalary: toNum(row.proposedSalary),
    contractItemRate: toNum(row.contractItemRate),
    qty: toNum(row.qty),
    duration: toNum(row.duration),
    unitPrice: toNum(row.unitPrice),
    otHours: toNum(row.otHours),
    totalAmount: row.category === "invoice" && row.totalAmount != null
      ? Number(row.totalAmount)
      : parseFloat(totalAmount.toFixed(2)),
    epfRate: toNum(row.epfRate) ?? epfRate,
    epfAmount: parseFloat(epfAmount.toFixed(2)),
    socsoRate: toNum(row.socsoRate) ?? socsoRate,
    socsoAmount: parseFloat(socsoAmount.toFixed(2)),
    eisRate: toNum(row.eisRate) ?? eisRate,
    eisAmount: parseFloat(eisAmount.toFixed(2)),
    managementFeeRate: toNum(row.managementFeeRate) ?? mgmtRate,
    managementFeeAmount: parseFloat(mgmtFee.toFixed(2)),
    adminFeeRate: toNum(row.adminFeeRate) ?? adminRate,
    adminFeeAmount: parseFloat(adminFee.toFixed(2)),
    overheadRate: toNum(row.overheadRate) ?? ohRate,
    overheadAmount: parseFloat(overhead.toFixed(2)),
    totalCost: parseFloat(totalCost.toFixed(2)),
    margin: parseFloat(margin.toFixed(2)),
    marginPercent: parseFloat(marginPercent.toFixed(4)),
    isViable,
  };
}

/**
 * Manhours per child SRF, derived from that SRF's INVOICE line items.
 *
 * The invoice is the source rather than the quotation because it is what was
 * actually worked and billed; a quotation is only ever an estimate. Direct
 * SoR is the exception — see MCS_DAY_COLUMN, where the timesheet is a truer
 * record than the invoice line is.
 *
 * Which of the three calculations applies is decided by the master
 * contract's SoR type, since that is where it is set.
 *
 * Conversion, per the rule the business gave:
 *   Day   → 8 hours          (one working day)
 *   Month → 26 × 8 = 208     (a working month, not a calendar one)
 *   Hours → as stated        (hourly and both OT rate types already ARE hours,
 *                             so OT lands on top of the normal hours rather
 *                             than replacing them)
 * Each line is then multiplied by `qty`, which is the pax count on that line.
 *
 * A line with an unrecognised `durationUnit` contributes nothing rather than
 * being guessed at — a wrong manhour figure is worse than a visibly low one.
 *
 * Returned per SRF, not per month: the caller already knows each SRF's dates
 * and section and buckets them itself, so the same numbers stay consistent
 * with every other chart on the analysis page.
 */
const HOURS_PER_DAY = 8;
const DAYS_PER_MONTH = 26;
/** Hours one person is assumed to work in a full month. */
const HOURS_PER_MONTH = DAYS_PER_MONTH * HOURS_PER_DAY;

/**
 * Support Services SoR bills labour as money, not as time, so its manhours
 * have to be worked backwards out of the amounts.
 *
 * Per worker, per SRF:
 *   Basic Salary  — a monthly wage. The worker is assumed to have worked the
 *                   full month, so it contributes HOURS_PER_MONTH per pax per
 *                   month regardless of the amount.
 *   OT lines      — an amount in RM. Hours = amount ÷ (hourly rate ×
 *                   multiplier), where the hourly rate is the ordinary rate
 *                   of pay: monthly salary ÷ 26 ÷ 8.
 *   Everything else (management fee, statutory contribution, training
 *                   allocation) is cost, not labour time, and contributes
 *                   nothing.
 *
 * With no Basic Salary line there is no rate to divide by, so that worker's
 * OT contributes nothing rather than a division by zero.
 */
/**
 * Direct SoR manhours come from the Manpower Control Sheet, not the invoice
 * lines — the MCS is the day-by-day record of who actually turned up.
 *
 * Every entry carries three columns per day of the period:
 *   dayNNormal — normal hours, where a full working day is stored as 8
 *   dayNOt     — weekday overtime hours
 *   dayNSunPh  — Sunday / public-holiday overtime hours
 *
 * Manhours are the sum of all three. Normal hours are used directly rather
 * than counting whole working days and multiplying by 8: they are already
 * hours, and a half day worked would otherwise round away to nothing.
 */
const MCS_DAY_COLUMN = /^day\d{1,2}(Normal|Ot|SunPh)$/;

const SS_BASIC_SALARY = "Basic Salary";
const SS_OT_MULTIPLIERS: Record<string, number> = {
  "Normal OT Hours": 1.5,
  "Sun/PH OT Hours": 2.0,
};

router.get("/contracts/:id/manhours", async (req, res): Promise<void> => {
  const parentId = parseInt(getRawId(req));
  if (isNaN(parentId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }

  // The SoR type lives on the master contract and decides which of the two
  // calculations applies to every SRF beneath it.
  const [parent] = await db
    .select({ sorType: contractsTable.sorType })
    .from(contractsTable)
    .where(eq(contractsTable.id, parentId));
  const isSupportServices = parent?.sorType === "Support Services SoR";

  const rows = await db
    .select({
      srfId: contractsTable.id,
      workerName: manpowerProposalsTable.workerName,
      rateType: manpowerProposalsTable.rateType,
      qty: manpowerProposalsTable.qty,
      duration: manpowerProposalsTable.duration,
      durationUnit: manpowerProposalsTable.durationUnit,
      unitPrice: manpowerProposalsTable.unitPrice,
    })
    .from(contractsTable)
    .innerJoin(
      manpowerProposalsTable,
      eq(manpowerProposalsTable.contractId, contractsTable.id),
    )
    .where(
      and(
        eq(contractsTable.parentContractId, parentId),
        eq(manpowerProposalsTable.category, "invoice"),
      ),
    );

  const bySrf = new Map<number, number>();
  const add = (srfId: number, hours: number) => {
    if (hours > 0) bySrf.set(srfId, (bySrf.get(srfId) ?? 0) + hours);
  };

  if (parent?.sorType === "Direct SoR" || parent?.sorType === "Samur SOR") {
    const entries = await db
      .select({ srfId: contractsTable.id, entry: timesheetEntries, sheet: { month: mcsSheets.month, year: mcsSheets.year, dateFrom: mcsSheets.dateFrom, dateTo: mcsSheets.dateTo } })
      .from(contractsTable)
      .innerJoin(mcsSheets, eq(mcsSheets.contractId, contractsTable.id))
      .innerJoin(timesheetEntries, eq(timesheetEntries.mcsSheetId, mcsSheets.id))
      .where(eq(contractsTable.parentContractId, parentId));

    for (const { srfId, entry, sheet } of entries) {
      if (parent.sorType === "Samur SOR") {
        add(srfId, samurHours(samurDaysFromEntry(entry), sheet).total);
        continue;
      }
      let hours = 0;
      for (const [col, value] of Object.entries(entry)) {
        if (!MCS_DAY_COLUMN.test(col)) continue;
        hours += Number(value) || 0;
      }
      add(srfId, hours);
    }
  } else if (isSupportServices) {
    // Grouped per SRF per worker, because the OT lines can only be converted
    // using the rate implied by that same worker's Basic Salary line.
    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      const key = `${r.srfId}::${(r.workerName ?? "").trim().toLowerCase()}`;
      const g = groups.get(key) ?? [];
      g.push(r);
      groups.set(key, g);
    }

    for (const group of groups.values()) {
      const srfId = group[0].srfId;
      const amountOf = (r: (typeof rows)[number]) =>
        (Number(r.qty) || 0) * (Number(r.duration) || 0) * (Number(r.unitPrice) || 0);

      let salaryRateSum = 0;
      let salaryLines = 0;
      for (const r of group) {
        if (r.rateType !== SS_BASIC_SALARY) continue;
        const pax = Number(r.qty) || 1;
        const months = Number(r.duration) || 0;
        if (months <= 0) continue;
        // Full month assumed, however much or little was actually billed.
        add(srfId, pax * months * HOURS_PER_MONTH);
        // Reduced to one person for one month, which is what the wage rate
        // is. Averaged, not summed: a worker with two Basic Salary lines on
        // one SRF has the same wage rate, not twice the wage rate, and
        // summing would have halved every OT figure derived from it.
        salaryRateSum += amountOf(r) / pax / months;
        salaryLines++;
      }

      const hourlyRate =
        salaryLines > 0 ? salaryRateSum / salaryLines / HOURS_PER_MONTH : 0;
      if (hourlyRate <= 0) continue;
      for (const r of group) {
        const multiplier = SS_OT_MULTIPLIERS[r.rateType ?? ""];
        if (!multiplier) continue;
        add(srfId, amountOf(r) / (hourlyRate * multiplier));
      }
    }
  } else {
    for (const r of rows) {
      const qty = Number(r.qty) || 0;
      const duration = Number(r.duration) || 0;
      if (!qty || !duration) continue;
      const perUnit =
        r.durationUnit === "Day"
          ? HOURS_PER_DAY
          : r.durationUnit === "Month"
            ? HOURS_PER_MONTH
            : r.durationUnit === "Hours"
              ? 1
              : 0;
      if (!perUnit) continue;
      add(r.srfId, qty * duration * perUnit);
    }
  }

  res.json(
    [...bySrf].map(([srfId, hours]) => ({
      srfId,
      hours: Math.round(hours * 100) / 100,
    })),
  );
});

// List proposals for a contract
router.get("/contracts/:id/proposals", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const category = req.query.category as string | undefined;
  const filter = category
    ? and(
        eq(manpowerProposalsTable.contractId, contractId),
        eq(manpowerProposalsTable.category, category),
      )
    : eq(manpowerProposalsTable.contractId, contractId);
  const rows = await db
    .select()
    .from(manpowerProposalsTable)
    .where(filter)
    .orderBy(manpowerProposalsTable.createdAt);
  // Older imports have no captured dates. Recover them only from unchanged
  // snapshots accepted before that import, with an exact line match.
  if (category === "invoice" && rows.some((line) => !line.serviceDateFrom && !line.isManuallyEdited)) {
    const [srf] = await db.select().from(contractsTable).where(eq(contractsTable.id, contractId));
    if (srf?.invoiceImportedAt && (srf.type ?? "").toLowerCase().includes("daily") && await sorTypeOf(srf) === "Fixed SoR") {
      const periods = await db.select().from(mcsSheets).where(eq(mcsSheets.contractId, contractId))
        .orderBy(mcsSheets.year, mcsSheets.month, mcsSheets.id);
      const recovered = withMcsInvoicePeriods(rows, periods.filter((period) =>
        period.claimSnapshot && new Date(period.claimSnapshot.acceptedAt) <= srf.invoiceImportedAt!));
      res.json(rows.map((line, index) => computeProposal(line.serviceDateFrom || line.isManuallyEdited ? line : recovered[index])));
      return;
    }
  }
  res.json(rows.map(computeProposal));
});

// Create proposal
router.post("/contracts/:id/proposals", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const category = (body.category as string) || "quotation";
  try {
    await assertProposalUnlocked(contractId, category);
  } catch (err) {
    if (handleLocked(err, res)) return;
    throw err;
  }
  // Anything created directly through this endpoint (as opposed to the MCS
  // accept-claim sync) is a manual entry — protects it from being silently
  // overwritten the next time Final Claim is accepted.
  const enriched = computeProposal({
    ...body,
    contractId,
    category,
    isManuallyEdited: true,
  });
  const [row] = await db
    .insert(manpowerProposalsTable)
    .values(enriched as any)
    .returning();
  await recomputeQuotationTotal(contractId);
  res.status(201).json(computeProposal(row as any));
});

// Update proposal
router.patch("/proposals/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const [existing] = await db
    .select()
    .from(manpowerProposalsTable)
    .where(eq(manpowerProposalsTable.id, id))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  try {
    await assertProposalUnlocked(existing.contractId, existing.category);
  } catch (err) {
    if (handleLocked(err, res)) return;
    throw err;
  }
  const oldContractId = existing.contractId;
  // Same reasoning as create: a direct edit through this endpoint means the
  // user touched it, so protect it from the next MCS sync from now on.
  const merged = computeProposal({
    ...existing,
    ...body,
    isManuallyEdited: true,
  });
  const [row] = await db
    .update(manpowerProposalsTable)
    .set(merged as any)
    .where(eq(manpowerProposalsTable.id, id))
    .returning();
  await recomputeQuotationTotal(row.contractId);
  if (oldContractId !== row.contractId) {
    await recomputeQuotationTotal(oldContractId);
  }
  res.json(computeProposal(row as any));
});

async function recomputeQuotationTotal(contractId: number): Promise<void> {
  const rows = await db
    .select()
    .from(manpowerProposalsTable)
    .where(
      and(
        eq(manpowerProposalsTable.contractId, contractId),
        eq(manpowerProposalsTable.category, "quotation"),
      ),
    );
  const total = rows.reduce((sum, r) => sum + Number(r.totalAmount || 0), 0);
  await db
    .update(contractsTable)
    .set({ quotationValue: total.toFixed(2), updatedAt: new Date() })
    .where(eq(contractsTable.id, contractId));
}

// Delete proposal
router.delete("/proposals/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(manpowerProposalsTable)
    .where(eq(manpowerProposalsTable.id, id))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  try {
    await assertProposalUnlocked(existing.contractId, existing.category);
  } catch (err) {
    if (handleLocked(err, res)) return;
    throw err;
  }
  const [row] = await db
    .delete(manpowerProposalsTable)
    .where(eq(manpowerProposalsTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  await recomputeQuotationTotal(row.contractId);
  res.sendStatus(204);
});

export default router;
