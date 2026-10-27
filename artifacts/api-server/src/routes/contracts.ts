import { withMcsInvoicePeriods } from "../lib/mcsInvoicePeriods";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  eq,
  ilike,
  and,
  or,
  sql,
  desc,
  isNotNull,
  isNull,
  ne,
  inArray,
} from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import {
  db,
  contractsTable,
  activityLogTable,
  srfManpowerTable,
  manpowerProposalsTable,
  mcsSheets,
  timesheetEntries,
} from "@workspace/db";
import {
  CreateContractBody,
  UpdateContractBody,
  GetContractParams,
  UpdateContractParams,
  DeleteContractParams,
  ListContractsQueryParams,
  ListContractsResponse,
  GetContractResponse,
  UpdateContractResponse,
} from "@workspace/api-zod";
import {
  requireContractSuperAdmin,
  canAdministerContracts,
  hasModuleAccess,
} from "../middlewares/auth";
import { startRevision } from "../lib/documentRevisions";
import {
  broadcastContractUpdate,
  broadcastChildrenChanged,
  isLockedByOther,
} from "../realtime";
import { isPaid } from "./dashboard";
import { supportServicesInvoiceLines } from "./supportServicesClaims";
import {
  usesMcsStage,
  isMcsFinalised,
  MCS_APPROVED,
  sorTypeOf,
} from "../lib/mcsStage";
import { claimTotal } from "@workspace/db/mcs-claims";
import {
  isJobCompleted,
  hasStarted,
  isWithinJobPeriod,
} from "../lib/srfRules";

import { loadSupportServicesProfitability } from "../lib/supportServicesProfitability";

const router: IRouter = Router();

function toNum(v: unknown): number {
  if (v === null || v === undefined || v === "") return 0;
  return Number(v) || 0;
}

function toNumOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Today in Malaysian local time, as YYYY-MM-DD.
 *
 * `todayStr()` above is UTC, which is eight hours behind: an SRF closed
 * before 8am local would be dated the previous day, and the Weekly Contract
 * Progress Update — which reads closure dates in Asia/Kuala_Lumpur — would
 * report it in the wrong week. Only the closure date uses this; the other
 * auto-filled dates keep the UTC behaviour they were written with.
 */
