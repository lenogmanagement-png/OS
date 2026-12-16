import { loadSupportServicesProfitability } from "../lib/supportServicesProfitability";
import type { SupportServicesProfitability } from "@workspace/db/support-services-cost-plans";
import { Router, type IRouter } from "express";
import { eq, sql } from "drizzle-orm";
import { db, contractsTable } from "@workspace/db";
import { closedContractIds, isAwaitingSc, isJobCompleted, hasStarted } from "../lib/srfRules";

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

/**
 * Every status meaning the money has been received, and every status meaning
 * payment is under way but not settled.
 *
 * Sets rather than string equality, because the column holds more than the
 * two values this app writes today: the live table carries 716 rows reading
 * "Paid", 38 "Payment" and 13 "Processing" from imports and older versions,
 * against 23 "Received Payment" and 15 "Sent for Payment". Every panel that
 * compared against a single literal was wrong in one direction or the other —
 * the KPI cards missed the 716 "Paid" rows and reported them as still
 * pending, while the overview counter matched only lowercase "paid" and so
 * missed the canonical "Received Payment" ones. Comparing against these sets
 * is what keeps the panels agreeing with each other.
 */
const PAID_STATUSES = new Set(["received payment", "paid"]);

const paymentStatusOf = (r: typeof contractsTable.$inferSelect) =>
  (r.paymentStatus || "").trim();

/** Whether this record's money has been received, whichever value says so. */
export const isPaid = (r: typeof contractsTable.$inferSelect) =>
  PAID_STATUSES.has(paymentStatusOf(r).toLowerCase());

/**
 * An SRF's job classification, as the dashboard reports it.
 *
 * `type` is free text with nine spellings in the live column, and the chart
 * asks for three of them. The rest land in "Other" rather than being dropped:
 * "Manpower Supply" alone is 291 records, and a chart that quietly showed 85%
 * of the SRFs while looking like all of them is worse than one with a bucket
 * the reader can ask about.
 *
 * The services category is "Project/Other Services" — the value the business
 * actually uses. The bare "Service" and "Services" spellings (32 records
 * between them) are the same category keyed loosely before that wording
 * settled, so they fold in rather than standing as a fourth bar of their own.
 */
const srfTypeOf = (r: typeof contractsTable.$inferSelect): string => {
  const t = (r.type || "").trim().toLowerCase();
  if (t === "monthly manpower") return "Monthly Manpower";
  if (t === "daily manpower") return "Daily Manpower";
  if (t === "project/other services" || t === "service" || t === "services")
    return "Project/Other Services";
  return "Other";
};

/** The stack's order, so a type keeps its colour and place as months pass. */
const SRF_TYPES = [
  "Monthly Manpower",
  "Daily Manpower",
  "Project/Other Services",
  "Other",
] as const;

/**
 * Where one SRF stands with payment, as three states that cannot overlap.
 *
 * `paymentStatus` is documented as holding exactly two values. It does not:
 * the live column also carries the legacy imports "Paid" (which PAID_STATUSES
 * already reads as received) and "Payment", which says nothing anyone can act
 * on. "Payment" therefore falls to "pending" — the same side of the line every
 * other counter on this page already puts it, since it is not in
 * PAID_STATUSES — rather than being given a slice of its own that would ask
 * the reader to interpret an import artefact.
 */
const paymentStateOf = (
  r: typeof contractsTable.$inferSelect,
): "received" | "sent" | "pending" =>
  isPaid(r)
    ? "received"
    : paymentStatusOf(r) === "Sent for Payment"
      ? "sent"
      : "pending";

function completedRequiredStages(
  row: typeof contractsTable.$inferSelect,
): number {
  let done = 0;
  if (str(row.ctrNumber) && str(row.type) && str(row.srfReference)) done++;
  if (str(row.quotationNo) && truthyNum(row.quotationValue)) done++;
  if (str(row.poNo) && truthyNum(row.poValue)) done++;
  if (isJobCompleted(row)) done++;
  if (bool(row.mcsApproved)) done++;
  if (bool(row.invoiceApproved)) done++;
  if (
    bool(row.docTimesheet) &&
    (row.type !== "Monthly Manpower" || bool(row.docAttendance)) &&
    (!bool(row.mcsHasOt) || bool(row.docOtForm))
  )
    done++;
  if (row.srfSubmission === "Complete") done++;
  if (str(row.scSubmissionDate) && row.paymentStatus === "Received Payment")
    done++;
  return done; // 0..9
}

function currentStageName(row: typeof contractsTable.$inferSelect): string {
  const stages = [
    {
      name: "New Request",
      short: "Request",
      check: () => str(row.ctrNumber) && str(row.type) && str(row.srfReference),
    },
    {
      name: "Quotation",
      short: "Quotation",
      check: () => str(row.quotationNo) && truthyNum(row.quotationValue),
    },
    {
      name: "Purchase Order",
      short: "PO",
      check: () => str(row.poNo) && truthyNum(row.poValue),
    },
    {
      name: "Job Progress",
      short: "Job",
      check: () => isJobCompleted(row),
    },
    {
      name: "Manpower Control Sheet Approval",
      short: "MCS",
      check: () => bool(row.mcsApproved),
    },
    {
      name: "Invoice Approval",
      short: "Invoice",
      check: () => bool(row.invoiceApproved),
    },
    {
      name: "Supporting Documents",
      short: "Docs",
      check: () =>
        bool(row.docTimesheet) &&
        (row.type !== "Monthly Manpower" || bool(row.docAttendance)) &&
        (!bool(row.mcsHasOt) || bool(row.docOtForm)),
    },
    {
      name: "Submission",
      short: "Submission",
      check: () => row.srfSubmission === "Complete",
    },
    {
      name: "Payment",
      short: "Payment",
      check: () =>
        str(row.scSubmissionDate) && row.paymentStatus === "Received Payment",
    },
  ];
  for (const s of stages) {
    if (!s.check()) return s.short;
  }
  // All 9 required stages done. Stage 10 (Remark & Priority) is optional but
  // should appear as the "current" stage when not yet filled, so "Completed"
  // is only returned when Stage 10 is also done.
  if (
    str(row.remark) ||
    (str(row.remarkPriority) && row.remarkPriority !== "None")
  ) {
    return "Completed";
  }
  return "Remark";
}

async function withSupportProfitability(
  rows: (typeof contractsTable.$inferSelect)[],
) {
  const financials = await loadSupportServicesProfitability(rows);
  return rows.map((row) => ({
    ...row,
    supportServicesFinancials: financials.get(row.id),
  }));
}
function computeProfit(
  row: typeof contractsTable.$inferSelect & {
    supportServicesFinancials?: SupportServicesProfitability;
  },
) {
  if (row.supportServicesFinancials) {
    const f = row.supportServicesFinancials;
    return {
      totalCost: f.totalCost,
      invoiceAmount: toNum(row.invoiceAmount),
      profit: f.profit,
      margin: f.margin ?? 0,
      profitRevenue: f.totalCost + f.profit,
    };
  }
  const cost = toNum(row.cost);
  const miscCost = toNum(row.miscCost);
  const totalCost = cost > 0 ? cost * (1 + miscCost) : 0;
  const invoiceAmount = toNum(row.invoiceAmount);
  const profit =
    invoiceAmount > 0 && totalCost > 0 ? invoiceAmount - totalCost : 0;
  const margin = invoiceAmount > 0 && profit !== 0 ? profit / invoiceAmount : 0;
  return { totalCost, invoiceAmount, profit, margin, profitRevenue: invoiceAmount };
}

/**
 * A repeatable filter value off the query string.
 *
 * `contractId` and `sectionName` each carry a comma-separated list, because
 * both pickers are multi-select. A single value is just a list of one, so
 * every caller and every saved link that predates the change still works.
 */
