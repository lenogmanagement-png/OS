import { Router, type IRouter } from "express";
import { eq, sql } from "drizzle-orm";
import { db, contractsTable } from "@workspace/db";

const router: IRouter = Router();

function toNum(v: unknown): number {
  if (v === null || v === undefined || v === "") return 0;
  return Number(v) || 0;
}

function str(v: unknown): boolean {
  return v !== null && v !== undefined && String(v).trim() !== "";
}
function truthyNum(v: unknown): boolean {
  return !!v && Number(v) !== 0;
}
function bool(v: unknown): boolean {
  return v === true;
}

function completedRequiredStages(row: typeof contractsTable.$inferSelect): number {
  let done = 0;
  if (str(row.ctrNumber) && str(row.type) && str(row.srfReference)) done++;
  if (str(row.quotationNo) && truthyNum(row.quotationValue)) done++;
  if (str(row.poNo) && truthyNum(row.poValue)) done++;
  if (row.jobCompleted === "Yes") done++;
  if (bool(row.mcsApproved)) done++;
  if (bool(row.invoiceApproved)) done++;
  if (
    bool(row.docTimesheet) &&
    (row.type !== "Monthly Manpower" || bool(row.docAttendance)) &&
    (!bool(row.mcsHasOt) || bool(row.docOtForm))
  ) done++;
  if (
    bool(row.subSrfForm) && bool(row.subCwc) && bool(row.subMcs) &&
    bool(row.subInvoice) && bool(row.subSupportingDocs) && bool(row.subTransmittal)
  ) done++;
  if (row.scStatus === "Submitted" && row.paymentStatus === "Paid") done++;
  return done; // 0..9
}

function currentStageName(row: typeof contractsTable.$inferSelect): string {
  const stages = [
    { name: "New Request", short: "Request", check: () => str(row.ctrNumber) && str(row.type) && str(row.srfReference) },
    { name: "Quotation", short: "Quotation", check: () => str(row.quotationNo) && truthyNum(row.quotationValue) },
    { name: "Purchase Order", short: "PO", check: () => str(row.poNo) && truthyNum(row.poValue) },
    { name: "Job Progress", short: "Job", check: () => row.jobCompleted === "Yes" },
    { name: "Manpower Control Sheet Approval", short: "MCS", check: () => bool(row.mcsApproved) },
    { name: "Invoice Approval", short: "Invoice", check: () => bool(row.invoiceApproved) },
    { name: "Supporting Documents", short: "Docs", check: () => bool(row.docTimesheet) && (row.type !== "Monthly Manpower" || bool(row.docAttendance)) && (!bool(row.mcsHasOt) || bool(row.docOtForm)) },
    { name: "Submission", short: "Submission", check: () => bool(row.subSrfForm) && bool(row.subCwc) && bool(row.subMcs) && bool(row.subInvoice) && bool(row.subSupportingDocs) && bool(row.subTransmittal) },
    { name: "Payment", short: "Payment", check: () => row.scStatus === "Submitted" && row.paymentStatus === "Paid" },
  ];
  for (const s of stages) {
    if (!s.check()) return s.short;
  }
  // All 9 required stages done. Stage 10 (Remark & Priority) is optional but
  // should appear as the "current" stage when not yet filled, so "Completed"
  // is only returned when Stage 10 is also done.
  if (str(row.remark) || (str(row.remarkPriority) && row.remarkPriority !== "None")) {
    return "Completed";
  }
  return "Remark";
}

function computeProfit(row: typeof contractsTable.$inferSelect) {
  const cost = toNum(row.cost);
  const miscCost = toNum(row.miscCost);
  const totalCost = cost > 0 ? cost * (1 + miscCost) : 0;
  const invoiceAmount = toNum(row.invoiceAmount);
  const profit = invoiceAmount > 0 && totalCost > 0 ? invoiceAmount - totalCost : 0;
  const margin = invoiceAmount > 0 && profit !== 0 ? profit / invoiceAmount : 0;
  return { totalCost, invoiceAmount, profit, margin };
}

function filterRows(rows: typeof contractsTable.$inferSelect[], ctrNumber?: string, year?: string) {
  return rows.filter(r => {
    if (ctrNumber && (r.ctrNumber ?? "").trim().toLowerCase() !== ctrNumber.trim().toLowerCase()) return false;
    if (year) {
      const y = year;
      const inYear = (r.quotationDate ?? "").startsWith(y) ||
        (r.poDate ?? "").startsWith(y) ||
        (r.dateStart ?? "").startsWith(y) ||
        (r.dateEnd ?? "").startsWith(y) ||
        r.createdAt.toISOString().startsWith(y);
      if (!inYear) return false;
    }
    return true;
  });
}