function todayStrKL(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// Add `days` calendar days to a YYYY-MM-DD date string; returns YYYY-MM-DD or null.
function addDaysStr(dateStr: string, days: number): string | null {
  const d = new Date(dateStr + "T00:00:00Z");
  if (isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function baseFields(row: typeof contractsTable.$inferSelect) {
  const cost = toNum(row.cost);
  const miscCost = toNum(row.miscCost);
  const totalCost = cost > 0 ? +(cost * (1 + miscCost)).toFixed(2) : null;
  const invoiceAmount = toNumOrNull(row.invoiceAmount);
  const profit =
    totalCost !== null && invoiceAmount !== null
      ? +(invoiceAmount - totalCost).toFixed(2)
      : null;
  const margin =
    profit !== null && invoiceAmount !== null && invoiceAmount > 0
      ? +(profit / invoiceAmount).toFixed(6)
      : null;

  return {
    ...row,
    mcsApproved: row.mcsDocStatus === "Approved",
    invoiceApproved: row.invoiceStatus === "Approved",
    quotationValue: toNumOrNull(row.quotationValue),
    mcsClaimValue: toNumOrNull(row.mcsClaimValue),
    initialPoValue: toNumOrNull(row.initialPoValue),
    poValue: toNumOrNull(row.poValue),
    invoiceAmount,
    approvedInvoiceAmount: toNumOrNull(row.approvedInvoiceAmount),
    cost: toNumOrNull(row.cost),
    miscCost: toNumOrNull(row.miscCost),
    acv: toNumOrNull(row.acv),
    // Every `numeric` column has to be listed here. pg hands numerics back
    // as strings to keep their precision, and the response schemas type
    // them as `number` — so a numeric left out of this list does not just
    // arrive as the wrong type, it fails ListContractsResponse.parse() and
    // takes the whole response down with it. That is what emptied one
    // contract's SRF list: actualPoAmount was set on two of its children,
    // and those two strings threw for all 47.
    actualPoAmount: toNumOrNull(row.actualPoAmount),
    totalCost,
    profit,
    margin,
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : row.createdAt,
    updatedAt:
      row.updatedAt instanceof Date
        ? row.updatedAt.toISOString()
        : row.updatedAt,
  };
}

async function computeRows(rows: (typeof contractsTable.$inferSelect)[]) {
  const financials = await loadSupportServicesProfitability(rows);
  return rows.map((row) => {
    const base = baseFields(row);
    const support = financials.get(row.id);
    return support
      ? {
          ...base,
          totalCost: support.totalCost,
          profit: support.profit,
          margin: support.margin,
          supportServicesFinancials: support,
        }
      : { ...base, supportServicesFinancials: null };
  });
}
async function computeFields(row: typeof contractsTable.$inferSelect) {
  return (await computeRows([row]))[0];
}

async function logActivity(entry: {
  entityType: string;
  entityId: number | null;
  entityLabel: string | null;
  action: string;
  summary: string | null;
}): Promise<void> {
  try {
    await db.insert(activityLogTable).values(entry);
  } catch {
    // activity logging must never break the primary operation
  }
}

function labelOf(row: typeof contractsTable.$inferSelect): string {
  return row.ctrNumber || row.quotationNo || `#${row.id}`;
}

router.get("/contracts", async (req, res): Promise<void> => {
  const qp = ListContractsQueryParams.safeParse(req.query);
  const { paymentStatus, type, section, search } = qp.success
    ? qp.data
    : {
        paymentStatus: undefined,
        type: undefined,
        section: undefined,
        search: undefined,
      };

  // Check if production has any records with parent_contract_id set (dev mode).
  // If not, we group by ctr_number so each CTR becomes a "parent".
  const [parentCheck] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(contractsTable)
    .where(isNotNull(contractsTable.parentContractId));

  const hasHierarchy = (parentCheck?.count ?? 0) > 0;

  const conditions: any[] = [];
  if (hasHierarchy) {
    conditions.push(sql`${contractsTable.parentContractId} IS NULL`);
  }
  if (paymentStatus)
    conditions.push(eq(contractsTable.paymentStatus, paymentStatus));
  if (type) conditions.push(eq(contractsTable.type, type));
  if (section) conditions.push(eq(contractsTable.section, section));
  if (search) {
    conditions.push(
      sql`(${ilike(contractsTable.quotationNo, `%${search}%`)}
        OR ${ilike(contractsTable.description, `%${search}%`)}
        OR ${ilike(contractsTable.srfReference, `%${search}%`)}
        OR ${ilike(contractsTable.invoiceNo, `%${search}%`)}
        OR ${ilike(contractsTable.requester, `%${search}%`)}
        OR ${ilike(contractsTable.client, `%${search}%`)})`,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db
    .select()
    .from(contractsTable)
    .where(whereClause)
    .orderBy(desc(contractsTable.ctrNumber));

  // Sum each parent's children's PO/Invoice/Profit so the Contracts List
  // cards show real totals instead of the parent's own (naturally empty)
  // fields — PO/Invoice/Profit live on the child SRFs, not the parent row.
  const parentIds = hasHierarchy
    ? rows.filter((r) => !r.parentContractId).map((r) => r.id)
    : [];
  const childTotals = new Map<
    number,
    {
      poValue: number;
      invoiceAmount: number;
      paidAmount: number;
      profit: number;
      profitRevenue: number;
      received: number;
      closed: number;
      paid: number;
      yetToStart: number;
      ongoing: number;
      pendingToClose: number;
      pendingToSc: number;
    }
  >();
  if (parentIds.length > 0) {
    const children = await db
      .select()
      .from(contractsTable)
      .where(inArray(contractsTable.parentContractId, parentIds));
    const computedChildren = await computeRows(children);
    for (const [index, child] of children.entries()) {
      if (!child.parentContractId || child.cancelled) continue; // cancelled SRFs excluded from totals, same rule as everywhere else
      const computed = computedChildren[index];
      const entry = childTotals.get(child.parentContractId) ?? {
        poValue: 0,
        invoiceAmount: 0,
        paidAmount: 0,
        profit: 0,
        profitRevenue: 0,
        received: 0,
        closed: 0,
        paid: 0,
        yetToStart: 0,
        ongoing: 0,
        pendingToClose: 0,
        pendingToSc: 0,
      };
      entry.poValue += computed.poValue ?? 0;
      entry.invoiceAmount += computed.invoiceAmount ?? 0;
      entry.profit += computed.profit ?? 0;
      entry.profitRevenue +=
        computed.supportServicesFinancials
          ? computed.supportServicesFinancials.totalCost + computed.supportServicesFinancials.profit
          : computed.invoiceAmount ?? 0;
      entry.received += 1;
      // Same rule used everywhere else for "is this SRF actually done" — see srf-stages.ts's isFullyComplete.
      const isClosed = child.srfSubmission === "Complete";
      if (isClosed) entry.closed += 1;
      // Complete submission closes an SRF even when its job dates still
      // include today. Only open SRFs within their job window are ongoing.
      // Cancelled SRFs were already skipped above.
      if (!isClosed && isWithinJobPeriod(child)) entry.ongoing += 1;
      // Same paid rule as the Commercial Summary Dashboard, so the card and
      // the dashboard agree on legacy "Paid" rows as well as "Received Payment".
      // Same rule as the dashboard's "Not Started" slice: still open, job not
      // done, and the start date is in the future.
      if (!isClosed && !isJobCompleted(child) && !hasStarted(child))
        entry.yetToStart += 1;
      if (isPaid(child)) {
        entry.paid += 1;
        entry.paidAmount += computed.invoiceAmount ?? 0;
      }
      // Waiting on nothing but paperwork: the field work is signed off and
      // the SRF still isn't closed, so every remaining step (SC, invoice,
      // payment, submission) is office-side. This can overlap `ongoing`
      // when the SRF is still within its job window.
      if (child.jobCompleted === "Yes" && !isClosed) entry.pendingToClose += 1;
      // Pending to SC = the SRF has been submitted and the service
      // confirmation date still hasn't been keyed in. Both halves matter:
      // this used to count every SRF with no SC date, which swept in the
      // ones that hadn't been submitted yet and so weren't waiting on the
      // SC at all — they're waiting on their own submission.
      //
      // "Submitted" is srfSubmission === "Complete", the app's one
      // authoritative signal for it (see isFullyComplete in
      // lib/srf-stages.ts), and the absent half is read off the SC *date*
      // rather than scStatus, which is only auto-derived when an SRF is
      // saved through the form and so is null or stale on imported rows.
      // Same rule as the SRF list's own Pending SC card.
      if (
        child.srfSubmission === "Complete" &&
        !child.scSubmissionDate?.trim()
      )
        entry.pendingToSc += 1;
      childTotals.set(child.parentContractId, entry);
    }
  }
  async function withChildTotals(row: typeof contractsTable.$inferSelect) {
    const computed = await computeFields(row);
    if (row.parentContractId) return computed; // only parents get aggregated totals
    const totals = childTotals.get(row.id);
    if (!totals)
      return {
        ...computed,
        allSrfsClosed: false,
        srfReceived: 0,
        srfClosed: 0,
        srfPaid: 0,
        srfYetToStart: 0,
        srfOngoing: 0,
        srfPendingToClose: 0,
        srfPendingToSc: 0,
      };
    const margin =
      totals.profitRevenue > 0 ? totals.profit / totals.profitRevenue : null;
    const allSrfsClosed =
      totals.received > 0 && totals.closed === totals.received;
    return {
      ...computed,
      poValue: totals.poValue,
      invoiceAmount: totals.invoiceAmount,
      paidAmount: totals.paidAmount,
      profit: totals.profit,
      margin,
      allSrfsClosed,
      srfReceived: totals.received,
      srfClosed: totals.closed,
      srfPaid: totals.paid,
      srfYetToStart: totals.yetToStart,
      srfOngoing: totals.ongoing,
      srfPendingToClose: totals.pendingToClose,
      srfPendingToSc: totals.pendingToSc,
    };
  }

  if (!hasHierarchy) {
    // Production mode: de-duplicate by ctr_number, keep the first record per CTR.
    const seen = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      const key = r.ctrNumber || `id-${r.id}`;
      if (!seen.has(key)) seen.set(key, r);
    }
    res.json(
      ListContractsResponse.parse(await computeRows([...seen.values()])),
    );
    return;
  }

  res.json(ListContractsResponse.parse(await Promise.all(rows.map(withChildTotals))));
});

// All SRF child records across every parent contract (for the workflow board)
router.get("/contracts/srfs", async (_req, res): Promise<void> => {
  // Check if production uses hierarchy or flat model.
  const [parentCheck] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(contractsTable)
    .where(isNotNull(contractsTable.parentContractId));

  const hasHierarchy = (parentCheck?.count ?? 0) > 0;

  if (hasHierarchy) {
    const rows = await db
      .select()
      .from(contractsTable)
      .where(isNotNull(contractsTable.parentContractId))
      .orderBy(desc(contractsTable.updatedAt));
    res.json(await computeRows(rows));
    return;
  }

  // Production flat model: every record is an SRF, there are no parent records.
  // Return all records that have a ctr_number (most do).
  const rows = await db
    .select()
    .from(contractsTable)
    .where(sql`${contractsTable.ctrNumber} IS NOT NULL`)
    .orderBy(desc(contractsTable.updatedAt));
  res.json(await computeRows(rows));
});

// Global search used to live here, contracts-only. It now spans every
// module the caller has access to and lives in routes/search.ts.

router.get("/contracts/:id/children", async (req, res): Promise<void> => {
  const params = GetContractParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  // Detect whether the database uses the hierarchy model (dev) or flat model (production).
  const [parentCheck] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(contractsTable)
    .where(isNotNull(contractsTable.parentContractId));

  const hasHierarchy = (parentCheck?.count ?? 0) > 0;

  let rows: (typeof contractsTable.$inferSelect)[];

  if (hasHierarchy) {
    // Dev hierarchy model: children via parentContractId.
    rows = await db
      .select()
      .from(contractsTable)
      .where(eq(contractsTable.parentContractId, params.data.id))
      .orderBy(contractsTable.createdAt);
  } else {
    // Production flat model: get the parent record, then find children by ctr_number.
    const [parent] = await db
      .select()
      .from(contractsTable)
      .where(eq(contractsTable.id, params.data.id));

    if (!parent) {
      res.status(404).json({ error: "Record not found" });
      return;
    }

    if (parent.ctrNumber) {
      rows = await db
        .select()
        .from(contractsTable)
        .where(
          and(
            eq(contractsTable.ctrNumber, parent.ctrNumber),
            ne(contractsTable.id, parent.id),
          ),
        )
        .orderBy(contractsTable.createdAt);
    } else {
      rows = [];
    }
  }

  res.json(ListContractsResponse.parse(await computeRows(rows)));
});

/**
 * The fields an SRF does not own — it inherits them from its parent contract,
 * and the parent is the only place they can be edited.
 *
 * The CTR Code is the one the parent has registered against the Section the
 * SRF is tagged with. Plant and Client are simply the parent's own.
 *
 * An SRF's `ctrNumber` is not a value of its own — the client assigns one CTR
 * Code per section/department, and the SRF inherits whichever applies. The
 * form used to copy that code once, when the Section was picked, and never
 * again; so correcting a code on the parent (sections are edited by removing
 * and re-adding them) left every SRF already tagged with that section holding
 * the old code. Deriving it here on every write makes the parent the single
 * source of truth, and means a stale value posted by an out-of-date client
 * cannot win either.
 *
 * Returns null when there is nothing to derive from — no section chosen, or
 * the section is not one the parent has registered (a renamed or removed
 * one). Callers leave the stored value alone in that case rather than
 * blanking it: ctrNumber is required, and a rename should not wipe it.
 */
async function inheritedFromParent(
  parentContractId: number,
  section: string | null | undefined,
): Promise<{ ctrNumber?: string; plant?: string; client?: string }> {
  const [parent] = await db
    .select({
      sections: contractsTable.sectionsV2,
      plant: contractsTable.plant,
      client: contractsTable.client,
    })
    .from(contractsTable)
    .where(eq(contractsTable.id, parentContractId));
  if (!parent) return {};

  const out: { ctrNumber?: string; plant?: string; client?: string } = {};

  const matched = section
    ? (parent.sections ?? []).find((s) => s?.name === section)
    : undefined;
  const code = matched?.ctrCode?.trim();
  if (code) out.ctrNumber = code;

  // Plant and Client are shown as locked, read-only fields on an SRF ("Locked
  // — follows the parent contract's Plant"), so they are mirrored here too.
  // Only when the parent actually has a value: an empty parent field should
  // not wipe whatever a child already carries.
  if (parent.plant?.trim()) out.plant = parent.plant;
  if (parent.client?.trim()) out.client = parent.client;

  return out;
}

router.post("/contracts", async (req, res): Promise<void> => {
  if (!req.body.quotationNo) {
    req.body.quotationNo = "";
  }
  // Auto-continue the running number sequence for a brand new SRF (not a
  // partial claim, which sets its own decimal-suffixed number directly) —
  // whichever whole number is highest among this contract's existing SRFs, plus one.
  if (!req.body.runningNumber && req.body.parentContractId) {
    const siblings = await db
      .select({ runningNumber: contractsTable.runningNumber })
      .from(contractsTable)
      .where(
        eq(contractsTable.parentContractId, Number(req.body.parentContractId)),
      );
    let maxWhole = 0;
    for (const s of siblings) {
      if (!s.runningNumber) continue;
      const whole = parseInt(s.runningNumber.split(".")[0], 10);
      if (Number.isFinite(whole) && whole > maxWhole) maxWhole = whole;
    }
    req.body.runningNumber = String(maxWhole + 1);
  }
  // Set only by the SRF spreadsheet importer. Read before parsing, which
  // strips keys the spec doesn't declare.
  const imported = req.body.imported === true;
  const parsed = CreateContractBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const body = parsed.data as Record<string, unknown>;
  if (!imported) {
    body["mcsDocStatus"] = null;
    body["mcsApproved"] = false;
    body["invoiceStatus"] = "Draft";
    body["invoiceApproved"] = false;
    body["mcsRevision"] = 0;
    body["invoiceRevision"] = 0;
    body["invoiceRevisionHistory"] = [];
  }
  // An imported SRF under a Fixed SoR contract is a record of work already
  // invoiced, so the invoice in the sheet is taken as approved — the same
  // columns POST /invoice-approve sets — and shows in the SRF list straight
  // away instead of waiting on a Finalise/Approve nobody will ever do. Its
  // closure date follows the invoice date. Needs a number and an amount,
  // the same minimum Finalise asks for.
  if (imported && body["parentContractId"]) {
    const [parent] = await db
      .select({ sorType: contractsTable.sorType })
      .from(contractsTable)
      .where(eq(contractsTable.id, Number(body["parentContractId"])));
    if (
      parent?.sorType === "Fixed SoR" &&
      body["invoiceNo"] &&
      body["invoiceAmount"] != null
    ) {
      body["invoiceStatus"] = "Approved";
      body["approvedInvoiceAmount"] = body["invoiceAmount"];
      body["invoiceApproved"] = true;
      if (
        !["Signed", "Complete", "Cancelled"].includes(
          String(body["srfSubmission"] ?? "").trim(),
        )
      ) {
        body["srfSubmission"] = "Invoiced";
      }
      if (body["invoiceDate"]) body["srfClosureDate"] = body["invoiceDate"];
    }
  }
  // Misc cost runs at a standing 10% unless someone says otherwise. Applied
  // here as well as on the column so it holds on a database that has not had
  // the new default pushed yet, and so an SRF created by any route — the
  // form, the importer, a partial claim — is costed the same way. Only when
  // nothing was sent: a body that says 0 means 0, and a PATCH clearing the
  // field later is left alone.
  if (body["miscCost"] == null) body["miscCost"] = "0.1";
  if (body["parentContractId"]) {
    Object.assign(
      body,
      await inheritedFromParent(
        Number(body["parentContractId"]),
        body["section"] as string | null,
      ),
    );
  }
  const [row] = await db
    .insert(contractsTable)
    .values(body as any)
    .returning();
  const isSrf = !!row.parentContractId;
  if (isSrf && row.parentContractId) {
    await db
      .insert(srfManpowerTable)
      .values({
        contractId: row.parentContractId,
        srfId: row.id,
        workerName: "",
        position: "",
        hourlyRate: "0",
      })
      .onConflictDoNothing();
  }
  await logActivity({
    entityType: isSrf ? "srf" : "contract",
    entityId: row.id,
    entityLabel: labelOf(row),
    action: "created",
    summary: `${isSrf ? "SRF" : "Contract"} ${labelOf(row)} created${row.description ? ` — ${row.description}` : ""}`,
  });
  if (row.parentContractId) {
    broadcastChildrenChanged(
      row.parentContractId,
      req.user
        ? {
            id: req.user.id,
            firstName: req.user.firstName,
            lastName: req.user.lastName,
          }
        : null,
    );
  }
  res.status(201).json(GetContractResponse.parse(await computeFields(row)));
});

router.get("/contracts/:id/support-services-profitability", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) { res.status(400).json({ error: "Invalid SRF ID" }); return; }
  const [row] = await db.select().from(contractsTable).where(eq(contractsTable.id, id));
  if (!row) { res.status(404).json({ error: "Record not found" }); return; }
  const financials = (await loadSupportServicesProfitability([row])).get(row.id);
  if (!financials) { res.status(404).json({ error: "Profitability applies to Support Services SRFs only." }); return; }
  res.json(financials);
});

router.get("/contracts/:id", async (req, res): Promise<void> => {
  const params = GetContractParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [row] = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.id, params.data.id));
  if (!row) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  res.json(GetContractResponse.parse(await computeFields(row)));
});