function parseList(value?: string): string[] {
  return (value ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter((v) => v !== "" && v !== "__all__");
}

function filterRows(
  rows: (typeof contractsTable.$inferSelect)[],
  contractId?: string,
  sectionName?: string,
  fromDate?: string,
  toDate?: string,
  activeOnly?: string,
) {
  const contractIds = new Set(
    parseList(contractId)
      .map(Number)
      .filter((n) => Number.isInteger(n)),
  );
  const sectionNames = new Set(parseList(sectionName));
  // Judge closure across the whole contract before applying section/date
  // filters. A closed SRF under an open contract still belongs in its totals.
  const closed = activeOnly === "true" ? closedContractIds(rows) : new Set<number>();
  /** Is this row the parent, or one of its SRFs, for any picked contract? */
  const inAnyFamily = (r: typeof contractsTable.$inferSelect) =>
    contractIds.has(r.id) ||
    (r.parentContractId != null && contractIds.has(r.parentContractId));

  return rows.filter((r) => {
    if (r.cancelled) return false; // cancelled SRFs are kept in the list but excluded from all analysis
    // A master contract is not an SRF. It only shares this table with its
    // children — `parentContractId === null` is what makes a row a master —
    // and counting it as one added a phantom row to every card, chart and
    // drill-down here: an "SRF Received" it never was, and its own PO and
    // invoice figures on top of the SRF figures that already roll up to it.
    // Every endpoint below analyses SRFs, so the exclusion belongs here
    // rather than being repeated in each of them.
    if (r.parentContractId == null) return false;
    if (closed.has(r.parentContractId)) return false;
    if (sectionNames.size > 0) {
      // Specific sections were picked — an SRF belongs to one when its own
      // "section" field (set when the SRF picks a section off the
      // parent's registered list) matches by name, AND it's actually
      // part of a selected contract's family — scoping by family too
      // stops two unrelated contracts that happen to reuse the same
      // section name from bleeding into each other.
      if (!r.section || !sectionNames.has(r.section)) return false;
      if (contractIds.size > 0 && !inAnyFamily(r)) return false;
    } else if (contractIds.size > 0) {
      // Only parent Contracts were picked — match their whole families:
      // each parent row itself, plus every section registered under it.
      if (!inAnyFamily(r)) return false;
    }
    // Both bounds reference the SRF's start date, inclusive. A missing start
    // date cannot satisfy either bound; the SRF's end date is irrelevant.
    if (fromDate && (!r.dateStart || r.dateStart < fromDate)) return false;
    if (toDate && (!r.dateStart || r.dateStart > toDate)) return false;
    return true;
  });
}

router.get("/dashboard/summary", async (req, res): Promise<void> => {
  const allRows = await withSupportProfitability(await db.select().from(contractsTable));
  const { contractId, sectionName, fromDate, toDate, activeOnly } = req.query as Record<
    string,
    string
  >;
  const rows = filterRows(allRows, contractId, sectionName, fromDate, toDate, activeOnly);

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
  // How many contracts the filtered SRFs belong to. Counted from their
  // parent ids rather than by counting master rows, which filterRows no
  // longer returns — and it is the better question anyway: a contract with
  // no SRF in scope contributes nothing else to these totals.
  const contractIdsSeen = new Set<number>();

  for (const r of rows) {
    if (r.parentContractId != null) contractIdsSeen.add(r.parentContractId);
    totalQuotationValue += toNum(r.quotationValue);
    totalPoValue += toNum(r.poValue);
    const { totalCost, invoiceAmount, profit, margin, profitRevenue } = computeProfit(r);
    totalInvoiced += invoiceAmount;
    totalCostSum += totalCost;
    totalProfitSum += profit;
    if (profitRevenue > 0) {
      marginSum += margin;
      marginCount++;
    }

    // Was `ps === "paid"`, which matched the legacy value but not the
    // canonical "Received Payment" — the reverse of the KPI cards' blind
    // spot. Both now ask the same question.
    if (isPaid(r)) {
      paidCount++;
      paidAmount += invoiceAmount;
    } else {
      pendingPaymentCount++;
      pendingPaymentAmount += toNum(r.invoiceAmount);
    }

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
    avgMarginPercent:
      marginCount > 0 ? +((marginSum / marginCount) * 100).toFixed(2) : 0,
    paidCount,
    paidAmount: +paidAmount.toFixed(2),
    pendingPaymentCount,
    pendingPaymentAmount: +pendingPaymentAmount.toFixed(2),
    completedSrfCount,
    pendingSrfCount,
    totalContracts: contractIdsSeen.size,
  });
});

router.get("/dashboard/by-payment-status", async (req, res): Promise<void> => {
  const allRows = await withSupportProfitability(await db.select().from(contractsTable));
  const { contractId, sectionName, fromDate, toDate, activeOnly } = req.query as Record<
    string,
    string
  >;
  const rows = filterRows(allRows, contractId, sectionName, fromDate, toDate, activeOnly);
  const groups: Record<
    string,
    { count: number; totalInvoiced: number; totalProfit: number }
  > = {};

  for (const r of rows) {
    const key = r.paymentStatus?.trim() || "Pending";
    if (!groups[key])
      groups[key] = { count: 0, totalInvoiced: 0, totalProfit: 0 };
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
      .sort((a, b) => b.count - a.count),
  );
});

router.get("/dashboard/by-srf-status", async (req, res): Promise<void> => {
  const allRows = await db.select().from(contractsTable);
  const { contractId, sectionName, fromDate, toDate, activeOnly } = req.query as Record<
    string,
    string
  >;
  const rows = filterRows(allRows, contractId, sectionName, fromDate, toDate, activeOnly);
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
      .sort((a, b) => b.count - a.count),
  );
});

router.get("/dashboard/by-section", async (req, res): Promise<void> => {
  const allRows = await withSupportProfitability(await db.select().from(contractsTable));
  const { contractId, sectionName, fromDate, toDate, activeOnly } = req.query as Record<
    string,
    string
  >;
  const rows = filterRows(allRows, contractId, sectionName, fromDate, toDate, activeOnly);
  const groups: Record<
    string,
    {
      count: number;
      totalQV: number;
      totalInv: number;
      totalProfit: number;
      marginSum: number;
      marginCount: number;
    }
  > = {};

  for (const r of rows) {
    const key = r.section?.trim() || "Unspecified";
    if (!groups[key])
      groups[key] = {
        count: 0,
        totalQV: 0,
        totalInv: 0,
        totalProfit: 0,
        marginSum: 0,
        marginCount: 0,
      };
    const { invoiceAmount, profit, margin, profitRevenue } = computeProfit(r);
    groups[key].count++;
    groups[key].totalQV += toNum(r.quotationValue);
    groups[key].totalInv += invoiceAmount;
    groups[key].totalProfit += profit;
    if (profitRevenue > 0) {
      groups[key].marginSum += margin;
      groups[key].marginCount++;
    }
  }

  res.json(
    Object.entries(groups)
      .map(([section, d]) => ({
        section,
        count: d.count,
        totalQuotationValue: +d.totalQV.toFixed(2),
        totalInvoiced: +d.totalInv.toFixed(2),
        totalProfit: +d.totalProfit.toFixed(2),
        avgMargin:
          d.marginCount > 0
            ? +((d.marginSum / d.marginCount) * 100).toFixed(2)
            : 0,
      }))
      .sort((a, b) => b.totalInvoiced - a.totalInvoiced),
  );
});

router.get("/dashboard/monthly-trend", async (req, res): Promise<void> => {
  const allRows = await withSupportProfitability(await db.select().from(contractsTable));
  const { contractId, sectionName, fromDate, toDate, activeOnly } = req.query as Record<
    string,
    string
  >;
  const rows = filterRows(allRows, contractId, sectionName, fromDate, toDate, activeOnly);
  const monthMap: Record<
    string,
    { quotationValue: number; invoiced: number; profit: number }
  > = {};

  for (const r of rows) {
    const dateKey =
      r.quotationDate || r.dateStart || r.createdAt.toISOString().split("T")[0];
    if (!dateKey) continue;
    const month = dateKey.substring(0, 7);
    if (!monthMap[month])
      monthMap[month] = { quotationValue: 0, invoiced: 0, profit: 0 };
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
      })),
  );
});

/**
 * S-curve — cumulative value against time, across the four stages money
 * passes through on its way from an order to a payment.
 *
 * Each SRF contributes at most one point to each series, at the date that
 * stage happened, and the series are then accumulated month by month. That is
 * what makes the four curves readable together: the vertical gap between two
 * of them at any month is the value that has cleared the earlier stage but not
 * the later one, and the horizontal gap is how long that took.
 *
 *   1. PO            — dateStart,         PO value, or the invoice once raised
 *   2. SRF submitted — closure date,      same amount rule
 *   3. SC submitted  — scSubmissionDate,  invoice amount
 *   4. Payment       — expectedPayment,   invoice amount
 *
 * The amount rule on the first two is "what this job is worth, as well as it
 * is currently known": the PO value is the figure until an invoice replaces
 * it with what was actually billed. The later two are invoice-only because
 * neither stage exists before there is an invoice to submit.
 */
/**
 * What the PO projection on the Cumulative Value tab may not cross: the
 * contract value still open to the contracts on the chart, and the date the
 * last of them ends. PO received can never pass what the client awarded, and
 * a contract receives nothing after it ends, so the projection stops at both.
 *
 * The ceiling is drawn on the chart's own scale. The chart's PO curve holds
 * only the SRFs that survive the filters and carry a start date, so the value
 * the same contracts consumed outside it (SRFs dated before Date From or after
 * Date To, or with no start date) is taken off their ACV first:
 *
 *     ceiling on chart = Σ ACV (initial + top ups) − PO consumed off the chart
 *
 * Both are left null when they cannot be stated honestly: with a Sub-CTR
 * filter, because ACV belongs to the whole contract and the chart then shows
 * only part of it; when any contract on the chart has no ACV, because the sum
 * would be too low; and the end when any contract has no end date. The client
 * then falls back to an unbounded projection over its default horizon.
 */