router.get("/dashboard/summary", async (req, res): Promise<void> => {
  const allRows = await db.select().from(contractsTable);
  const { ctrNumber, year } = req.query as Record<string, string>;
  const rows = filterRows(allRows, ctrNumber, year);

  let totalQuotationValue = 0;
  let totalPoValue = 0;
  let totalInvoiced = 0;
  let totalCostSum = 0;
  let totalProfitSum = 0;
  let marginSum = 0;
  let marginCount = 0;
  let paidCount = 0;
  let paidAmount = 0;
  let pendingPaymentCount = 0;
  let pendingPaymentAmount = 0;
  let completedSrfCount = 0;
  let pendingSrfCount = 0;
  let totalContracts = 0;

  for (const r of rows) {
    if (r.parentContractId == null) totalContracts++;
    totalQuotationValue += toNum(r.quotationValue);
    totalPoValue += toNum(r.poValue);
    const { totalCost, invoiceAmount, profit, margin } = computeProfit(r);
    totalInvoiced += invoiceAmount;
    totalCostSum += totalCost;
    totalProfitSum += profit;
    if (invoiceAmount > 0) { marginSum += margin; marginCount++; }

    const ps = (r.paymentStatus || "").toLowerCase().trim();
    if (ps === "paid") { paidCount++; paidAmount += invoiceAmount; }
    else { pendingPaymentCount++; pendingPaymentAmount += toNum(r.invoiceAmount); }

    const completed = completedRequiredStages(r) === 9;
    if (completed) completedSrfCount++;
    else pendingSrfCount++;
  }

  res.json({
    totalRecords: rows.length,
    totalQuotationValue: +totalQuotationValue.toFixed(2),
    totalPoValue: +totalPoValue.toFixed(2),
    totalInvoiced: +totalInvoiced.toFixed(2),
    totalCost: +totalCostSum.toFixed(2),
    totalProfit: +totalProfitSum.toFixed(2),
    avgMarginPercent: marginCount > 0 ? +((marginSum / marginCount) * 100).toFixed(2) : 0,
    paidCount,
    paidAmount: +paidAmount.toFixed(2),
    pendingPaymentCount,
    pendingPaymentAmount: +pendingPaymentAmount.toFixed(2),
    completedSrfCount,
    pendingSrfCount,
    totalContracts,
  });
});

router.get("/dashboard/by-payment-status", async (req, res): Promise<void> => {
  const allRows = await db.select().from(contractsTable);
  const { ctrNumber, year } = req.query as Record<string, string>;
  const rows = filterRows(allRows, ctrNumber, year);
  const groups: Record<string, { count: number; totalInvoiced: number; totalProfit: number }> = {};

  for (const r of rows) {
    const key = r.paymentStatus?.trim() || "Pending";
    if (!groups[key]) groups[key] = { count: 0, totalInvoiced: 0, totalProfit: 0 };
    const { invoiceAmount, profit } = computeProfit(r);
    groups[key].count++;
    groups[key].totalInvoiced += invoiceAmount;
    groups[key].totalProfit += profit;
  }

  res.json(
    Object.entries(groups)
      .map(([paymentStatus, d]) => ({
        paymentStatus,
        count: d.count,
        totalInvoiced: +d.totalInvoiced.toFixed(2),
        totalProfit: +d.totalProfit.toFixed(2),
      }))
      .sort((a, b) => b.count - a.count)
  );
});

router.get("/dashboard/by-srf-status", async (req, res): Promise<void> => {
  const allRows = await db.select().from(contractsTable);
  const { ctrNumber, year } = req.query as Record<string, string>;
  const rows = filterRows(allRows, ctrNumber, year);
  const groups: Record<string, { count: number; totalInvoiced: number }> = {};

  for (const r of rows) {
    const key = currentStageName(r);
    if (!groups[key]) groups[key] = { count: 0, totalInvoiced: 0 };
    groups[key].count++;
    groups[key].totalInvoiced += toNum(r.invoiceAmount);
  }

  res.json(
    Object.entries(groups)
      .map(([srfSubmission, d]) => ({
        srfSubmission,
        count: d.count,
        totalInvoiced: +d.totalInvoiced.toFixed(2),
      }))
      .sort((a, b) => b.count - a.count)
  );
});