router.patch("/contracts/:id", async (req, res): Promise<void> => {
  const params = UpdateContractParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateContractBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.id, params.data.id));
  if (!existing) {
    res.status(404).json({ error: "Record not found" });
    return;
  }

  const patch = { ...(parsed.data as Record<string, unknown>) };
  const isSuperAdmin = req.user ? canAdministerContracts(req.user) : false;
  // Amending submitted/approved fields is allowed for anyone with contract
  // management access, not just super admins — only Discard All (a
  // separate, irreversible bulk action, see the discard route below) stays
  // exclusively super admin.
  const canAmend = req.user
    ? hasModuleAccess(req.user, "contract_management")
    : false;

  if (!isSuperAdmin && req.user) {
    const lockedBy = isLockedByOther(existing.id, req.user.id);
    if (lockedBy) {
      res.status(423).json({
        error: `${lockedBy.firstName} ${lockedBy.lastName} currently has this record open. Wait for them to finish, or ask a super admin to override.`,
      });
      return;
    }
  }

  // Once a quotation/invoice has been Submitted, its value fields are locked
  // — the only sanctioned way to change it afterwards is a client-requested
  // revision (which bumps the revision number) or an amend by someone with
  // contract management access.
  const QUOTATION_LOCKED_FIELDS = ["quotationValue", "quotationDate"];
  // Invoice Amount is set only by the invoice's Import step (the total of
  // the imported line items), never typed — so it is dropped from every
  // update rather than trusted from the form, which still sends it back.
  delete patch["invoiceAmount"];
  // Approval and revision fields belong to document actions, not form saves.
  for (const field of ["invoiceStatus", "invoiceApproved", "invoiceRevision", "invoiceRevisionHistory", "mcsApproved", "mcsRevision", "mcsRevisionHistory"]) {
    delete patch[field];
  }
  // Stamp the moment payment is received, for the weekly report's "paid
  // this week". Only on the change itself, so re-saving a paid SRF keeps its
  // original stamp; moving it off a paid status clears it.
  delete patch["paymentReceivedAt"];
  if ("paymentStatus" in patch) {
    const paidNow = isPaid({ paymentStatus: patch["paymentStatus"] } as any);
    const paidBefore = isPaid(existing);
    if (paidNow && !paidBefore) patch["paymentReceivedAt"] = new Date();
    else if (!paidNow && paidBefore) patch["paymentReceivedAt"] = null;
  }
  // Fixed and Direct SoR: MCS status, MCS Approved and CWC Approval are driven only by
  // the MCS stage box (Finalise / Approve / Revise), never typed — the form
  // still sends them back, possibly stale.
  if (await usesMcsStage(existing)) {
    delete patch["mcsDocStatus"];
    delete patch["mcsApproved"];
    delete patch["cwcApproval"];
  }
  // A Finalised or Approved invoice is locked for everyone; Revise is the
  // way to reopen it. Compared by value so a form that merely sends the
  // unchanged fields back can still save the rest of the SRF.
  if (
    existing.invoiceStatus === "Finalised" ||
    existing.invoiceStatus === "Approved"
  ) {
    const changed = (["invoiceNo", "invoiceDate"] as const).filter(
      (f) =>
        f in patch &&
        String(patch[f] ?? "").trim() !== String(existing[f] ?? "").trim(),
    );
    if (changed.length > 0) {
      res.status(403).json({
        error: `This invoice is ${existing.invoiceStatus.toLowerCase()} and locked. ${
          existing.invoiceStatus === "Approved"
            ? "Revise it to make changes."
            : "Approve it, then revise it to make changes."
        }`,
      });
      return;
    }
  }
  if (!canAmend) {
    // The quotation/invoice number's base name is locked the moment it's
    // first set, independent of approval status.
    if (
      "quotationNo" in patch &&
      existing.quotationNo &&
      patch["quotationNo"] !== existing.quotationNo
    ) {
      res.status(403).json({
        error:
          "The quotation number is locked once set. Ask someone with contract management access to change it.",
      });
      return;
    }
    if (
      "invoiceNo" in patch &&
      existing.invoiceNo &&
      patch["invoiceNo"] !== existing.invoiceNo
    ) {
      res.status(403).json({
        error:
          "The invoice number is locked once set. Ask someone with contract management access to change it.",
      });
      return;
    }
    if (
      existing.quotationSubmissionStatus === "Complete" &&
      QUOTATION_LOCKED_FIELDS.some((f) => f in patch)
    ) {
      res.status(403).json({
        error:
          "This quotation has been submitted and is locked. Request a revision to change its value, or ask someone with contract management access to amend it.",
      });
      return;
    }
  }

  // Editing the quotation's value after Finance rejected it during review
  // means it's been revised — send it back to "needs review" automatically
  // rather than leaving it stuck showing Rejected.
  if (
    existing.quotationReviewStatus === "Rejected" &&
    ("quotationValue" in patch || "quotationNo" in patch)
  ) {
    patch["quotationReviewStatus"] = "Pending";
  }

  // Quotation date follows the day the quotation is actually created (first
  // time a real value is entered), not a manually-typed date — except
  // someone with contract management access may override it directly.
  const enteringQuotationValue =
    "quotationValue" in patch &&
    Number(patch["quotationValue"]) > 0 &&
    !Number(existing.quotationValue);
  if (enteringQuotationValue && !existing.quotationDate) {
    patch["quotationDate"] = todayStr();
  } else if ("quotationDate" in patch && !canAmend) {
    delete patch["quotationDate"]; // only someone with contract management access may set this manually
  }

  const next = { ...existing, ...patch } as typeof contractsTable.$inferSelect;

  // Auto-fill ERP date when payment is sent (Stage 9 kick-off). The status
  // runs Processing → Sent for Payment → Received Payment; only the move to
  // Sent for Payment dates the ERP submission — Processing is before it.
  if (next.paymentStatus === "Sent for Payment" && !next.erpDate) {
    patch.erpDate = todayStr();
    next.erpDate = patch.erpDate as string;
  }
  // Stage 6 gate: an SRF cannot submit its service confirmation before the PO
  // it will be billed against is recorded. The SC is the document the client
  // pays on, and submitting one with no PO behind it is what leaves an SRF
  // stuck in accrual with nothing to reconcile against. Both halves are
  // required — an amount with no number cannot be matched on the client's
  // side, and a number with no amount tells the accrual report nothing.
  //
  // Only on the transition: an SRF that already carries an SC date predates
  // this rule and must stay editable.
  const settingScDate =
    !existing.scSubmissionDate &&
    (String(next.scSubmissionDate ?? "").trim() !== "" ||
      next.scStatus === "Submitted");
  if (settingScDate && next.parentContractId) {
    const poNumbered = String(next.actualPoNo ?? "").trim() !== "";
    const poPriced = Number(next.actualPoAmount) > 0;
    if (!poNumbered || !poPriced) {
      res.status(400).json({
        error:
          "Fill in the pre-submission PO number and amount in Stage 6 before entering the SC Submission Date.",
      });
      return;
    }
  }

  // Auto-fill service-confirmation submission date when SC is submitted
  if (next.scStatus === "Submitted" && !next.scSubmissionDate) {
    patch.scSubmissionDate = todayStr();
    next.scSubmissionDate = patch.scSubmissionDate as string;
  }
  // Stamp the moment an SRF closes. `srfSubmission === "Complete"` is what
  // srfStatus() calls Closed (lib/srf-stages.ts), and it is a status with no
  // date beside it — updatedAt moves on every later edit, so without this
  // there is no way to ask which SRFs closed in a given week. Only the
  // transition writes: re-saving an already-closed SRF must not move its
  // closure date forward.
  const wasClosed = existing.srfSubmission === "Complete";
  const nowClosed = next.srfSubmission === "Complete";
  if (nowClosed && !wasClosed) {
    patch.srfClosedAt = new Date();
    // Seed the editable closure date from the same transition, unless this
    // request already carries one — the form fills it in the moment the
    // status is set to Complete, and a date the user typed there must win
    // over today's. Also left alone if the record somehow already has one.
    if (!String(patch.srfClosureDate ?? existing.srfClosureDate ?? "").trim()) {
      patch.srfClosureDate = todayStrKL();
      next.srfClosureDate = patch.srfClosureDate as string;
    }
  } else if (!nowClosed && wasClosed) {
    // Reopened — the old closure date is no longer true of this record.
    patch.srfClosedAt = null;
    patch.srfClosureDate = null;
    next.srfClosureDate = null;
  }
  // Everything this SRF inherits from its parent — CTR Code (via Section),
  // Plant, Client. Sits with expectedPayment below because all of them are
  // values the record inherits rather than holds in its own right.
  if (next.parentContractId) {
    const inherited = await inheritedFromParent(
      next.parentContractId,
      next.section,
    );
    for (const [field, value] of Object.entries(inherited)) {
      if (value !== (next as Record<string, unknown>)[field]) {
        patch[field] = value;
        (next as Record<string, unknown>)[field] = value;
      }
    }
  }
  // Derived expected payment = ERP date + parent contract's payment term (SRF only)
  if (next.parentContractId && next.erpDate) {
    const [parent] = await db
      .select({ term: contractsTable.paymentTermDays })
      .from(contractsTable)
      .where(eq(contractsTable.id, next.parentContractId));
    if (parent?.term != null) {
      const exp = addDaysStr(next.erpDate, parent.term);
      if (exp) patch.expectedPayment = exp;
    }
  }

  const [row] = await db
    .update(contractsTable)
    .set({ ...(patch as any), updatedAt: new Date() })
    .where(eq(contractsTable.id, params.data.id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  // Editing a parent contract re-stamps whatever its SRFs inherit. Without
  // this an SRF only picked up a correction the next time someone opened and
  // saved it, which is why values drifted silently: the list, the search,
  // the quotation and the invoice all read the stored value, and nothing
  // ever went back to fix it.
  if (!row.parentContractId) {
    // Only rows that would actually change get written — an untouched value
    // shouldn't bump every SRF's updatedAt. isNull is needed because `ne`
    // never matches a NULL column.
    const stale = (col: PgColumn, value: string) =>
      or(isNull(col), ne(col, value));

    if ("sectionsV2" in patch) {
      for (const sec of row.sectionsV2 ?? []) {
        const code = sec?.ctrCode?.trim();
        if (!sec?.name || !code) continue;
        await db
          .update(contractsTable)
          .set({ ctrNumber: code, updatedAt: new Date() })
          .where(
            and(
              eq(contractsTable.parentContractId, row.id),
              eq(contractsTable.section, sec.name),
              stale(contractsTable.ctrNumber, code),
            ),
          );
      }
    }
    // Plant and Client are locked to the parent on every SRF, so a change
    // here has to reach them the same way the CTR Code does. The form
    // already re-syncs these when an SRF is opened, but the stored value is
    // what the SRF list and global search read, and that was never updated.
    if ("plant" in patch && row.plant?.trim()) {
      await db
        .update(contractsTable)
        .set({ plant: row.plant, updatedAt: new Date() })
        .where(
          and(
            eq(contractsTable.parentContractId, row.id),
            stale(contractsTable.plant, row.plant),
          ),
        );
    }
    if ("client" in patch && row.client?.trim()) {
      await db
        .update(contractsTable)
        .set({ client: row.client, updatedAt: new Date() })
        .where(
          and(
            eq(contractsTable.parentContractId, row.id),
            stale(contractsTable.client, row.client),
          ),
        );
    }
  }
  const isSrfU = !!row.parentContractId;
  await logActivity({
    entityType: isSrfU ? "srf" : "contract",
    entityId: row.id,
    entityLabel: labelOf(row),
    action: "updated",
    summary: `${isSrfU ? "SRF" : "Contract"} ${labelOf(row)} updated`,
  });
  const computed = await computeFields(row);
  broadcastContractUpdate(
    row.id,
    computed,
    req.user
      ? {
          id: req.user.id,
          firstName: req.user.firstName,
          lastName: req.user.lastName,
        }
      : null,
  );
  // SRFs are usually viewed from within their parent contract's workspace
  // page too (the SRF list tab) — broadcast there as well so that view
  // updates live without needing its own separate subscription per row.
  if (row.parentContractId) {
    broadcastContractUpdate(
      row.parentContractId,
      computed,
      req.user
        ? {
            id: req.user.id,
            firstName: req.user.firstName,
            lastName: req.user.lastName,
          }
        : null,
    );
  }
  res.json(UpdateContractResponse.parse(computed));
});