function projectionBoundsFor(
  allRows: (typeof contractsTable.$inferSelect)[],
  rows: (typeof contractsTable.$inferSelect)[],
  poOnChart: number,
  sectionName: string | undefined,
  contractId: string | undefined,
  activeOnly: string | undefined,
) {
  const selected = new Set(
    parseList(contractId)
      .map(Number)
      .filter((n) => Number.isInteger(n)),
  );
  const closed = activeOnly === "true" ? closedContractIds(allRows) : new Set<number>();
  const parentIds = new Set<number>();
  for (const r of rows) if (r.parentContractId != null) parentIds.add(r.parentContractId);
  const parents = allRows.filter(
    (r) =>
      r.parentContractId == null &&
      !r.cancelled &&
      !closed.has(r.id) &&
      (parentIds.has(r.id) || selected.has(r.id)),
  );
  const empty = { ceiling: null, latestEnd: null, contracts: parents.length, contractsWithoutAcv: 0, contractsWithoutEnd: 0 };
  if (parents.length === 0) return empty;

  const isDate = (v: unknown): v is string =>
    typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v.trim());

  // ACV with every dated top up, the rule the Contract Analysis tab's ACV
  // Utilisation chart uses for its current ceiling.
  let acvTotal = 0;
  let contractsWithoutAcv = 0;
  for (const parent of parents) {
    const acv = toNum(parent.acv);
    if (!(acv > 0)) {
      contractsWithoutAcv++;
      continue;
    }
    const topups = Array.isArray(parent.acvTopups) ? parent.acvTopups : [];
    acvTotal += acv + topups.reduce((sum, t) => sum + (isDate(t?.date) ? toNum(t.amount) : 0), 0);
  }

  // Consumed by the same contracts, on the PO curve's own amount rule.
  const ids = new Set(parents.map((p) => p.id));
  let consumed = 0;
  for (const r of allRows) {
    if (r.parentContractId == null || !ids.has(r.parentContractId) || r.cancelled) continue;
    consumed += truthyNum(r.invoiceAmount) ? toNum(r.invoiceAmount) : toNum(r.poValue);
  }

  const ends = parents.map((p) => (isDate(p.contractEndDate) ? p.contractEndDate.trim().slice(0, 10) : null));
  const contractsWithoutEnd = ends.filter((e) => e == null).length;
  const sectionFiltered = parseList(sectionName).length > 0;

  return {
    ceiling:
      sectionFiltered || contractsWithoutAcv > 0
        ? null
        : +(acvTotal - Math.max(0, consumed - poOnChart)).toFixed(2),
    latestEnd: contractsWithoutEnd > 0 ? null : ends.sort().at(-1)!,
    contracts: parents.length,
    contractsWithoutAcv,
    contractsWithoutEnd,
  };
}

router.get("/dashboard/s-curve", async (req, res): Promise<void> => {
  const allRows = await db.select().from(contractsTable);
  const { contractId, sectionName, fromDate, toDate, activeOnly } = req.query as Record<
    string,
    string
  >;
  const rows = filterRows(allRows, contractId, sectionName, fromDate, toDate, activeOnly);

  /**
   * These date columns are text and the live table holds values that are not
   * dates at all, so anything that does not start YYYY-MM-DD is not a date
   * here either — the same guard `dateish` applies in routes/weeklyProgress.ts.
   */
  //
  // A well-formed date is not automatically a plausible one. The live table
  // holds PO dates of 0026-07-31, 1900-07-09, 1906-04-30, 1930-07-11 and
  // 1959-01-18, and an invoice date of 1904-12-10 — all mis-keys, all passing
  // the format check. Every real date on these columns falls in 2024-2026, and
  // one row reading year 26 would stretch the axis across two thousand years
  // of empty months and make the chart unreadable. They are counted and
  // reported rather than dropped silently.
  const MIN_YEAR = 2000;
  const MAX_YEAR = new Date().getUTCFullYear() + 10;
  let implausibleDates = 0;

  const monthOf = (v: unknown): string | null => {
    const t = typeof v === "string" ? v.trim() : "";
    if (!/^\d{4}-\d{2}-\d{2}/.test(t)) return null;
    const year = Number(t.slice(0, 4));
    if (year < MIN_YEAR || year > MAX_YEAR) {
      implausibleDates++;
      return null;
    }
    return t.slice(0, 7);
  };

  /**
   * When the SRF closed, mirroring `closedOn` in routes/weeklyProgress.ts so
   * the two modules do not disagree about a closure date: Stage 6's editable
   * Closure Date is what the business says it is and wins, the untouched
   * status stamp covers SRFs closed before that field existed, and the SC and
   * invoice dates cover the ones closed before either — the two dates nearest
   * closure that those records actually carry.
   */
  const closureMonthOf = (r: typeof contractsTable.$inferSelect) =>
    monthOf(r.srfClosureDate) ??
    (r.srfClosedAt
      ? // Malaysian local time: a Monday-morning close is still Sunday in UTC,
        // which would land in the wrong month at a month boundary.
        monthOf(
          new Date(r.srfClosedAt).toLocaleDateString("en-CA", {
            timeZone: "Asia/Kuala_Lumpur",
          }),
        )
      : null) ??
    monthOf(r.scSubmissionDate) ??
    monthOf(r.invoiceDate);

  /** PO value until an invoice exists, then what was actually billed. */
  const orderValueOf = (r: typeof contractsTable.$inferSelect) =>
    truthyNum(r.invoiceAmount) ? toNum(r.invoiceAmount) : toNum(r.poValue);

  type Bucket = { po: number; srf: number; sc: number; payment: number };
  const months = new Map<string, Bucket>();
  const bucket = (m: string): Bucket => {
    let b = months.get(m);
    if (!b) {
      b = { po: 0, srf: 0, sc: 0, payment: 0 };
      months.set(m, b);
    }
    return b;
  };

  let poCount = 0;
  let srfCount = 0;
  let scCount = 0;
  let paymentCount = 0;

  /**
   * The current month, Malaysian time. SRF Submitted, SC Submitted and
   * Payment Received are things that have already happened, so their curves
   * end here: a contribution dated later (an expected payment date keyed
   * ahead, a closure date typed in advance) is counted in this month rather
   * than drawn into the future, which keeps each curve's end equal to its
   * total. Only the PO curve runs on, since jobs can be booked to start later.
   */
  const currentMonth = new Date()
    .toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" })
    .slice(0, 7);
  const upToNow = (m: string) => (m > currentMonth ? currentMonth : m);

  for (const r of rows) {
    const order = orderValueOf(r);
    const invoice = toNum(r.invoiceAmount);

    // Dated by when the job starts, not by the PO date. The two are usually
    // within a day of each other (median: the PO lands the day after the SRF
    // starts) but `dateStart` is on 2,139 of the 2,140 SRFs carrying a value
    // against `poDate`'s 2,018, and it holds none of the mis-keyed years that
    // `poDate` does — so the curve begins where the work does and loses fewer
    // records to a missing date.
    const poMonth = monthOf(r.dateStart);
    if (poMonth && order > 0) {
      bucket(poMonth).po += order;
      poCount++;
    }

    const srfMonth = closureMonthOf(r);
    if (srfMonth && order > 0) {
      bucket(upToNow(srfMonth)).srf += order;
      srfCount++;
    }

    const scMonth = monthOf(r.scSubmissionDate);
    if (scMonth && invoice > 0) {
      bucket(upToNow(scMonth)).sc += invoice;
      scCount++;
    }

    // Only SRFs whose money has actually come in. The series is what has been
    // received, not what is expected — including the unpaid ones would make it
    // a second copy of the SC curve shifted along the axis, and it would claim
    // payments that have not happened. `expectedPayment` is the date because
    // it is the only payment-side date the record carries; `isPaid` is what
    // decides whether it belongs on the curve at all.
    const paymentMonth = monthOf(r.expectedPayment);
    if (paymentMonth && invoice > 0 && isPaid(r)) {
      bucket(upToNow(paymentMonth)).payment += invoice;
      paymentCount++;
    }
  }

  /**
   * Every month from the first to the last, including the ones nothing
   * happened in.
   *
   * The X axis is time, and dropping an empty month would draw the curve
   * straight from October to December as though November did not exist —
   * compressing the axis exactly where the work went quiet, which is
   * information an S-curve is read for.
   */
  const present = [...months.keys()].sort();
  const sorted: string[] = [];
  if (present.length > 0) {
    // Out to the current month at least, so the three curves that end there
    // reach it even when nothing happened this month; further when the PO
    // curve has later start months.
    const lastPresent = present[present.length - 1]!;
    const last =
      lastPresent < currentMonth && present[0]! <= currentMonth
        ? currentMonth
        : lastPresent;
    let [y, m] = present[0]!.split("-").map(Number) as [number, number];
    for (let guard = 0; guard < 1200; guard++) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      sorted.push(key);
      if (key === last) break;
      if (++m > 12) {
        m = 1;
        y++;
      }
    }
  }

  /**
   * A series is null until its first contribution and carries its running
   * total forward after it, rather than sitting on zero across months it has
   * no reading for.
   *
   * Both halves matter to an S-curve. Leading zeros would draw four lines
   * along the axis for however long the earliest record predates them, and a
   * gap after the last contribution would end the curve early — but the value
   * accumulated so far is still true in those months, which is exactly what a
   * flat run on an S-curve means.
   */
  const running: Bucket = { po: 0, srf: 0, sc: 0, payment: 0 };
  const started = { po: false, srf: false, sc: false, payment: false };

  const series = sorted.map((month) => {
    const b = months.get(month) ?? { po: 0, srf: 0, sc: 0, payment: 0 };
    const point: Record<string, string | number | null> = { month };
    for (const key of ["po", "srf", "sc", "payment"] as const) {
      if (b[key] !== 0) started[key] = true;
      running[key] += b[key];
      // Past the current month only the PO curve continues — see upToNow.
      const ended = key !== "po" && month > currentMonth;
      point[key] = started[key] && !ended ? +running[key].toFixed(2) : null;
      // The month's own movement, for the tooltip — the cumulative figure
      // alone cannot say whether a flat stretch is a quiet month or no data.
      point[`${key}Monthly`] = +b[key].toFixed(2);
    }
    return point;
  });

  res.json({
    series,
    projectionBounds: projectionBoundsFor(allRows, rows, running.po, sectionName, contractId, activeOnly),
    // What each curve was actually built from, so the client can say when one
    // is empty because nothing has reached that stage rather than because the
    // filter excluded everything.
    counts: { po: poCount, srf: srfCount, sc: scCount, payment: paymentCount },
    // Dates that parsed but fell outside a plausible year — mis-keys, left off
    // the axis. Surfaced so the page can say so instead of quietly differing
    // from the record counts elsewhere on the dashboard.
    implausibleDates,
    totals: {
      po: +running.po.toFixed(2),
      srf: +running.srf.toFixed(2),
      sc: +running.sc.toFixed(2),
      payment: +running.payment.toFixed(2),
    },
  });
});