router.get("/dashboard/by-section", async (req, res): Promise<void> => {
  const allRows = await db.select().from(contractsTable);
  const { ctrNumber, year } = req.query as Record<string, string>;
  const rows = filterRows(allRows, ctrNumber, year);
  const groups: Record<string, { count: number; totalQV: number; totalInv: number; totalProfit: number; marginSum: number; marginCount: number }> = {};

  for (const r of rows) {
    const key = r.section?.trim() || "Unspecified";
    if (!groups[key]) groups[key] = { count: 0, totalQV: 0, totalInv: 0, totalProfit: 0, marginSum: 0, marginCount: 0 };
    const { invoiceAmount, profit, margin } = computeProfit(r);
    groups[key].count++;
    groups[key].totalQV += toNum(r.quotationValue);
    groups[key].totalInv += invoiceAmount;
    groups[key].totalProfit += profit;
    if (invoiceAmount > 0) { groups[key].marginSum += margin; groups[key].marginCount++; }
  }

  res.json(
    Object.entries(groups)
      .map(([section, d]) => ({
        section,
        count: d.count,
        totalQuotationValue: +d.totalQV.toFixed(2),
        totalInvoiced: +d.totalInv.toFixed(2),
        totalProfit: +d.totalProfit.toFixed(2),
        avgMargin: d.marginCount > 0 ? +((d.marginSum / d.marginCount) * 100).toFixed(2) : 0,
      }))
      .sort((a, b) => b.totalInvoiced - a.totalInvoiced)
  );
});

router.get("/dashboard/monthly-trend", async (req, res): Promise<void> => {
  const allRows = await db.select().from(contractsTable);
  const { ctrNumber, year } = req.query as Record<string, string>;
  const rows = filterRows(allRows, ctrNumber, year);
  const monthMap: Record<string, { quotationValue: number; invoiced: number; profit: number }> = {};

  for (const r of rows) {
    const dateKey = r.quotationDate || r.dateStart || r.createdAt.toISOString().split("T")[0];
    if (!dateKey) continue;
    const month = dateKey.substring(0, 7);
    if (!monthMap[month]) monthMap[month] = { quotationValue: 0, invoiced: 0, profit: 0 };
    monthMap[month].quotationValue += toNum(r.quotationValue);
    const { invoiceAmount, profit } = computeProfit(r);
    monthMap[month].invoiced += invoiceAmount;
    monthMap[month].profit += profit;
  }

  res.json(
    Object.entries(monthMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, d]) => ({
        month,
        quotationValue: +d.quotationValue.toFixed(2),
        invoiced: +d.invoiced.toFixed(2),
        profit: +d.profit.toFixed(2),
      }))
  );
});

router.get("/dashboard/contracts", async (req, res): Promise<void> => {
  const rows = await db.select({ id: contractsTable.id, ctrNumber: contractsTable.ctrNumber, description: contractsTable.description }).from(contractsTable);
  res.json(rows);
});

router.get("/dashboard/pending-claims", async (req, res): Promise<void> => {
  const allRows = await db.select().from(contractsTable);
  const { ctrNumber, year } = req.query as Record<string, string>;
  const rows = filterRows(allRows, ctrNumber, year);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const pending = rows
    .filter(r => {
      if (!r.dateEnd) return false;
      const end = new Date(r.dateEnd);
      if (isNaN(end.getTime())) return false;
      const paid = (r.paymentStatus || "").toLowerCase().trim() === "paid";
      return end < today && !paid;
    })
    .map(r => {
      const end = new Date(r.dateEnd!);
      const daysOverdue = Math.floor((today.getTime() - end.getTime()) / (1000 * 60 * 60 * 24));
      let urgency: "critical" | "high" | "medium" | "low";
      if (daysOverdue >= 60) urgency = "critical";
      else if (daysOverdue >= 30) urgency = "high";
      else if (daysOverdue >= 14) urgency = "medium";
      else urgency = "low";
      const { invoiceAmount } = computeProfit(r);
      return {
        id: r.id,
        srfReference: r.srfReference,
        quotationNo: r.quotationNo,
        description: r.description,
        section: r.section,
        requester: r.requester,
        dateEnd: r.dateEnd,
        daysOverdue,
        urgency,
        srfSubmission: r.srfSubmission,
        paymentStatus: r.paymentStatus || "Pending",
        invoiceAmount,
      };
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue);

  res.json(pending);
});

export default router;