router.delete("/contracts/:id", async (req, res): Promise<void> => {
  const params = DeleteContractParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const id = params.data.id;
  // Prevent deleting a parent contract that still has children
  const children = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.parentContractId, id))
    .limit(1);
  if (children.length > 0) {
    res.status(409).json({
      error:
        "Cannot delete a contract that has child records. Please reassign or delete the children first.",
    });
    return;
  }
  const [row] = await db
    .delete(contractsTable)
    .where(eq(contractsTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  const isSrfD = !!row.parentContractId;
  await logActivity({
    entityType: isSrfD ? "srf" : "contract",
    entityId: row.id,
    entityLabel: labelOf(row),
    action: "deleted",
    summary: `${isSrfD ? "SRF" : "Contract"} ${labelOf(row)} deleted`,
  });
  if (row.parentContractId) {
    broadcastChildrenChanged(
      row.parentContractId,
      req.user
        ? {
            id: req.user.id,
            firstName: req.user.firstName,
            lastName: req.user.lastName,
          }
        : null,
    );
  }
  res.sendStatus(204);
});

// Discard/delete every SRF under a contract in one action — super admin only.
// This is intentionally a separate, more heavily gated endpoint from the
// regular single-record delete above, since it's destructive at scale.
router.delete(
  "/contracts/:id/children",
  requireContractSuperAdmin,
  async (req, res): Promise<void> => {
    const id = parseInt(req.params["id"] as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid contract id" });
      return;
    }

    const [parent] = await db
      .select()
      .from(contractsTable)
      .where(eq(contractsTable.id, id));
    if (!parent) {
      res.status(404).json({ error: "Contract not found" });
      return;
    }

    const children = await db
      .select()
      .from(contractsTable)
      .where(eq(contractsTable.parentContractId, id));
    if (children.length === 0) {
      res.json({ deleted: 0 });
      return;
    }

    await db
      .delete(contractsTable)
      .where(eq(contractsTable.parentContractId, id));

    await logActivity({
      entityType: "contract",
      entityId: parent.id,
      entityLabel: labelOf(parent),
      action: "deleted",
      summary: `${children.length} SRF record(s) discarded under ${labelOf(parent)} by a super admin`,
    });

    res.json({ deleted: children.length });
  },
);