router.get("/dashboard/contracts", async (req, res): Promise<void> => {
  const rows = await db
    .select({
      id: contractsTable.id,
      ctrNumber: contractsTable.ctrNumber,
      description: contractsTable.description,
      parentContractId: contractsTable.parentContractId,
      sectionsV2: contractsTable.sectionsV2,
    })
    .from(contractsTable);
  res.json(rows);
});

router.get("/dashboard/pending-claims", async (req, res): Promise<void> => {
  const allRows = await db.select().from(contractsTable);
  const { contractId, sectionName, fromDate, toDate, activeOnly } = req.query as Record<
    string,
    string
  >;
  const rows = filterRows(allRows, contractId, sectionName, fromDate, toDate, activeOnly);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Every SRF's parent contract — used to group results and title each
  // group with the contract's description, looked up from the same full
  // row set already loaded above (no extra query needed).
  const parentById = new Map(
    allRows.filter((r) => !r.parentContractId).map((r) => [r.id, r]),
  );
  const contractTitleFor = (r: (typeof allRows)[number]) => {
    if (!r.parentContractId)
      return r.description || r.ctrNumber || "Unassigned";
    const parent = parentById.get(r.parentContractId);
    return (
      parent?.description ||
      parent?.ctrNumber ||
      r.ctrNumber ||
      "Unknown Contract"
    );
  };

  const pending = rows
    .filter((r) => {
      // Step 1 — the job must actually be completed, not just past its
      // planned end date. srfSubmission === "Complete" is the real
      // "done" signal this app uses elsewhere; a job that's simply
      // running late isn't the same thing as one that's finished and
      // still unpaid.
      if (r.srfSubmission !== "Complete") return false;
      if (!r.dateEnd) return false;
      const end = new Date(r.dateEnd);
      if (isNaN(end.getTime())) return false;
      // Step 3 — drop anything already settled. Matching only
      // "Received Payment" here listed all 716 rows carrying the legacy
      // "Paid" value as overdue unpaid claims; isPaid covers both.
      if (isPaid(r)) return false;
      // Step 2 — only alert once genuinely 30+ days have passed since
      // completion, not from day one of being overdue at all.
      const daysOverdue = Math.floor(
        (today.getTime() - end.getTime()) / (1000 * 60 * 60 * 24),
      );
      return daysOverdue >= 30;
    })
    .map((r) => {
      const end = new Date(r.dateEnd!);
      const daysOverdue = Math.floor(
        (today.getTime() - end.getTime()) / (1000 * 60 * 60 * 24),
      );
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
        contractTitle: contractTitleFor(r),
      };
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue);

  res.json(pending);
});

// Invoices waiting on a Service Confirmation, bucketed by how long
// it's been since the invoice date: "30", "60", "90", "100+" days.
router.get("/dashboard/aging-invoices", async (req, res): Promise<void> => {
  const allRows = await db.select().from(contractsTable);
  const { contractId, sectionName, fromDate, toDate, activeOnly } = req.query as Record<
    string,
    string
  >;
  const rows = filterRows(allRows, contractId, sectionName, fromDate, toDate, activeOnly);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const parentById = new Map(
    allRows.filter((r) => !r.parentContractId).map((r) => [r.id, r]),
  );
  const contractTitleFor = (r: (typeof allRows)[number]) => {
    if (!r.parentContractId)
      return r.description || r.ctrNumber || "Unassigned";
    const parent = parentById.get(r.parentContractId);
    return (
      parent?.description ||
      parent?.ctrNumber ||
      r.ctrNumber ||
      "Unknown Contract"
    );
  };

  function bucketFor(days: number): "30" | "60" | "90" | "100+" | null {
    if (days >= 100) return "100+";
    if (days >= 90) return "90";
    if (days >= 60) return "60";
    if (days >= 30) return "30";
    return null;
  }

  const aging = rows
    .filter((r) => {
      if (!r.invoiceDate) return false;
      if (!isAwaitingSc(r)) return false;
      const inv = new Date(r.invoiceDate);
      return !isNaN(inv.getTime());
    })
    .map((r) => {
      const inv = new Date(r.invoiceDate!);
      const daysAging = Math.floor(
        (today.getTime() - inv.getTime()) / (1000 * 60 * 60 * 24),
      );
      const { invoiceAmount } = computeProfit(r);
      return {
        id: r.id,
        srfReference: r.srfReference,
        invoiceNo: r.invoiceNo,
        description: r.description,
        invoiceDate: r.invoiceDate,
        daysAging,
        bucket: bucketFor(daysAging),
        invoiceAmount,
        contractTitle: contractTitleFor(r),
      };
    })
    .filter((r) => r.bucket !== null)
    .sort((a, b) => b.daysAging - a.daysAging);

  res.json(aging);
});

/**
 * The SRFs waiting on a Service Confirmation — the list behind the
 * "Pending to SC" tile.
 *
 * Membership is `SRF_BUCKETS.pendingToSc` itself rather than a rule written
 * again here, so the list and the tile can never disagree about what is
 * outstanding: a complete submission with no SC date. The extra
 * `parentContractId` test is the one thing added — this is a list of SRFs,
 * and a master contract row has no Service Confirmation of its own.
 *
 * Ordered oldest closure first: the question this list is opened with is
 * which confirmation has been outstanding longest.
 */
router.get("/dashboard/pending-sc", async (req, res): Promise<void> => {
  const allRows = await db.select().from(contractsTable);
  const { contractId, sectionName, fromDate, toDate, activeOnly } = req.query as Record<
    string,
    string
  >;
  const rows = filterRows(allRows, contractId, sectionName, fromDate, toDate, activeOnly);
  // Compare calendar days in the business timezone, independent of server time.
  const today = Date.parse(new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
  }));

  const parentById = new Map(
    allRows.filter((r) => !r.parentContractId).map((r) => [r.id, r]),
  );
  const contractTitleFor = (r: (typeof allRows)[number]) => {
    if (!r.parentContractId)
      return r.description || r.ctrNumber || "Unassigned";
    const parent = parentById.get(r.parentContractId);
    return (
      parent?.description ||
      parent?.ctrNumber ||
      r.ctrNumber ||
      "Unknown Contract"
    );
  };

  const pending = rows
    .filter((r) => !!r.parentContractId && SRF_BUCKETS.pendingToSc.matches(r))
    .map((r) => {
      const { invoiceAmount } = computeProfit(r);
      const srfClosureDate = r.srfClosureDate?.trim() || null;
      const closedOn = srfClosureDate ? Date.parse(srfClosureDate) : NaN;
      const daysWaiting = Number.isFinite(closedOn)
        ? Math.floor((today - closedOn) / (1000 * 60 * 60 * 24))
        : null;
      return {
        id: r.id,
        srfReference: r.srfReference,
        invoiceNo: r.invoiceNo,
        description: r.description,
        // The descriptive Section, as the Utilisation By Section tab groups by.
        sectionFreeText: r.sectionFreeText?.trim() || null,
        // The submission date this list reports is the invoice's: the SC date
        // is null by definition here, and the invoice is the document the
        // confirmation is owed against.
        invoiceDate: r.invoiceDate,
        srfClosureDate,
        daysWaiting,
        invoiceAmount,
        contractTitle: contractTitleFor(r),
      };
    })
    // Missing closure dates go last because their waiting time is unknown.
    .sort((a, b) => {
      if (a.daysWaiting == null) return b.daysWaiting == null ? 0 : 1;
      if (b.daysWaiting == null) return -1;
      return b.daysWaiting - a.daysWaiting;
    });

  res.json(pending);
});