// Super admin reviews a Pending Approval MCS and approves it — this is the
// gate the whole downstream invoice/payment workflow waits on. Approving
// also moves the SRF into "Pending Invoice" so it shows up as a due task
// for Finance.
router.post(
  "/contracts/:id/mcs-approve",
  requireContractSuperAdmin,
  approveMcs,
);

// ── Fixed and Direct SoR MCS stage: Finalise → Approve → Revise ──
//
// Finalise is the MCS editor's Finalise button (accept-claim, which sets
// "Finalised"). Approve locks every MCS sheet of the SRF (lib/mcsStage.ts)
// and marks the job completion done: MCS Approved, CWC "Approved", and the
// SRF Pending Invoice — which is what unlocks the invoice's Import. Revise
// (with a reason) reopens it as the next revision. Direct SoR approval is
// reserved for contract super admins; the server enforces the order.

router.get("/contracts/:id/mcs-stage", async (req, res): Promise<void> => {
  const row = await loadSrf(parseInt(req.params["id"] as string, 10), res);
  if (!row) return;
  const status =
    row.mcsDocStatus === MCS_APPROVED
      ? "Approved"
      : isMcsFinalised(row.mcsDocStatus)
        ? "Finalised"
        : "Draft";
  const periods = await db.select({
    id: mcsSheets.id, month: mcsSheets.month, year: mcsSheets.year,
    snapshot: mcsSheets.claimSnapshot,
    populated: sql<boolean>`EXISTS (SELECT 1 FROM ${timesheetEntries} WHERE ${timesheetEntries.mcsSheetId} = ${mcsSheets.id})`,
  }).from(mcsSheets).where(eq(mcsSheets.contractId, row.id));
  res.json({
    applies: await usesMcsStage(row),
    sorType: await sorTypeOf(row),
    status,
    revision: row.mcsRevision ?? 0,
    claimValue: row.mcsClaimValue == null ? null : Number(row.mcsClaimValue),
    history: row.mcsRevisionHistory ?? [],
    periods: periods.map((period) => ({
      id: period.id, month: period.month, year: period.year,
      populated: period.populated,
      accepted: !!period.snapshot,
      dirty: !!period.snapshot?.dirty,
    })),
  });
});

async function approveMcs(req: Request, res: Response): Promise<void> {
    const row = await loadSrf(parseInt(req.params["id"] as string, 10), res);
    if (!row) return;
    if (!(await usesMcsStage(row))) {
      res.status(400).json({ error: "This SRF does not use the MCS stage." });
      return;
    }
    const customSor = ["Direct SoR", "Samur SOR"].includes((await sorTypeOf(row)) ?? "");
    if (customSor && (!req.user || !canAdministerContracts(req.user))) {
      res.status(403).json({ error: "Only a contract super admin can approve a Direct or Samur SOR MCS." });
      return;
    }
    if (!isMcsFinalised(row.mcsDocStatus)) {
      res.status(400).json({
        error:
          row.mcsDocStatus === MCS_APPROVED
            ? "This Manpower Control Sheet is already approved."
            : "Finalise the Manpower Control Sheet before approving it.",
      });
      return;
    }
    if (!row.jobCompletionLines?.length || row.mcsClaimValue == null ||
        Math.abs(claimTotal(row.jobCompletionLines) - Number(row.mcsClaimValue)) > 0.005) {
      res.status(400).json({ error: "The saved Final Claim breakdown is missing or inconsistent. Review and finalise the MCS before approval." });
      return;
    }
    const periods = await db.select({ snapshot: mcsSheets.claimSnapshot })
      .from(mcsSheets)
      .where(and(eq(mcsSheets.contractId, row.id), sql`EXISTS (SELECT 1 FROM ${timesheetEntries} WHERE ${timesheetEntries.mcsSheetId} = ${mcsSheets.id})`));
    if (periods.some((period) => !period.snapshot || period.snapshot.dirty)) {
      res.status(400).json({ error: "Finalise every populated MCS period before approving the combined claim." });
      return;
    }
    // Re-approving a revised MCS must not walk the SRF backwards.
    const submission = ["Invoiced", "Signed", "Complete"].includes(
      (row.srfSubmission ?? "").trim(),
    )
      ? {}
      : { srfSubmission: "Pending Invoice" };
    const [updated] = await db
      .update(contractsTable)
      .set({
        mcsDocStatus: MCS_APPROVED,
        mcsApproved: true,
        cwcApproval: customSor ? null : "Approved",
        ...submission,
      })
      .where(eq(contractsTable.id, row.id))
      .returning();
    await logActivity({
      entityType: "srf",
      entityId: updated.id,
      entityLabel: labelOf(updated),
      action: "updated",
      summary: `Manpower Control Sheet approved for ${labelOf(updated)}${updated.mcsRevision ? ` (R${updated.mcsRevision})` : ""}`,
    });
    res.json(await computeFields(updated));
}

router.post("/contracts/:id/mcs-stage/approve", approveMcs);

router.post(
  "/contracts/:id/mcs-stage/revise",
  async (req, res): Promise<void> => {
    const row = await loadSrf(parseInt(req.params["id"] as string, 10), res);
    if (!row) return;
    if (row.mcsDocStatus !== MCS_APPROVED || !(await usesMcsStage(row))) {
      res.status(400).json({
        error: "Only an approved Manpower Control Sheet can be revised.",
      });
      return;
    }
    const reason = String((req.body ?? {})["reason"] ?? "").trim();
    if (reason.length < 3) {
      res.status(400).json({ error: "A reason for the revision is required." });
      return;
    }
    const revision = row.mcsRevision ?? 0;
    const history = [
      ...(row.mcsRevisionHistory ?? []),
      {
        revision,
        reason,
        revisedBy: req.user
          ? [req.user.firstName, req.user.lastName].filter(Boolean).join(" ") ||
            req.user.email
          : null,
        revisedAt: new Date().toISOString(),
        claimValue:
          row.mcsClaimValue == null ? null : Number(row.mcsClaimValue),
      },
    ];
    // Back to Draft. The invoice is left alone: it keeps whatever it last
    // imported until it is revised and imported again.
    const [updated] = await db
      .update(contractsTable)
      .set({
        mcsDocStatus: null,
        mcsApproved: false,
        cwcApproval: null,
        mcsRevision: revision + 1,
        mcsRevisionHistory: history,
      })
      .where(eq(contractsTable.id, row.id))
      .returning();
    await logActivity({
      entityType: "srf",
      entityId: updated.id,
      entityLabel: labelOf(updated),
      action: "updated",
      summary: `Manpower Control Sheet revision R${revision + 1} started for ${labelOf(updated)}: ${reason}`,
    });
    res.json(await computeFields(updated));
  },
);

// ── Quotation workflow: Draft (computed) -> Reviewal (accept/reject) ->
// Submission (submit / client requests revision). A rejection during
// review sends it back to Draft with the SAME quotation number — no
// revision bump. Only a client-requested revision AFTER submission bumps
// the revision number (R1, R2, ...) and archives the prior state.