// MTCE vs Non-MTCE section grouping for the department breakdown chart.
// Best-guess categorization based on the SECTIONS list used in Stage 1 —
// adjust here if the actual department split differs from this.
const MTCE_SECTIONS = new Set([
  "Workshop",
  "Rotating",
  "Mechanical",
  "Painting",
  "Instrument",
  "Scaffolding",
  "Electrical",
  "Insulation",
  "MTCE",
]);

/**
 * The nine KPI buckets on the commercial dashboard, as named predicates.
 *
 * Extracted from the counting loop below because the cards are clickable: the
 * drill-down endpoint lists the rows behind a card, and a card reading 12 has
 * to open exactly 12 rows. One definition per bucket is what guarantees that
 * — inline predicates in two places would drift the first time one is fixed.
 *
 * The rules themselves are unchanged, including the two that used to be
 * expressed as an if/else chain:
 *
 *  - The status column holds more than the two values this app writes today.
 *    A comment here used to claim "Paid" / "Processing" / "Payment" were
 *    never real values; the live table says otherwise — 716 rows read
 *    "Paid", 38 "Payment", 13 "Processing", against 23 "Received Payment"
 *    and 15 "Sent for Payment". They are legacy and imported rows, and
 *    ignoring them left the Paid card showing 23 while counting those 716
 *    settled jobs as still Pending Payment. PAID_STATUSES at the top of this
 *    file is therefore a set, not an equality check, and every panel here
 *    asks through it.
 *  - Pending to SC and Pending Payment both key off the SC *date*, never
 *    `scStatus`, which is only auto-derived when an SRF is saved through the
 *    form and so is null or stale on imported rows. They are mutually
 *    exclusive and together cover everything not yet received.
 */
export const SRF_BUCKETS = {
  srfReceived: {
    label: "SRF Received",
    matches: () => true,
  },
  poReceived: {
    label: "PO Received",
    matches: (r: typeof contractsTable.$inferSelect) =>
      str(r.poNo) && truthyNum(r.poValue),
  },
  onGoingJob: {
    label: "On-Going Job",
    // Not finished AND actually begun. An SRF dated to start next month is
    // booked work, not work in the field, and counting it here overstated
    // what is running today.
    matches: (r: typeof contractsTable.$inferSelect) =>
      !isJobCompleted(r) && hasStarted(r),
  },
  completedJob: {
    label: "Completed Job",
    matches: (r: typeof contractsTable.$inferSelect) => isJobCompleted(r),
  },
  pendingToSc: {
    label: "Pending to SC",
    // Complete submissions with no SC date — the same population as the SC
    // Submission donut, so the card and the chart answer one question.
    //
    // The rule used to be the date alone, over every SRF, which counted 229
    // cancelled records, 158 with no submission status at all and 39 only
    // invoiced as "pending" — 446 rows with no Service Confirmation owed,
    // against 27 that genuinely are outstanding.
    matches: isAwaitingSc,
  },
  pendingPayment: {
    label: "Pending Payment",
    // SC registered and not yet paid. Unchanged: every row this matches is
    // already a complete, uncancelled SRF, so narrowing it the way Pending
    // to SC was narrowed would move nothing.
    matches: (r: typeof contractsTable.$inferSelect) =>
      str(r.scSubmissionDate) && !isPaid(r),
  },
  sentForPayment: {
    label: "Sent for Payment",
    matches: (r: typeof contractsTable.$inferSelect) =>
      paymentStatusOf(r) === "Sent for Payment",
  },
  paid: {
    label: "Paid",
    matches: (r: typeof contractsTable.$inferSelect) => isPaid(r),
  },
} as const;

export type SrfBucketKey = keyof typeof SRF_BUCKETS;

/**
 * A slice of one chart, as a predicate over the same rows the KPI buckets use.
 *
 * The dashboard's charts are clickable, and a bar reading 12 has to open
 * exactly 12 rows — the same contract the KPI cards already keep. Each rule
 * here is the counting rule from the summary loop below, stated once so the
 * two cannot drift: `monthOf` is that loop's `monthKey`, the status rules are
 * its donut branches, and `submitted` is `claimSubmitted`.
 *
 * Every field is optional, and an absent one does not filter. That is what
 * lets a chart slice combine with a KPI bucket, or stand on its own with
 * bucket "srfReceived" (which matches everything).
 */
export type ChartSlice = {
  /** "YYYY-MM". Which date it is read from depends on monthBy. */
  month?: string;
  /**
   * "start"   — dateStart, falling back to createdAt. The month key behind
   *             every monthly panel on the dashboard: SRF by Job Type, PO
   *             Received vs Claim Submission, Contract Net Transaction and
   *             Cost vs Revenue.
   * "po"      — poDate. No chart sends it any more; kept so links saved from
   *             the old PO-dated chart still resolve.
   * "invoice" — invoiceDate.
   * "sc"      — scSubmissionDate. The SC Count series of the Utilisation By
   *             Section monthly chart.
   */
  monthBy?: "start" | "po" | "invoice" | "sc";
  jobType?: string;
  plant?: string;
  /** SRF Status donut: the three slices, by their own names. */
  srfStatus?: "submitted" | "pendingSubmission" | "ongoing" | "notStarted";
  /** CWC Submission donut. */
  cwc?: "yes" | "pending";
  /** SC Submission donut. */
  sc?: "completed" | "pending";
  /** Payment Status donut. */
  payment?: "received" | "sent" | "pending";
  /** SRF Based on Type — one of SRF_TYPES, "Other" included. */
  srfType?: string;
  /** The Submission Count series — claims actually submitted. */
  submitted?: boolean;
  /**
   * Utilisation By Section: the descriptive (free-text) Section, as the
   * charts on that tab label it. Not `section`, the Sub-CTR — that one is the
   * dashboard's `sectionName` filter, a different field and question.
   */
  sectionFreeText?: string;
  /** Has an SC submission date — the SC Value series of that monthly chart. */
  scSubmitted?: boolean;
};

const monthOf = (
  r: typeof contractsTable.$inferSelect,
  by: ChartSlice["monthBy"],
): string => {
  if (by === "po") return (r.poDate || "").substring(0, 7);
  if (by === "invoice") return (r.invoiceDate || "").substring(0, 7);
  if (by === "sc") return (r.scSubmissionDate || "").substring(0, 7);
  return (
    r.dateStart ||
    r.createdAt?.toISOString().split("T")[0] ||
    ""
  ).substring(0, 7);
};

export function matchesSlice(
  r: typeof contractsTable.$inferSelect,
  slice: ChartSlice,
): boolean {
  if (slice.month && monthOf(r, slice.monthBy) !== slice.month) return false;
  // "Unspecified" is what the chart labels a blank job type, so clicking that
  // slice has to find the blanks rather than nothing.
  if (slice.jobType) {
    const jt = r.jobType?.trim() || "Unspecified";
    if (jt !== slice.jobType) return false;
  }
  if (slice.plant) {
    const plant = r.plant?.trim() || "Unspecified";
    if (plant !== slice.plant) return false;
  }
  if (slice.srfStatus) {
    const status =
      r.srfSubmission === "Complete"
        ? "submitted"
        : !isJobCompleted(r)
          ? hasStarted(r)
            ? "ongoing"
            : "notStarted"
          : "pendingSubmission";
    if (status !== slice.srfStatus) return false;
  }
  if (slice.cwc) {
    // Same population as the donut: completed jobs only.
    if (!isJobCompleted(r)) return false;
    const cwc = (r.cwcApproval === "Yes" || r.cwcApproval === "Approved") ? "yes" : "pending";
    if (cwc !== slice.cwc) return false;
  }
  if (slice.sc) {
    const matches = slice.sc === "pending"
      ? isAwaitingSc(r)
      : r.srfSubmission === "Complete" && str(r.scSubmissionDate);
    if (!matches) return false;
  }
  if (slice.srfType && srfTypeOf(r) !== slice.srfType) return false;
  if (slice.payment) {
    // Same population as the donut: SRFs whose Service Confirmation is in.
    // Nothing is owed on work the client has not confirmed, so counting those
    // rows as "payment pending" would report a backlog nobody can chase.
    if (r.srfSubmission !== "Complete" || !str(r.scSubmissionDate)) return false;
    if (paymentStateOf(r) !== slice.payment) return false;
  }
  if (slice.submitted) {
    if (!(str(r.invoiceDate) && r.srfSubmission !== "Cancelled")) return false;
  }
  if (slice.sectionFreeText && r.sectionFreeText?.trim() !== slice.sectionFreeText)
    return false;
  if (slice.scSubmitted && !str(r.scSubmissionDate)) return false;
  return true;
}