router.post(
  "/contracts/:id/quotation-review-accept",
  async (req, res): Promise<void> => {
    const id = parseInt(req.params["id"] as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid contract id" });
      return;
    }
    const [existing] = await db
      .select()
      .from(contractsTable)
      .where(eq(contractsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Contract not found" });
      return;
    }
    if (!existing.quotationNo || !existing.quotationValue) {
      res.status(400).json({
        error: "Quotation No and Value are required before it can be reviewed",
      });
      return;
    }
    const [row] = await db
      .update(contractsTable)
      .set({ quotationReviewStatus: "Complete" })
      .where(eq(contractsTable.id, id))
      .returning();
    await logActivity({
      entityType: "srf",
      entityId: row.id,
      entityLabel: labelOf(row),
      action: "updated",
      summary: `Quotation review accepted for ${labelOf(row)}`,
    });
    res.json(await computeFields(row));
  },
);

router.post(
  "/contracts/:id/quotation-review-reject",
  async (req, res): Promise<void> => {
    const id = parseInt(req.params["id"] as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid contract id" });
      return;
    }
    const [existing] = await db
      .select()
      .from(contractsTable)
      .where(eq(contractsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Contract not found" });
      return;
    }
    const [row] = await db
      .update(contractsTable)
      .set({ quotationReviewStatus: "Rejected" })
      .where(eq(contractsTable.id, id))
      .returning();
    await logActivity({
      entityType: "srf",
      entityId: row.id,
      entityLabel: labelOf(row),
      action: "updated",
      summary: `Quotation review rejected for ${labelOf(row)} — back to Draft, same quotation number`,
    });
    res.json(await computeFields(row));
  },
);

router.post(
  "/contracts/:id/quotation-submit",
  async (req, res): Promise<void> => {
    const id = parseInt(req.params["id"] as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid contract id" });
      return;
    }
    const [existing] = await db
      .select()
      .from(contractsTable)
      .where(eq(contractsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Contract not found" });
      return;
    }
    if (existing.quotationReviewStatus !== "Complete") {
      res.status(400).json({
        error: "The quotation must pass review before it can be submitted",
      });
      return;
    }
    const [row] = await db
      .update(contractsTable)
      .set({ quotationSubmissionStatus: "Complete" })
      .where(eq(contractsTable.id, id))
      .returning();
    await logActivity({
      entityType: "srf",
      entityId: row.id,
      entityLabel: labelOf(row),
      action: "updated",
      summary: `Quotation submitted for ${labelOf(row)}`,
    });
    res.json(await computeFields(row));
  },
);

// The client asked for a revision after submission — this is the only
// action that actually bumps the revision number. Archives the current
// quotation into history (still viewable, read-only) and reopens the whole
// flow at Draft with a new "R{n}" suffix on the displayed quotation number.
/**
 * Client asked for a revision after submission.
 *
 * Delegates to `lib/documentRevisions.ts` so this leaves the same record as
 * the Revise button on the claim: a full snapshot of what the client was
 * sent, plus who reopened it and why. The reason is required — this used to
 * bump the counter and archive three header fields, which told a later reader
 * nothing about what changed or why.
 */
router.post(
  "/contracts/:id/quotation-request-revision",
  async (req, res): Promise<void> => {
    const id = parseInt(req.params["id"] as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid contract id" });
      return;
    }
    const [existing] = await db
      .select()
      .from(contractsTable)
      .where(eq(contractsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Contract not found" });
      return;
    }
    if (existing.quotationSubmissionStatus !== "Complete") {
      res.status(400).json({
        error:
          "Only a submitted quotation can have a client-requested revision",
      });
      return;
    }
    const reason = String((req.body ?? {})["reason"] ?? "").trim();
    if (reason.length < 3) {
      res.status(400).json({ error: "A reason for the revision is required." });
      return;
    }

    const { contract: row } = await startRevision({
      contract: existing,
      kind: "quotation",
      reason,
      user: req.user
        ? {
            id: req.user.id,
            name: [req.user.firstName, req.user.lastName].filter(Boolean).join(" "),
            email: req.user.email,
          }
        : null,
    });

    await logActivity({
      entityType: "srf",
      entityId: row.id,
      entityLabel: labelOf(row),
      action: "updated",
      summary: `Client requested a revision for ${labelOf(row)} — now revision R${row.quotationRevision}`,
    });
    res.json(await computeFields(row));
  },
);

// Remove a specific past revision from the quotation history — super admin
// only, since this permanently discards that archived record.
router.delete(
  "/contracts/:id/quotation-revision-history/:revision",
  requireContractSuperAdmin,
  async (req, res): Promise<void> => {
    const id = parseInt(req.params["id"] as string, 10);
    const revision = parseInt(req.params["revision"] as string, 10);
    if (isNaN(id) || isNaN(revision)) {
      res.status(400).json({ error: "Invalid id or revision number" });
      return;
    }

    const [contract] = await db
      .select()
      .from(contractsTable)
      .where(eq(contractsTable.id, id));
    if (!contract) {
      res.status(404).json({ error: "Contract not found" });
      return;
    }

    const history = contract.quotationRevisionHistory ?? [];
    const filtered = history.filter((h) => h.revision !== revision);
    if (filtered.length === history.length) {
      res.status(404).json({ error: "Revision not found in history" });
      return;
    }

    const [updated] = await db
      .update(contractsTable)
      .set({ quotationRevisionHistory: filtered })
      .where(eq(contractsTable.id, id))
      .returning();

    res.json({ quotationRevisionHistory: updated.quotationRevisionHistory });
  },
);

// ── Invoice workflow: Import → Finalise → Approve → (Revise) ──
//
// The invoice no longer follows the job completion document on its own.
// Accepting an MCS Final Claim or approving a Support Services claim leaves
// the invoice untouched; it takes the job completion's line items only when
// someone clicks Import, and only once that document is approved. Import
// replaces every invoice line with an exact copy (the lines are not edited
// by hand) and sets Invoice Amount to their total. Finalise and Approve lock
// it; Revise (after Approve, with a reason) reopens it and clears the import
// so the next revision starts from Import again.

type ContractRow = typeof contractsTable.$inferSelect;

/** Whether this SRF's job completion document is approved, and its name. */
async function jobCompletionState(row: ContractRow) {
  let sorType: string | null = row.sorType ?? null;
  if (row.parentContractId) {
    const [parent] = await db
      .select({ sorType: contractsTable.sorType })
      .from(contractsTable)
      .where(eq(contractsTable.id, row.parentContractId));
    sorType = parent?.sorType ?? sorType;
  }
  const isSupportServices = sorType === "Support Services SoR";
  return {
    isSupportServices,
    label: isSupportServices
      ? "Job Completion Claim"
      : "Manpower Control Sheet",
    approved: isSupportServices
      ? row.claimStatus === "Approved"
      : row.mcsDocStatus === "Approved",
  };
}

async function loadSrf(id: number, res: import("express").Response) {
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid contract id" });
    return null;
  }
  const [row] = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.id, id));
  if (!row) {
    res.status(404).json({ error: "Contract not found" });
    return null;
  }
  return row;
}

/** Everything the invoice stage box needs to draw its four buttons. */
router.get(
  "/contracts/:id/invoice-stage",
  async (req, res): Promise<void> => {
    const row = await loadSrf(parseInt(req.params["id"] as string, 10), res);
    if (!row) return;
    const jc = await jobCompletionState(row);
    res.json({
      invoiceStatus: row.invoiceStatus || "Draft",
      invoiceRevision: row.invoiceRevision ?? 0,
      importedAt: row.invoiceImportedAt,
      jobCompletion: { label: jc.label, approved: jc.approved },
    });
  },
);

/**
 * The accepted MCS Final Claim's line items (Fixed / Direct SoR), for the
 * Job Completion Ticket to print. The ticket used to read them off the
 * invoice, which no longer holds them until Import.
 */
router.get(
  "/contracts/:id/job-completion-lines",
  async (req, res): Promise<void> => {
    const row = await loadSrf(parseInt(req.params["id"] as string, 10), res);
    if (!row) return;
    res.json(
      (row.jobCompletionLines ?? []).map((l) => ({
        ...l,
        position: l.parentPosition,
        totalAmount: claimTotal([l]),
      })),
    );
  },
);

router.post(
  "/contracts/:id/invoice-import",
  async (req, res): Promise<void> => {
    const row = await loadSrf(parseInt(req.params["id"] as string, 10), res);
    if (!row) return;
    if ((row.invoiceStatus || "Draft") !== "Draft") {
      res.status(400).json({
        error: `This invoice is ${row.invoiceStatus}. Start a revision to import again.`,
      });
      return;
    }
    const jc = await jobCompletionState(row);
    if (!jc.approved) {
      res.status(400).json({
        error: `The ${jc.label} must be approved before it can be imported into the invoice.`,
      });
      return;
    }

    const sourceLines = jc.isSupportServices
      ? await supportServicesInvoiceLines(row.id)
      : (row.jobCompletionLines ?? []).map((l) => ({
          ...l,
          totalAmount: claimTotal([l]),
        }));
    const showMcsDates = (row.type ?? "").toLowerCase().includes("daily") && await sorTypeOf(row) === "Fixed SoR";
    const periods = showMcsDates ? await db.select().from(mcsSheets)
      .where(eq(mcsSheets.contractId, row.id)).orderBy(mcsSheets.year, mcsSheets.month, mcsSheets.id) : [];
    const lines = withMcsInvoicePeriods(sourceLines, periods);
    if (lines.length === 0) {
      res.status(400).json({
        error: jc.isSupportServices
          ? "There is nothing on the job completion claim to import."
          : "No line items are stored for this Manpower Control Sheet's Final Claim. Accept the Final Claim again in the MCS, have it approved, then import.",
      });
      return;
    }
    const total = lines.reduce((t, l) => t + (Number(l.totalAmount) || 0), 0);

    const updated = await db.transaction(async (tx) => {
      // Replace, not merge: the invoice is an exact copy of the job
      // completion document as it stands at import.
      await tx
        .delete(manpowerProposalsTable)
        .where(
          and(
            eq(manpowerProposalsTable.contractId, row.id),
            eq(manpowerProposalsTable.category, "invoice"),
          ),
        );
      await tx.insert(manpowerProposalsTable).values(
        lines.map((l) => ({
          contractId: row.id,
          category: "invoice",
          workerName: l.workerName,
          parentPosition: l.parentPosition,
          serviceDateFrom: l.serviceDateFrom,
          serviceDateTo: l.serviceDateTo,
          itemCode: l.itemCode ?? null,
          rateType: l.rateType,
          qty: String(l.qty),
          uom: l.uom,
          duration: String(l.duration),
          durationUnit: l.durationUnit,
          unitPrice: String(l.unitPrice),
          totalAmount: (Number(l.totalAmount) || 0).toFixed(2),
          isManuallyEdited: false,
          position: l.parentPosition,
          contractItem: l.parentPosition,
          contractItemRate: String(l.unitPrice),
        })),
      );
      const [u] = await tx
        .update(contractsTable)
        .set({
          invoiceAmount: total.toFixed(2),
          invoiceDate: row.invoiceDate || todayStr(),
          invoiceImportedAt: new Date(),
        })
        .where(eq(contractsTable.id, row.id))
        .returning();
      return u;
    });

    await logActivity({
      entityType: "srf",
      entityId: updated.id,
      entityLabel: labelOf(updated),
      action: "updated",
      summary: `Invoice line items imported from the ${jc.label} for ${labelOf(updated)} (${lines.length} lines, MYR ${total.toFixed(2)})`,
    });
    res.json(await computeFields(updated));
  },
);

router.post(
  "/contracts/:id/invoice-finalise",
  async (req, res): Promise<void> => {
    const existing = await loadSrf(
      parseInt(req.params["id"] as string, 10),
      res,
    );
    if (!existing) return;
    if ((existing.invoiceStatus || "Draft") !== "Draft") {
      res.status(400).json({
        error: `This invoice is already ${existing.invoiceStatus}.`,
      });
      return;
    }
    if (!existing.invoiceImportedAt) {
      res.status(400).json({
        error: "Import the line items from the job completion document first.",
      });
      return;
    }
    // Invoice No and Date sit below the stage box and may not have been
    // saved yet, so Finalise takes what is on screen and saves it with the
    // status — otherwise it would fail on an Invoice No the user can see.
    const body = (req.body ?? {}) as Record<string, unknown>;
    const invoiceNo =
      typeof body["invoiceNo"] === "string" && body["invoiceNo"].trim()
        ? body["invoiceNo"].trim()
        : existing.invoiceNo;
    const invoiceDate =
      typeof body["invoiceDate"] === "string" && body["invoiceDate"].trim()
        ? body["invoiceDate"].trim()
        : existing.invoiceDate;
    if (!invoiceNo || !existing.invoiceAmount) {
      res.status(400).json({
        error: "Our Invoice No is required before finalising.",
      });
      return;
    }
    const [row] = await db
      .update(contractsTable)
      .set({ invoiceStatus: "Finalised", invoiceNo, invoiceDate })
      .where(eq(contractsTable.id, existing.id))
      .returning();
    await logActivity({
      entityType: "srf",
      entityId: row.id,
      entityLabel: labelOf(row),
      action: "updated",
      summary: `Invoice finalised for ${labelOf(row)}`,
    });
    res.json(await computeFields(row));
  },
);

router.post(
  "/contracts/:id/invoice-approve",
  async (req, res): Promise<void> => {
    const existing = await loadSrf(
      parseInt(req.params["id"] as string, 10),
      res,
    );
    if (!existing) return;
    if (existing.invoiceStatus !== "Finalised") {
      res.status(400).json({
        error:
          existing.invoiceStatus === "Approved"
            ? `This invoice is already approved (R${existing.invoiceRevision}). Start a revision to change it.`
            : "Finalise the invoice before approving it.",
      });
      return;
    }
    const [row] = await db
      .update(contractsTable)
      .set({
        invoiceStatus: "Approved",
        // Freezes the approved figure for the SRF list; see the schema note
        // on approvedInvoiceAmount.
        approvedInvoiceAmount: existing.invoiceAmount,
        // Kept in step for the SRF stage logic and contract analysis page,
        // which read this column.
        invoiceApproved: true,
        // An approved invoice means the SRF has been invoiced — unless it is
        // already further along (or cancelled), which must not be undone.
        ...(["Signed", "Complete", "Cancelled"].includes(
          (existing.srfSubmission ?? "").trim(),
        )
          ? {}
          : { srfSubmission: "Invoiced" }),
      })
      .where(eq(contractsTable.id, existing.id))
      .returning();
    await logActivity({
      entityType: "srf",
      entityId: row.id,
      entityLabel: labelOf(row),
      action: "updated",
      summary: `Invoice approved for ${labelOf(row)}`,
    });
    res.json(await computeFields(row));
  },
);

/**
 * Start the next invoice revision. Same record as every other document —
 * snapshot, who, when, why.
 */
router.post(
  "/contracts/:id/invoice-revision",
  async (req, res): Promise<void> => {
    const id = parseInt(req.params["id"] as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid contract id" });
      return;
    }
    const [existing] = await db
      .select()
      .from(contractsTable)
      .where(eq(contractsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Contract not found" });
      return;
    }
    if (existing.invoiceStatus !== "Approved") {
      res.status(400).json({
        error: "Only an approved invoice can be revised.",
      });
      return;
    }
    const reason = String((req.body ?? {})["reason"] ?? "").trim();
    if (reason.length < 3) {
      res.status(400).json({ error: "A reason for the revision is required." });
      return;
    }

    const { contract: row } = await startRevision({
      contract: existing,
      kind: "invoice",
      reason,
      user: req.user
        ? {
            id: req.user.id,
            name: [req.user.firstName, req.user.lastName].filter(Boolean).join(" "),
            email: req.user.email,
          }
        : null,
    });

    // The next revision starts again from Import. The old lines stay on
    // screen until then; Import replaces them.
    const [cleared] = await db
      .update(contractsTable)
      .set({ invoiceImportedAt: null })
      .where(eq(contractsTable.id, row.id))
      .returning();

    await logActivity({
      entityType: "srf",
      entityId: row.id,
      entityLabel: labelOf(row),
      action: "updated",
      summary: `Invoice revision R${row.invoiceRevision} started for ${labelOf(row)}`,
    });
    res.json(await computeFields(cleared ?? row));
  },
);

// Opens a partial claim against an existing SRF: creates a new sibling SRF
// under the same parent contract, with the same base running number but
// the next available decimal suffix (176 -> 176.1 -> 176.2 -> ...).
// Copies PO/Quotation/identity fields forward since a partial claim is
// against the same underlying job; description is intentionally left
// blank ("needs to be redone" per the actual work being claimed), and
// everything else starts fresh.
router.post("/contracts/:id/partial-claim", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid contract id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Contract not found" });
    return;
  }
  if (!existing.parentContractId) {
    res.status(400).json({
      error:
        "Partial claims can only be opened on an SRF, not a parent contract",
    });
    return;
  }
  if (!existing.runningNumber) {
    res.status(400).json({
      error:
        "This SRF has no running number set — assign one before opening a partial claim",
    });
    return;
  }

  const base = existing.runningNumber.split(".")[0];
  const siblings = await db
    .select({ runningNumber: contractsTable.runningNumber })
    .from(contractsTable)
    .where(eq(contractsTable.parentContractId, existing.parentContractId));

  let maxSuffix = 0;
  for (const s of siblings) {
    if (!s.runningNumber) continue;
    const [b, suffix] = s.runningNumber.split(".");
    if (b === base && suffix) {
      const n = parseInt(suffix, 10);
      if (Number.isFinite(n) && n > maxSuffix) maxSuffix = n;
    }
  }
  const newRunningNumber = `${base}.${maxSuffix + 1}`;

  const [row] = await db
    .insert(contractsTable)
    .values({
      parentContractId: existing.parentContractId,
      runningNumber: newRunningNumber,
      srfReference: existing.srfReference,
      type: existing.type,
      jobType: existing.jobType,
      section: existing.section,
      sectionFreeText: existing.sectionFreeText,
      requester: existing.requester,
      poNo: existing.poNo,
      poValue: existing.poValue,
      poDate: existing.poDate,
      quotationNo: existing.quotationNo,
      quotationValue: existing.quotationValue,
      quotationDate: existing.quotationDate,
      // A partial claim of an extra SRF is still an extra one: it covers the
      // same job for the same month, so it inherits the flag rather than
      // reappearing in the PO/SRF Tracker as a rival to the month's main SRF.
      isAdditionalSrf: existing.isAdditionalSrf,
      // description intentionally omitted — needs to be redone for the partial claim
    } as any)
    .returning();

  await logActivity({
    entityType: "srf",
    entityId: row.id,
    entityLabel: labelOf(row),
    action: "created",
    summary: `Partial claim ${newRunningNumber} opened from SRF ${labelOf(existing)}`,
  });

  res.status(201).json(GetContractResponse.parse(await computeFields(row)));
});

export default router;