/** Reads a ChartSlice off the drill-down query string. */
function sliceFromQuery(q: Record<string, string>): ChartSlice {
  const one = <T extends string>(v: string | undefined, allowed: T[]) =>
    v && (allowed as string[]).includes(v) ? (v as T) : undefined;
  return {
    month: /^\d{4}-\d{2}$/.test(q["month"] ?? "") ? q["month"] : undefined,
    monthBy: one(q["monthBy"], ["start", "po", "invoice", "sc"]),
    jobType: q["jobType"] || undefined,
    plant: q["plant"] || undefined,
    srfStatus: one(q["srfStatus"], [
      "submitted",
      "pendingSubmission",
      "ongoing",
      "notStarted",
    ]),
    cwc: one(q["cwc"], ["yes", "pending"]),
    sc: one(q["sc"], ["completed", "pending"]),
    payment: one(q["payment"], ["received", "sent", "pending"]),
    // Checked against SRF_TYPES rather than passed through: an unknown value
    // here would match nothing and open an empty table with no explanation.
    srfType: (SRF_TYPES as readonly string[]).includes(q["srfType"] ?? "")
      ? q["srfType"]
      : undefined,
    submitted: q["submitted"] === "true" ? true : undefined,
    sectionFreeText: q["sectionFreeText"]?.trim() || undefined,
    scSubmitted: q["scSubmitted"] === "true" ? true : undefined,
  };
}

/** Human-readable trail for the drill-down header. */
function sliceLabel(slice: ChartSlice): string[] {
  const parts: string[] = [];
  if (slice.month) {
    const by =
      slice.monthBy === "po"
        ? "PO"
        : slice.monthBy === "invoice"
          ? "Invoice"
          : slice.monthBy === "sc"
            ? "SC submitted"
            : "Job start";
    parts.push(`${by} ${slice.month}`);
  }
  if (slice.jobType) parts.push(slice.jobType);
  if (slice.plant) parts.push(slice.plant);
  if (slice.srfStatus)
    parts.push(
      {
        submitted: "Submitted",
        pendingSubmission: "Pending Submission",
        ongoing: "Ongoing Job",
        notStarted: "Not Started",
      }[slice.srfStatus],
    );
  if (slice.cwc)
    parts.push(
      slice.cwc === "yes"
        ? "Completed · CWC approved"
        : "Completed · CWC pending",
    );
  if (slice.sc)
    parts.push(
      slice.sc === "completed"
        ? "Complete · SC submitted"
        : "Complete · SC not yet submitted",
    );
  if (slice.payment)
    parts.push(
      {
        received: "SC in · payment received",
        sent: "SC in · sent for payment",
        pending: "SC in · payment pending",
      }[slice.payment],
    );
  if (slice.srfType) parts.push(slice.srfType);
  if (slice.submitted) parts.push("Claim submitted");
  if (slice.sectionFreeText) parts.push(`Section ${slice.sectionFreeText}`);
  if (slice.scSubmitted) parts.push("SC submitted");
  return parts;
}

/**
 * The rows behind one KPI card, for the dashboard's drill-down table.
 *
 * Takes the same four filters as the summary itself and applies the same
 * `filterRows`, so the drill-down always reflects whatever the dashboard was
 * filtered to when the card was clicked.
 *
 * Rows come back as whole contract records — the drill-down renders them with
 * the SRF List table, which expects that shape — plus `parentCtrNumber`,
 * resolved here rather than by a join because the parent may itself be one of
 * the rows already loaded.
 */
router.get(
  "/dashboard/commercial-summary/srfs",
  async (req, res): Promise<void> => {
    const q = req.query as Record<string, string>;
    const { bucket, contractId, sectionName, fromDate, toDate, activeOnly } = q;

    const def = SRF_BUCKETS[bucket as SrfBucketKey];
    if (!def) {
      res.status(400).json({ error: `Unknown dashboard bucket "${bucket}"` });
      return;
    }

    // A chart slice narrows the bucket further. Charts that answer no KPI
    // card send bucket "srfReceived", whose predicate matches everything, so
    // the slice alone decides.
    const slice = sliceFromQuery(q);

    const allRows = await db.select().from(contractsTable);
    const rows = filterRows(
      allRows,
      contractId,
      sectionName,
      fromDate,
      toDate,
      activeOnly,
    ).filter((r) => def.matches(r) && matchesSlice(r, slice));

    const byId = new Map(allRows.map((r) => [r.id, r]));
    const withParent = rows.map((r) => ({
      ...r,
      // In practice never null now that filterRows drops master contracts,
      // which are the only rows without a parent — kept defensive so a row
      // whose parent has since been deleted still renders.
      parentCtrNumber:
        r.parentContractId != null
          ? (byId.get(r.parentContractId)?.ctrNumber ?? null)
          : null,
      parentContractName:
        r.parentContractId != null
          ? (byId.get(r.parentContractId)?.description ?? null)
          : null,
    }));

    // Grouped by contract, then in the order the SRF list itself sorts by, so
    // a drill-down of several hundred rows reads as a contract at a time.
    withParent.sort(
      (a, b) =>
        (a.parentCtrNumber ?? "").localeCompare(b.parentCtrNumber ?? "") ||
        (a.srfReference ?? "").localeCompare(b.srfReference ?? ""),
    );

    // The header reads as a trail: the card, then whatever the chart narrowed
    // it to. A slice-only drill-down drops the "SRF Received" prefix, which
    // would otherwise claim the card was clicked when a bar was.
    const sliceParts = sliceLabel(slice);
    const label =
      sliceParts.length === 0
        ? def.label
        : bucket === "srfReceived"
          ? sliceParts.join(" · ")
          : [def.label, ...sliceParts].join(" · ");

    res.json({ bucket, label, count: withParent.length, rows: withParent });
  },
);

router.get("/dashboard/commercial-summary", async (req, res): Promise<void> => {
  const allRows = await withSupportProfitability(await db.select().from(contractsTable));
  const { contractId, sectionName, fromDate, toDate, activeOnly } = req.query as Record<
    string,
    string
  >;
  const rows = filterRows(allRows, contractId, sectionName, fromDate, toDate, activeOnly);

  // Latest end date among the filtered rows — drives how far forward
  // the Contract Forecast vs Actual panel projects, instead of a fixed
  // number of months.
  const latestContractEndDate = rows.reduce<string | null>((max, r) => {
    if (!r.dateEnd) return max;
    if (!max || r.dateEnd > max) return r.dateEnd;
    return max;
  }, null);

  // ── KPI row ──
  let poReceived = 0,
    onGoingJob = 0,
    completedJob = 0,
    pendingToSc = 0;
  let pendingPayment = 0;
  let sentForPayment = 0,
    paid = 0;
  let totalPoAmount = 0,
    totalInvoiceAmount = 0,
    srfSubmittedAmount = 0,
    pendingToScAmount = 0,
    pendingPaymentAmount = 0,
    paidAmount = 0;
  // ── Donuts ──
  let srfSubmitted = 0,
    srfPendingSubmission = 0,
    srfOngoing = 0,
    srfNotStarted = 0;
  let cwcYes = 0,
    cwcPending = 0;
  let scCompleted = 0,
    scPending = 0;
  let payReceived = 0,
    paySent = 0,
    payPending = 0;
  // ── Monthly series ──
  /**
   * PO value per Section — the free-text one, not the Sub-CTR.
   *
   * `deptAmounts` below keys off `section`, which is the Sub-CTR registry
   * pick; this keys off `sectionFreeText`, the descriptive Section the
   * business types in. They are two fields and two questions, so they get two
   * aggregates rather than one that quietly answers whichever the reader
   * assumed. Blanks are left out: an SRF with no Section is not a Section.
   */
  const sectionPo: Record<string, number> = {};
  /**
   * Utilisation By Section — the same free-text Section as `sectionPo`, and
   * the same blank rule. Counted through SRF_BUCKETS so each bar opens exactly
   * the rows the On-Going Job and Pending to SC cards would, narrowed to that
   * Section.
   */
  const sectionUtil: Record<
    string,
    { ongoing: number; pendingSc: number; pendingScAmount: number }
  > = {};
  /**
   * The same Sections by month, for the tab's monthly chart. Both series sit
   * on the job start month — the key every other monthly panel here uses:
   * PO value, and SC value (the invoice amount of those SRFs whose Service
   * Confirmation has been submitted).
   */
  const sectionMonthly: Record<
    string,
    { po: Record<string, number>; sc: Record<string, number> }
  > = {};
  const sectionMonth = (m: string) => (sectionMonthly[m] ??= { po: {}, sc: {} });
  const jobTypeMonthly: Record<string, Record<string, number>> = {};
  /** The same months, split by job classification instead of by job type. */
  const srfTypeMonthly: Record<string, Record<string, number>> = {};
  /**
   * PO Received vs Claim Submission, both counted on the SRF's START month —
   * `dateStart`, falling back to `createdAt`, the same key every other
   * monthly panel here uses.
   *
   * The month is the job's, not the paperwork's: an SRF starting in August
   * scores against August whether its PO was raised in July and its claim
   * submitted in October. That is what makes this panel comparable with SRF
   * Based on Job Type and Contract Net Transaction beside it — one month
   * label, one set of records, across the whole dashboard.
   *
   * The submission count stays a SUBSET of the PO count: it asks "of the POs
   * against jobs starting this month, how many have had their claim
   * submitted", so the blue bar can never overtake the teal one.
   *
   * Membership is `SRF_BUCKETS.poReceived` (a PO number and a PO value), the
   * same predicate as the PO Received KPI card — not the presence of a PO
   * date, which was only ever the test because the date was also the month
   * key. Every row has a start month, so the bars now sum to that card.
   */
  // `scCount` follows the same rule as `submissionCount`: of the POs against
  // jobs starting this month, how many have had their Service Confirmation
  // submitted (an SC date), whenever that happened.
  const poVsClaimMonthly: Record<
    string,
    { poCount: number; submissionCount: number; scCount: number }
  > = {};
  /**
   * PO value against what was actually claimed back, month by month.
   *
   * `invoiceAmount` is every SRF's invoice figure, submitted or not — a
   * number keyed in while the invoice is still being prepared counts here.
   * `claimAmount` is the subset that has actually been submitted, which is
   * what the PO value should be compared against: the gap between the two
   * lines is the variance between what was ordered and what has been claimed
   * back, rather than what someone intends to claim.
   *
   * Both sit on the same month key as `poValue`, so the comparison is between
   * like and like within a month.
   */
  const netTransactionMonthly: Record<
    string,
    { poValue: number; invoiceAmount: number; claimAmount: number }
  > = {};
  /**
   * Cost, revenue and the margin between them, on the same month key as
   * netTransactionMonthly — so the chart under Contract Forecast vs Actual
   * lines up month for month with the two above it.
   *
   * Margin is derived at the end from the summed profit over the summed
   * revenue, never averaged from the per-SRF margins: a month holding one
   * RM 500k job at 5% and one RM 5k job at 60% is a 5%-ish month, not a 32%
   * one.
   */
  const costMarginMonthly: Record<
    string,
    { cost: number; revenue: number; profit: number }
  > = {};
  // ── Department breakdown ──
  const deptAmounts: Record<string, { claimed: number; planned: number }> = {};
  // ── Plant breakdown ──
  const plantCounts: Record<string, number> = {};
  const plantJobType: Record<string, Record<string, number>> = {};
  const plantMonthlyJobType: Record<
    string,
    Record<string, Record<string, number>>
  > = {};

  /**
   * Has this SRF's claim actually been submitted?
   *
   * One definition, used by both the PO-vs-Claim submission count and the
   * claim-amount line on Contract Net Transaction, so the two panels can
   * never disagree about which claims count.
   *
   * An invoice date is the evidence a claim went out, and on this data it
   * separates the two groups exactly: every SRF marked "Invoiced" or
   * "Complete" carries one, and every Cancelled/blank one does not.
   *
   * Deliberately NOT gated on `invoiceStatus`. That column is left at its
   * "Draft" default on the overwhelming majority of real records — including
   * ones already marked srfSubmission = "Complete" with a real invoice date
   * and amount — so treating "Draft" as unsubmitted would report almost every
   * claim as outstanding. `srfSubmission` is the maintained signal here, and
   * Cancelled is excluded through it so a cancelled SRF that later acquires a
   * date cannot creep in.
   */
  const claimSubmitted = (r: (typeof rows)[number]) =>
    str(r.invoiceDate) && r.srfSubmission !== "Cancelled";

  for (const r of rows) {
    const { invoiceAmount, totalCost, profit, profitRevenue } = computeProfit(r);
    const poValue = toNum(r.poValue);
    totalPoAmount += poValue;
    totalInvoiceAmount += invoiceAmount;
    // Total SRF Submitted Value: the invoice figure of SRFs whose SRF
    // Submission is "Complete" — the same rule as the SRF Status donut's
    // Submitted slice below, so the card and that slice count the same SRFs.
    if (r.srfSubmission === "Complete") srfSubmittedAmount += invoiceAmount;

    // Counted through SRF_BUCKETS above, which is also what the drill-down
    // endpoint filters by — the card and the table it opens cannot disagree.
    if (SRF_BUCKETS.poReceived.matches(r)) poReceived++;
    if (SRF_BUCKETS.completedJob.matches(r)) completedJob++;
    if (SRF_BUCKETS.onGoingJob.matches(r)) onGoingJob++;

    const ps = (r.paymentStatus || "").trim();
    const hasSc = str(r.scSubmissionDate);

    if (SRF_BUCKETS.pendingToSc.matches(r)) {
      pendingToSc++;
      pendingToScAmount += invoiceAmount;
    } else if (SRF_BUCKETS.pendingPayment.matches(r)) {
      pendingPayment++;
      pendingPaymentAmount += invoiceAmount;
    }

    if (SRF_BUCKETS.sentForPayment.matches(r)) sentForPayment++;
    if (SRF_BUCKETS.paid.matches(r)) {
      paid++;
      // Invoiced amount, not PO value: what was actually billed and settled.
      // The same figure the three amounts above it are built from, so the row
      // of cards adds up rather than mixing two measures of the same SRF.
      paidAmount += invoiceAmount;
    }

    // SRF Status donut: Submitted / Pending Submission / Ongoing Job
    // Same rule as the SRF Closure chart on each contract's Analysis tab —
    // SRF Submission Status = "Complete" is what determines completion.
    if (r.srfSubmission === "Complete") srfSubmitted++;
    else if (!isJobCompleted(r)) {
      // Work not yet finished splits two ways: running, or not begun. Before
      // this an SRF dated to start next month showed as Ongoing Job, which
      // is the one thing it certainly is not.
      if (hasStarted(r)) srfOngoing++;
      else srfNotStarted++;
    } else srfPendingSubmission++;

    // CWC Submission donut — completed jobs only.
    //
    // A CWC certifies work that has been done, so an SRF still running has
    // nothing to certify yet and counting it as CWC Pending inflates a
    // backlog nobody can act on. Same narrowing as the SC donut below.
    // isJobCompleted is the shared rule (Job Completed = Yes, or Submission
    // Status = Complete); on the live data those two agree exactly.
    if (isJobCompleted(r)) {
      if (r.cwcApproval === "Yes" || r.cwcApproval === "Approved") cwcYes++;
      else cwcPending++;
    }

    // SC Submission donut — Complete submissions, with the same pending
    // population as the Pending to SC KPI.
    if (isAwaitingSc(r)) scPending++;
    if (r.srfSubmission === "Complete") {
      if (hasSc) scCompleted++;

      // Payment Status donut — the SC donut's "Completed" slice, one stage
      // further on: of the work whose Service Confirmation is in, how much has
      // been paid. An SRF still waiting on its SC is not owed anything yet, so
      // it belongs to the donut beside this one, not to this one's Pending.
      // Through paymentStateOf, so the three slices and the drill-down that
      // opens each of them are one rule rather than two.
      if (hasSc) {
        const pay = paymentStateOf(r);
        if (pay === "received") payReceived++;
        else if (pay === "sent") paySent++;
        else payPending++;
      }
    }

    // Monthly job-type stacked series, keyed off dateStart (falls back to createdAt)
    const monthKey = (
      r.dateStart ||
      r.createdAt.toISOString().split("T")[0] ||
      ""
    ).substring(0, 7);
    if (monthKey) {
      const jt = r.jobType?.trim() || "Unspecified";
      if (!jobTypeMonthly[monthKey]) jobTypeMonthly[monthKey] = {};
      jobTypeMonthly[monthKey][jt] = (jobTypeMonthly[monthKey][jt] || 0) + 1;

      const st = srfTypeOf(r);
      if (!srfTypeMonthly[monthKey]) srfTypeMonthly[monthKey] = {};
      srfTypeMonthly[monthKey][st] = (srfTypeMonthly[monthKey][st] || 0) + 1;

      if (!netTransactionMonthly[monthKey])
        netTransactionMonthly[monthKey] = {
          poValue: 0,
          invoiceAmount: 0,
          claimAmount: 0,
        };
      netTransactionMonthly[monthKey].poValue += poValue;
      netTransactionMonthly[monthKey].invoiceAmount += invoiceAmount;
      if (claimSubmitted(r))
        netTransactionMonthly[monthKey].claimAmount += invoiceAmount;

      if (!costMarginMonthly[monthKey])
        costMarginMonthly[monthKey] = { cost: 0, revenue: 0, profit: 0 };
      costMarginMonthly[monthKey].cost += totalCost;
      costMarginMonthly[monthKey].revenue += profitRevenue;
      costMarginMonthly[monthKey].profit += profit;
    }
    if (monthKey && SRF_BUCKETS.poReceived.matches(r)) {
      if (!poVsClaimMonthly[monthKey])
        poVsClaimMonthly[monthKey] = { poCount: 0, submissionCount: 0, scCount: 0 };
      poVsClaimMonthly[monthKey].poCount++;
      // Whenever it happened — neither the claim's own date nor the PO's is
      // read here, only whether the claim went out at all.
      if (claimSubmitted(r)) poVsClaimMonthly[monthKey].submissionCount++;
      if (str(r.scSubmissionDate)) poVsClaimMonthly[monthKey].scCount++;
    }

    // Department (section) breakdown — "planned" is the real PO value allocated
    // to that section, "claimed" is the real invoiced amount, both actuals.
    const section = r.section?.trim() || "Unspecified";
    if (!deptAmounts[section])
      deptAmounts[section] = { claimed: 0, planned: 0 };
    deptAmounts[section].claimed += invoiceAmount;
    deptAmounts[section].planned += poValue;

    const sectionName = r.sectionFreeText?.trim();
    if (sectionName) {
      sectionPo[sectionName] = (sectionPo[sectionName] || 0) + poValue;
      const u = (sectionUtil[sectionName] ??= { ongoing: 0, pendingSc: 0, pendingScAmount: 0 });
      if (SRF_BUCKETS.onGoingJob.matches(r)) u.ongoing++;
      if (SRF_BUCKETS.pendingToSc.matches(r)) {
        u.pendingSc++;
        // The invoice figure, as the Pending to SC card's amount is.
        u.pendingScAmount += invoiceAmount;
      }
      const startMonth = (
        r.dateStart ||
        r.createdAt?.toISOString().split("T")[0] ||
        ""
      ).substring(0, 7);
      if (/^\d{4}-\d{2}$/.test(startMonth) && poValue) {
        const po = sectionMonth(startMonth).po;
        po[sectionName] = (po[sectionName] || 0) + poValue;
      }
      // SC value sits on the same start month as PO value, so the two bars in
      // a month are the same SRFs: what was ordered, and how much of it has
      // had its Service Confirmation submitted (whenever that happened).
      if (/^\d{4}-\d{2}$/.test(startMonth) && str(r.scSubmissionDate) && invoiceAmount) {
        const sc = sectionMonth(startMonth).sc;
        sc[sectionName] = (sc[sectionName] || 0) + invoiceAmount;
      }
    }

    // Plant breakdown
    const plant = r.plant?.trim() || "Unspecified";
    plantCounts[plant] = (plantCounts[plant] || 0) + 1;
    const jt = r.jobType?.trim() || "Unspecified";
    if (!plantJobType[plant]) plantJobType[plant] = {};
    plantJobType[plant][jt] = (plantJobType[plant][jt] || 0) + poValue;
    if (monthKey) {
      if (!plantMonthlyJobType[plant]) plantMonthlyJobType[plant] = {};
      if (!plantMonthlyJobType[plant][monthKey])
        plantMonthlyJobType[plant][monthKey] = {};
      plantMonthlyJobType[plant][monthKey][jt] =
        (plantMonthlyJobType[plant][monthKey][jt] || 0) + 1;
    }
  }

  const topPlants = Object.entries(plantCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([plant]) => plant);

  res.json({
    kpis: {
      srfReceived: rows.length,
      poReceived,
      onGoingJob,
      completedJob,
      pendingToSc,
      pendingPayment,
      sentForPayment,
      paid,
      totalPoAmount: +totalPoAmount.toFixed(2),
      totalInvoiceAmount: +totalInvoiceAmount.toFixed(2),
      srfSubmittedAmount: +srfSubmittedAmount.toFixed(2),
      pendingToScAmount: +pendingToScAmount.toFixed(2),
      pendingPaymentAmount: +pendingPaymentAmount.toFixed(2),
      paidAmount: +paidAmount.toFixed(2),
    },
    srfStatusDonut: [
      { name: "Submitted", value: srfSubmitted },
      { name: "Pending Submission", value: srfPendingSubmission },
      { name: "Ongoing Job", value: srfOngoing },
      { name: "Not Started", value: srfNotStarted },
    ],
    cwcStatusDonut: [
      { name: "Yes", value: cwcYes },
      { name: "Pending Submission", value: cwcPending },
    ],
    scStatusDonut: [
      { name: "Completed", value: scCompleted },
      { name: "Pending", value: scPending },
    ],
    paymentStatusDonut: [
      { name: "Received Payment", value: payReceived },
      { name: "Sent for Payment", value: paySent },
      { name: "Pending", value: payPending },
    ],
    jobTypeMonthly: Object.entries(jobTypeMonthly)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, byType]) => ({ month, ...byType })),
    srfTypeMonthly: Object.entries(srfTypeMonthly)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, byType]) => ({ month, ...byType })),
    /** The stack order for the series above, so the client need not repeat it. */
    srfTypes: [...SRF_TYPES],
    poVsClaimMonthly: Object.entries(poVsClaimMonthly)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, d]) => ({
        month,
        poCount: d.poCount,
        submissionCount: d.submissionCount,
        scCount: d.scCount,
      })),
    netTransactionMonthly: Object.entries(netTransactionMonthly)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, d]) => ({
        month,
        poValue: +d.poValue.toFixed(2),
        invoiceAmount: +d.invoiceAmount.toFixed(2),
        claimAmount: +d.claimAmount.toFixed(2),
      })),
    costMarginMonthly: Object.entries(costMarginMonthly)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, d]) => ({
        month,
        cost: +d.cost.toFixed(2),
        revenue: +d.revenue.toFixed(2),
        profit: +d.profit.toFixed(2),
        // Whole percent, so it can share a readable right-hand axis with
        // two money series on the left.
        margin: d.revenue > 0 ? +((d.profit / d.revenue) * 100).toFixed(1) : 0,
      })),
    latestContractEndDate,
    sectionPoAmounts: Object.entries(sectionPo)
      .map(([section, po]) => ({ section, po: +po.toFixed(2) }))
      .sort((a, b) => b.po - a.po),
    // Every Section that has an SRF, including ones with no PO value yet —
    // the Ongoing and Pending SC charts need those too.
    sectionUtilisation: Object.entries(sectionUtil)
      .map(([section, u]) => ({
        section,
        ongoing: u.ongoing,
        pendingSc: u.pendingSc,
        pendingScAmount: +u.pendingScAmount.toFixed(2),
        po: +(sectionPo[section] ?? 0).toFixed(2),
      }))
      .sort((a, b) => a.section.localeCompare(b.section)),
    sectionMonthly: Object.entries(sectionMonthly)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, m]) => ({
        month,
        po: Object.fromEntries(
          Object.entries(m.po).map(([k, v]) => [k, +v.toFixed(2)]),
        ),
        sc: Object.fromEntries(
          Object.entries(m.sc).map(([k, v]) => [k, +v.toFixed(2)]),
        ),
      })),
    departmentAmounts: {
      mtce: Object.entries(deptAmounts)
        .filter(([section]) => MTCE_SECTIONS.has(section))
        .map(([section, d]) => ({
          section,
          claimed: +d.claimed.toFixed(2),
          planned: +d.planned.toFixed(2),
        }))
        .sort((a, b) => b.planned - a.planned),
      nonMtce: Object.entries(deptAmounts)
        .filter(([section]) => !MTCE_SECTIONS.has(section))
        .map(([section, d]) => ({
          section,
          claimed: +d.claimed.toFixed(2),
          planned: +d.planned.toFixed(2),
        }))
        .sort((a, b) => b.planned - a.planned),
    },
    plants: topPlants.map((plant) => ({
      plant,
      jobTypeAmount: Object.entries(plantJobType[plant] || {}).map(
        ([jobType, amount]) => ({ jobType, amount: +amount.toFixed(2) }),
      ),
      monthlyByJobType: Object.entries(plantMonthlyJobType[plant] || {})
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, byType]) => ({ month, ...byType })),
      poReceived: plantCounts[plant],
    })),
  });
});

export default router;
