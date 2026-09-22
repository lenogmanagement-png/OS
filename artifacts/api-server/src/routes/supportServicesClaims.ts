import { Router, type IRouter, type Response } from "express";
import { eq, and, asc, desc, sql, isNull, inArray } from "drizzle-orm";
import {
  db,
  contractsTable,
  manpowerTable,
  employeesTable,
  ageFrom,
  ageFromNric,
  manpowerProposalsTable,
  supportServicesClaimLinesTable,
  supportServicesPayrollLinesTable,
  hrPayrollSummaryLinesTable,
  type HrPayrollAdjustment,
} from "@workspace/db";
import { nameKey, namesOverlap } from "../lib/workerNames";
import { assertUnlocked, handleLocked } from "../lib/documentRevisions";
import {
  // The three employer contributions are reached in one place —
  // `lib/statutoryTables.ts`, beside the published tables they read from —
  // because the Payroll Summary, this claim and the quotation's Statutory
  // Contribution calculator all have to agree for the same worker.
  statutoryFor,
  SENIOR_AGE,
  CONTRIBUTION_CEILING,
  type Statutory,
} from "../lib/statutoryTables";

const router: IRouter = Router();

/**
 * The employer contributions as this claim and its Payroll Summary state them:
 * the published tables, except that a worker with no Basic Salary owes
 * nothing — OT on its own does not raise a SOCSO or EIS figure here. Passing
 * zero wages lands in the tables' own "no wages" case, so the breakdown still
 * has its usual shape, every figure nil.
 */
const claimStatutoryFor = (basic: number, ot: number, age: number | null): Statutory =>
  statutoryFor(basic, basic > 0 ? ot : 0, age);

const SUPPORT_SERVICES = "Support Services SoR";

/**
 * The six rate types a Support Services quotation generates per worker, in
 * the order proposal-table.tsx creates them. Used to sort the claim so it
 * reads the same way the quotation does, and to pick out the three lines the
 * Payroll Summary needs.
 */
const RATE_ORDER = [
  "Basic Salary",
  "Monthly Management Fee",
  "Statutory Contribution",
  "Normal OT Hours",
  "Sun/PH OT Hours",
  "Monthly Training Allocation",
];

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (n: number) => parseFloat(n.toFixed(2));

const workerKey = (name: string | null | undefined) =>
  (name ?? "").trim().toLowerCase();

/**
 * Age per worker, keyed by name.
 *
 * The roster lives on the master contract, not the SRF. Age comes from the
 * IC number on the Active Manpower record — that is where it is maintained
 * and where the table shows it — falling back to a linked `employees` date of
 * birth for rows that have no IC yet. A worker with neither comes back null
 * and is treated as under 60.
 */
async function agesByWorker(contract: {
  id: number;
  parentContractId: number | null;
}): Promise<Map<string, number | null>> {
  const rosterContractId = contract.parentContractId ?? contract.id;
  const rows = await db
    .select({
      name: manpowerTable.name,
      nric: manpowerTable.nric,
      dateOfBirth: employeesTable.dateOfBirth,
    })
    .from(manpowerTable)
    .leftJoin(employeesTable, eq(manpowerTable.employeeId, employeesTable.id))
    .where(
      and(
        eq(manpowerTable.contractId, rosterContractId),
        isNull(manpowerTable.discardedAt),
      ),
    );

  const ages = new Map<string, number | null>();
  for (const r of rows) {
    if (!r.name) continue;
    ages.set(
      workerKey(r.name),
      ageFromNric(r.nric) ?? ageFrom(r.dateOfBirth ?? null),
    );
  }
  return ages;
}

/**
 * Which Schedule of Rates a record actually runs on.
 *
 * An SRF does NOT carry its own — `contracts.sor_type` on a child row is
 * left at its "Fixed SoR" default and the real setting lives on the master
 * it hangs off. Only a master (no `parentContractId`) carries its own. This
 * mirrors `effectiveSorType` in contract-form.tsx exactly; reading the
 * child's own column instead is what made "Build from quotation" reject
 * every genuine Support Services SRF.
 */
async function effectiveSorType(contract: {
  id: number;
  sorType: string | null;
  parentContractId: number | null;
}): Promise<string | null> {
  if (!contract.parentContractId) return contract.sorType ?? null;
  const [parent] = await db
    .select({ sorType: contractsTable.sorType })
    .from(contractsTable)
    .where(eq(contractsTable.id, contract.parentContractId))
    .limit(1);
  return parent?.sorType ?? null;
}

/** Loads the SRF and rejects anything that isn't a Support Services contract. */
async function loadSupportServicesContract(id: number, res: Response) {
  const [contract] = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.id, id))
    .limit(1);
  if (!contract) {
    res.status(404).json({ error: "Contract not found" });
    return null;
  }
  if ((await effectiveSorType(contract)) !== SUPPORT_SERVICES) {
    res.status(400).json({
      error: "The job completion claim applies to Support Services SoR contracts only.",
    });
    return null;
  }
  return contract;
}

/** Both tables ship after their consumers; answer 503 rather than throwing raw SQL. */
async function tablesReady(res: Response): Promise<boolean> {
  try {
    await db.execute(sql`SELECT 1 FROM support_services_claim_lines LIMIT 1`);
    await db.execute(sql`SELECT 1 FROM support_services_payroll_lines LIMIT 1`);
    return true;
  } catch (err: any) {
    if (err?.code === "42P01") {
      res.status(503).json({
        error: "Support Services claim not ready. Please re-publish the app.",
      });
      return false;
    }
    throw err;
  }
}

const lineTotal = (l: { unitPrice: unknown; unitQty: unknown }): number =>
  num(l.unitPrice) * num(l.unitQty);

/**
 * The unit a rate type is *claimed* in, which is not always the one it was
 * quoted in.
 *
 * OT is quoted per hour but claimed as money: the OT calculator writes the
 * month's total cost against a RM1 unit price, so the "Hours" the quotation
 * carries describes neither the figure on the claim nor the one that reaches
 * the invoice. Applied on read as well as on insert, so claims built before
 * this state the right unit too, without a data migration.
 */
const CLAIM_UNIT: Record<string, string> = {
  "Normal OT Hours": "RM/Month",
  "Sun/PH OT Hours": "RM/Month",
};

const unitFor = (rateType: string, quoted: string | null): string | null =>
  CLAIM_UNIT[rateType] ?? quoted;

const OT_RATE_TYPES = ["Normal OT Hours", "Sun/PH OT Hours"];
const STATUTORY_RATE_TYPE = "Statutory Contribution";

/**
 * Locked workers' frozen employer contributions, keyed like `readClaim`
 * groups (the payroll row stores a nameless worker as "—").
 */
async function frozenStatutory(contractId: number) {
  const rows = await db
    .select()
    .from(supportServicesPayrollLinesTable)
    .where(
      and(
        eq(supportServicesPayrollLinesTable.contractId, contractId),
        eq(supportServicesPayrollLinesTable.statutoryLocked, true),
      ),
    );
  return new Map(
    rows.map((p) => {
      const epf = num(p.emplyrEpf);
      const socso = num(p.emplyrSocso);
      const eis = num(p.emplyrEis);
      return [
        workerKey(p.workerName === "—" ? "" : p.workerName),
        { epf, socso, eis, total: round2(epf + socso + eis) },
      ] as const;
    }),
  );
}

/**
 * The claim as the client sees it.
 *
 * The Statutory Contribution line is **derived, not typed**: it is EPF +
 * SOCSO + EIS on the Basic Salary and OT lines standing above it, recomputed
 * on every read so it can never fall out of step with them. The stored
 * quantity on that row is ignored; the figure that reaches the invoice is
 * this one, because the invoice sync reads through here too.
 *
 * The exception is a locked worker (`statutoryLocked` on their payroll row):
 * the line bills the frozen EPF + SOCSO + EIS stored there instead, and
 * `statutory` still carries the live calculation for reference.
 */
async function readClaim(contractId: number) {
  const [contract] = await db
    .select({
      id: contractsTable.id,
      parentContractId: contractsTable.parentContractId,
    })
    .from(contractsTable)
    .where(eq(contractsTable.id, contractId))
    .limit(1);
  const ages = contract ? await agesByWorker(contract) : new Map();

  const rows = await db
    .select()
    .from(supportServicesClaimLinesTable)
    .where(eq(supportServicesClaimLinesTable.contractId, contractId))
    .orderBy(asc(supportServicesClaimLinesTable.sortOrder), asc(supportServicesClaimLinesTable.id));

  const lines = rows.map((l) => ({
    ...l,
    durationUnit: unitFor(l.rateType, l.durationUnit),
    unitPrice: num(l.unitPrice),
    unitQty: num(l.unitQty),
    basicGross: l.basicGross == null ? null : num(l.basicGross),
    basicDeduction: l.basicDeduction == null ? null : num(l.basicDeduction),
    totalPrice: round2(lineTotal(l)),
    statutory: null as Statutory | null,
    statutoryLocked: false,
  }));
  const frozen = await frozenStatutory(contractId);

  // One statutory figure per worker, from that worker's own lines.
  const byWorker = new Map<string, typeof lines>();
  for (const l of lines) {
    const key = workerKey(l.workerName);
    if (!byWorker.has(key)) byWorker.set(key, []);
    byWorker.get(key)!.push(l);
  }

  for (const [key, group] of byWorker) {
    const statutoryLine = group.find((l) => l.rateType === STATUTORY_RATE_TYPE);
    if (!statutoryLine) continue;
    const sum = (match: (l: (typeof lines)[number]) => boolean) =>
      group.filter(match).reduce((s, l) => s + l.totalPrice, 0);
    const st = claimStatutoryFor(
      sum((l) => l.rateType === "Basic Salary"),
      sum((l) => OT_RATE_TYPES.includes(l.rateType)),
      ages.get(key) ?? null,
    );
    statutoryLine.statutory = st;
    const lock = frozen.get(key);
    const total = lock ? lock.total : st.total;
    statutoryLine.statutoryLocked = !!lock;
    statutoryLine.totalPrice = total;
    // Same convention the calculators use: the money is the quantity, against
    // whatever unit price the line carries (RM1 on a quoted statutory line).
    statutoryLine.unitQty = round2(
      statutoryLine.unitPrice > 0 ? total / statutoryLine.unitPrice : total,
    );
  }

  return lines;
}

/* ── Claim ─────────────────────────────────────────────────────────────── */

router.get("/contracts/:id/support-services-claim", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  if (!(await tablesReady(res))) return;
  if (!(await loadSupportServicesContract(id, res))) return;

  const lines = await readClaim(id);
  const total = lines.reduce((s, l) => s + l.totalPrice, 0);
  res.json({ lines, total: parseFloat(total.toFixed(2)) });
});

/**
 * Build the claim from the quoted manpower.
 *
 * Additive by design: a line already on the claim keeps the quantity someone
 * typed, and only genuinely new quoted lines are appended. Re-running this
 * after the quotation gains a worker is therefore safe — it never resets
 * work already done. Quantities seed from the quotation's own quantity,
 * because most months claim what was quoted; the user adjusts from there.
 */
router.post("/contracts/:id/support-services-claim/prefill", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  if (!(await tablesReady(res))) return;
  if (!(await loadSupportServicesContract(id, res))) return;
  try {
    await assertUnlocked(id, "claim");
  } catch (err) {
    if (handleLocked(err, res)) return;
    throw err;
  }

  const quoted = await db
    .select()
    .from(manpowerProposalsTable)
    .where(
      and(
        eq(manpowerProposalsTable.contractId, id),
        eq(manpowerProposalsTable.category, "quotation"),
      ),
    )
    .orderBy(asc(manpowerProposalsTable.createdAt), asc(manpowerProposalsTable.id));

  if (quoted.length === 0) {
    res.status(400).json({
      error: "Nothing has been quoted for this SRF yet — add the quotation line items first.",
    });
    return;
  }

  const existing = await db
    .select()
    .from(supportServicesClaimLinesTable)
    .where(eq(supportServicesClaimLinesTable.contractId, id));
  const seen = new Set(
    existing.map((l) => `${l.workerName ?? ""}::${l.rateType}`),
  );

  const toInsert = quoted
    .filter((q) => !seen.has(`${q.workerName ?? ""}::${q.rateType ?? ""}`))
    .map((q, i) => {
      const rateIndex = RATE_ORDER.indexOf(q.rateType ?? "");
      return {
        contractId: id,
        workerName: q.workerName ?? null,
        parentPosition: q.parentPosition || q.position || "—",
        rateType: q.rateType ?? "",
        itemCode: q.itemCode ?? null,
        // The rate is copied, not joined: changing the Support Services SoR
        // later must not restate a claim already made.
        unitPrice: String(num(q.unitPrice)),
        // Quotation lines carry the quantity in `duration` (qty is the
        // "Pax" count and is always 1 for these).
        unitQty: String(num(q.duration)),
        durationUnit: unitFor(q.rateType ?? "", q.durationUnit ?? null),
        sortOrder: (rateIndex < 0 ? RATE_ORDER.length : rateIndex) + i * 10,
      };
    })
    .filter((l) => l.rateType);

  if (toInsert.length > 0) {
    await db.insert(supportServicesClaimLinesTable).values(toInsert);
  }

  const lines = await readClaim(id);
  res.json({
    lines,
    total: parseFloat(lines.reduce((s, l) => s + l.totalPrice, 0).toFixed(2)),
    added: toInsert.length,
  });
});

router.patch("/support-services-claim/:lineId", async (req, res): Promise<void> => {
  const lineId = Number(req.params.lineId);
  if (!Number.isInteger(lineId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(supportServicesClaimLinesTable)
    .where(eq(supportServicesClaimLinesTable.id, lineId))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Claim line not found" });
    return;
  }

  try {
    await assertUnlocked(existing.contractId, "claim");
  } catch (err) {
    if (handleLocked(err, res)) return;
    throw err;
  }

  // The Statutory Contribution line is computed from Basic Salary and OT on
  // every read, so a quantity typed into it would be silently discarded —
  // better to say so than to accept the edit and drop it.
  if (existing.rateType === STATUTORY_RATE_TYPE) {
    res.status(400).json({
      error:
        "Statutory Contribution is calculated from Basic Salary and OT — edit those lines instead.",
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;

  // Basic Salary: the salary and its deduction are keyed, and the quantity
  // follows as gross − deduction — see `basicGross` in the schema. Either
  // may be sent alone; the other keeps its stored value.
  if (body["basicGross"] !== undefined || body["basicDeduction"] !== undefined) {
    if (existing.rateType !== "Basic Salary") {
      res.status(400).json({ error: "Only the Basic Salary line has a salary and deduction" });
      return;
    }
    const price = num(existing.unitPrice);
    const gross =
      body["basicGross"] !== undefined
        ? Number(body["basicGross"])
        : existing.basicGross != null
          ? num(existing.basicGross)
          : round2(num(existing.unitQty) * (price > 0 ? price : 1));
    const deduction =
      body["basicDeduction"] !== undefined
        ? Number(body["basicDeduction"])
        : num(existing.basicDeduction);
    if (!Number.isFinite(gross) || gross < 0 || !Number.isFinite(deduction) || deduction < 0) {
      res.status(400).json({ error: "Basic Salary and deduction must be non-negative numbers" });
      return;
    }
    if (deduction > gross) {
      res.status(400).json({ error: "The deduction cannot be more than the Basic Salary" });
      return;
    }
    const net = gross - deduction;
    await db
      .update(supportServicesClaimLinesTable)
      .set({
        basicGross: gross.toFixed(2),
        basicDeduction: deduction.toFixed(2),
        // A deduction typed here is no longer the HR items it may have come
        // from; changing only the salary leaves them as they were.
        ...(body["basicDeduction"] !== undefined ? { basicDeductionItems: null } : {}),
        // Money is the quantity against the line's own rate, the convention
        // every claim calculator writes with.
        unitQty: (price > 0 ? net / price : net).toFixed(2),
      })
      .where(eq(supportServicesClaimLinesTable.id, lineId));
    const line = (await readClaim(existing.contractId)).find((l) => l.id === lineId);
    res.json(line);
    return;
  }

  // Otherwise the quantity is the only thing this endpoint writes. Position
  // and rate come from the quotation and are not the claim's to change.
  const qty = Number(body["unitQty"]);
  if (!Number.isFinite(qty) || qty < 0) {
    res.status(400).json({ error: "unitQty must be a non-negative number" });
    return;
  }

  const [updated] = await db
    .update(supportServicesClaimLinesTable)
    .set({
      unitQty: qty.toFixed(2),
      // A quantity typed straight onto a Basic Salary line replaces the
      // salary/deduction pair: it is the whole salary, nothing deducted.
      ...(existing.rateType === "Basic Salary"
        ? { basicGross: null, basicDeduction: null, basicDeductionItems: null }
        : {}),
    })
    .where(eq(supportServicesClaimLinesTable.id, lineId))
    .returning();

  res.json({
    ...updated,
    durationUnit: unitFor(updated.rateType, updated.durationUnit),
    unitPrice: num(updated.unitPrice),
    unitQty: num(updated.unitQty),
    totalPrice: round2(lineTotal(updated)),
  });
});

/**
 * Discard the whole claim for an SRF.
 *
 * Deliberately claim-only: the invoice lines it may already have produced are
 * the invoice's, and payroll figures typed against these workers stay put, so
 * rebuilding from the quotation lands on the same rows as before.
 */
router.delete("/contracts/:id/support-services-claim", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  if (!(await tablesReady(res))) return;
  if (!(await loadSupportServicesContract(id, res))) return;
  try {
    await assertUnlocked(id, "claim");
  } catch (err) {
    if (handleLocked(err, res)) return;
    throw err;
  }

  const deleted = await db
    .delete(supportServicesClaimLinesTable)
    .where(eq(supportServicesClaimLinesTable.contractId, id))
    .returning({ id: supportServicesClaimLinesTable.id });

  res.json({ deleted: deleted.length });
});

router.delete("/support-services-claim/:lineId", async (req, res): Promise<void> => {
  const lineId = Number(req.params.lineId);
  if (!Number.isInteger(lineId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [line] = await db
    .select({ contractId: supportServicesClaimLinesTable.contractId })
    .from(supportServicesClaimLinesTable)
    .where(eq(supportServicesClaimLinesTable.id, lineId))
    .limit(1);
  if (line) {
    try {
      await assertUnlocked(line.contractId, "claim");
    } catch (err) {
      if (handleLocked(err, res)) return;
      throw err;
    }
  }
  await db
    .delete(supportServicesClaimLinesTable)
    .where(eq(supportServicesClaimLinesTable.id, lineId));
  res.status(204).end();
});

/**
 * Push the claim into the invoice.
 *
 * Deliberately an explicit action rather than a live mirror: the invoice is
 * a document someone finalises, and it must not shift under them while
 * quantities are being typed. Mirrors the MCS accept-claim path for every
 * other SoR type — same invoice-line shape, same `isManuallyEdited`
 * protection, same refusal once the invoice is Approved.
 */
router.post("/contracts/:id/support-services-claim/sync-invoice", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  if (!(await tablesReady(res))) return;
  const contract = await loadSupportServicesContract(id, res);
  if (!contract) return;

  // Only the invoice's lock applies. This reads the claim and writes invoice
  // lines — it does not change the claim — so an approved claim being pushed
  // to an invoice is the correct order of events, not something to prevent.
  // The super-admin bypass is gone: an approved invoice a super admin can
  // quietly rewrite is not an approved invoice.
  try {
    await assertUnlocked(id, "invoice");
  } catch (err) {
    if (handleLocked(err, res)) return;
    throw err;
  }

  const lines = await readClaim(id);
  if (lines.length === 0) {
    res.status(400).json({ error: "There is nothing on the claim to invoice." });
    return;
  }

  const existing = await db
    .select()
    .from(manpowerProposalsTable)
    .where(
      and(
        eq(manpowerProposalsTable.contractId, id),
        eq(manpowerProposalsTable.category, "invoice"),
      ),
    );
  const byKey = new Map(
    existing.map((r) => [`${r.workerName ?? ""}::${r.rateType ?? ""}`, r]),
  );

  const seen = new Set<string>();
  for (const l of lines) {
    const key = `${l.workerName ?? ""}::${l.rateType}`;
    seen.add(key);
    const match = byKey.get(key);
    const values = {
      parentPosition: l.parentPosition,
      itemCode: l.itemCode ?? null,
      qty: "1",
      uom: "Pax",
      duration: l.unitQty.toFixed(2),
      durationUnit: l.durationUnit ?? "",
      unitPrice: l.unitPrice.toFixed(2),
      totalAmount: l.totalPrice.toFixed(2),
      position: l.parentPosition,
      contractItem: l.parentPosition,
      contractItemRate: l.unitPrice.toFixed(2),
    };
    if (match) {
      if (match.isManuallyEdited) continue; // protected, same as the MCS sync
      await db
        .update(manpowerProposalsTable)
        .set(values)
        .where(eq(manpowerProposalsTable.id, match.id));
    } else {
      await db.insert(manpowerProposalsTable).values({
        contractId: id,
        category: "invoice",
        workerName: l.workerName ?? "",
        rateType: l.rateType,
        isManuallyEdited: false,
        ...values,
      });
    }
  }

  // Auto-synced rows with no matching claim line are stale; hand-edited ones
  // are the user's and stay.
  for (const row of existing) {
    const key = `${row.workerName ?? ""}::${row.rateType ?? ""}`;
    if (!seen.has(key) && !row.isManuallyEdited) {
      await db
        .delete(manpowerProposalsTable)
        .where(eq(manpowerProposalsTable.id, row.id));
    }
  }

  // Invoice Amount is the sum of the invoice lines that now exist, not of
  // the claim — a protected hand-edited line must count at its own figure.
  const finalLines = await db
    .select()
    .from(manpowerProposalsTable)
    .where(
      and(
        eq(manpowerProposalsTable.contractId, id),
        eq(manpowerProposalsTable.category, "invoice"),
      ),
    );
  const invoiceAmount = finalLines.reduce((s, r) => s + num(r.totalAmount), 0);

  // Approving the Payroll Summary is what closes the claim. It is the last
  // act on the claim screen — the figures have been checked, the payroll
  // report reconciles, and the lines have just been written to the invoice —
  // so the claim locks here rather than behind a second button that someone
  // would have to remember to press.
  const [updated] = await db
    .update(contractsTable)
    .set({
      invoiceAmount: invoiceAmount.toFixed(2),
      invoiceDate: contract.invoiceDate ?? new Date().toISOString().split("T")[0],
      claimStatus: "Approved",
      updatedAt: new Date(),
    })
    .where(eq(contractsTable.id, id))
    .returning();

  res.json({
    invoiceAmount: parseFloat(invoiceAmount.toFixed(2)),
    lines: finalLines.length,
    claimStatus: updated.claimStatus,
    claimRevision: updated.claimRevision,
  });
});

/**
 * `POST /api/contracts/:id/support-services-claim/statutory-lock`
 * body: `{ workerName, locked }`
 *
 * Locking freezes the worker's employer EPF/SOCSO/EIS at what they are right
 * now, on their payroll row; from then on neither the claim's Statutory
 * Contribution line nor the Payroll Summary moves, whatever happens to Basic
 * Salary and OT, until this is called again with `locked: false`, which
 * returns both to the live calculation.
 */
router.post(
  "/contracts/:id/support-services-claim/statutory-lock",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    if (!(await tablesReady(res))) return;
    if (!(await loadSupportServicesContract(id, res))) return;
    try {
      await assertUnlocked(id, "claim");
    } catch (err) {
      if (handleLocked(err, res)) return;
      throw err;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body["locked"] !== "boolean") {
      res.status(400).json({ error: "locked must be true or false" });
      return;
    }
    const locked = body["locked"];
    const claimName = body["workerName"] == null ? null : String(body["workerName"]);
    // Payroll rows store a nameless worker as "—", as the report shows it.
    const payrollName = claimName?.trim() || "—";

    if (!locked) {
      await db
        .update(supportServicesPayrollLinesTable)
        .set({ statutoryLocked: false })
        .where(
          and(
            eq(supportServicesPayrollLinesTable.contractId, id),
            eq(supportServicesPayrollLinesTable.workerName, payrollName),
          ),
        );
    } else {
      const line = (await readClaim(id)).find(
        (l) =>
          l.rateType === STATUTORY_RATE_TYPE &&
          workerKey(l.workerName) === workerKey(claimName),
      );
      if (!line?.statutory) {
        res.status(404).json({ error: "That worker has no Statutory Contribution line on this claim." });
        return;
      }
      if (line.statutoryLocked) {
        res.json({ ok: true });
        return;
      }
      const frozen = {
        emplyrEpf: line.statutory.epf.toFixed(2),
        emplyrSocso: line.statutory.socso.toFixed(2),
        emplyrEis: line.statutory.eis.toFixed(2),
        statutoryLocked: true,
      };
      await db
        .insert(supportServicesPayrollLinesTable)
        .values({ contractId: id, workerName: payrollName, ...frozen })
        .onConflictDoUpdate({
          target: [
            supportServicesPayrollLinesTable.contractId,
            supportServicesPayrollLinesTable.workerName,
          ],
          set: { ...frozen, updatedAt: new Date() },
        });
    }
    res.json({ ok: true });
  },
);

/* ── Payroll Summary Report ────────────────────────────────────────────── */

const ADJ = (v: unknown): { label: string; amount: number }[] =>
  Array.isArray(v)
    ? v
        .filter((a): a is Record<string, unknown> => !!a && typeof a === "object")
        .map((a) => ({ label: String(a.label ?? ""), amount: num(a.amount) }))
    : [];

/**
 * The report, assembled per worker from the claim plus that worker's stored
 * payroll figures. Everything the claim supplies — name, total salary, the
 * two OT amounts — is read here rather than stored, so the report can never
 * disagree with the claim it summarises.
 */
router.get("/contracts/:id/support-services-payroll", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  if (!(await tablesReady(res))) return;
  const contract = await loadSupportServicesContract(id, res);
  if (!contract) return;

  const claim = await readClaim(id);
  const ages = await agesByWorker(contract);
  const stored = await db
    .select()
    .from(supportServicesPayrollLinesTable)
    .where(eq(supportServicesPayrollLinesTable.contractId, id));
  const storedByWorker = new Map(stored.map((p) => [p.workerName, p]));

  // One report row per worker on the claim, in claim order.
  const order: string[] = [];
  const claimByWorker = new Map<string, typeof claim>();
  for (const l of claim) {
    const w = l.workerName ?? "—";
    if (!claimByWorker.has(w)) {
      claimByWorker.set(w, []);
      order.push(w);
    }
    claimByWorker.get(w)!.push(l);
  }

  const amountOf = (ls: typeof claim, rateType: string) =>
    ls.filter((l) => l.rateType === rateType).reduce((s, l) => s + l.totalPrice, 0);

  const rows = order.map((worker, i) => {
    const ls = claimByWorker.get(worker)!;
    const p = storedByWorker.get(worker);

    // From the claim — read-only in the report.
    //
    // The Basic Salary column is the salary as keyed on the claim, before
    // its deduction — also what the OT rate is worked from. The claim's
    // deduction then sits in the Deductions column as a fixed line, so Nett
    // Wages still comes to what the claim bills. Lines keyed before the
    // salary/deduction pair existed use their claimed amount, which is the
    // same thing with nothing deducted.
    const claimedBasic = amountOf(ls, "Basic Salary");
    const totSal = ls
      .filter((l) => l.rateType === "Basic Salary")
      .reduce((s, l) => s + (l.basicGross ?? l.totalPrice), 0);
    const basicSalary = totSal;
    const claimDeduction = Math.max(0, totSal - claimedBasic);
    // Its reasons, when it came from ticked HR items and still adds up to
    // them; otherwise the report shows it as one unnamed deduction.
    const itemised = ls
      .filter((l) => l.rateType === "Basic Salary")
      .flatMap((l) => l.basicDeductionItems ?? []);
    const claimDeductionItems =
      itemised.length > 0 &&
      Math.abs(itemised.reduce((t, it) => t + num(it.amount), 0) - claimDeduction) < 0.01
        ? itemised
        : null;
    const ot15 = amountOf(ls, "Normal OT Hours");
    const ot20 = amountOf(ls, "Sun/PH OT Hours");
    const position = ls[0]?.parentPosition ?? "";

    const extraAdditions = ADJ(p?.additions);
    const deductions = ADJ(p?.deductions);
    const additionsTotal =
      ot15 + ot20 + extraAdditions.reduce((s, a) => s + a.amount, 0);
    const deductionsTotal =
      claimDeduction + deductions.reduce((s, a) => s + a.amount, 0);

    const empEpf = num(p?.empEpf);
    const empSocso = num(p?.empSocso);
    const empEis = num(p?.empEis);
    const pcb = num(p?.pcb);
    const cp38 = num(p?.cp38);
    const zakat = num(p?.zakat);
    const hrdf = num(p?.hrdf);

    // Employer EPF/SOCSO/EIS are calculated from this worker's own Basic
    // Salary and OT, by the same rules that drive the claim's Statutory
    // Contribution line — the two documents must never disagree, and neither
    // is a place to type a contribution by hand. A locked worker (the lock
    // beside that claim line) keeps the figures frozen when it was set.
    // On the salary after its deduction, as the claim's own line is.
    const statutory = claimStatutoryFor(
      claimedBasic,
      ot15 + ot20,
      ages.get(workerKey(worker)) ?? null,
    );
    const statutoryLocked = p?.statutoryLocked ?? false;
    const emplyrEpf = statutoryLocked ? num(p?.emplyrEpf) : statutory.epf;
    const emplyrSocso = statutoryLocked ? num(p?.emplyrSocso) : statutory.socso;
    const emplyrEis = statutoryLocked ? num(p?.emplyrEis) : statutory.eis;

    // The report shows employer contributions only — the employee side, PCB,
    // CP38, Zakat and HRDF were dropped from it, so nothing of theirs is
    // allowed to move these two derived figures either. The columns are still
    // stored and still round-trip through PUT; they simply do not report.
    const gross = totSal + additionsTotal - deductionsTotal;
    const nettWages = gross;
    const totalCost = gross + emplyrEpf + emplyrSocso + emplyrEis;

    const r2 = (n: number) => parseFloat(n.toFixed(2));
    return {
      no: i + 1,
      workerName: worker,
      position,
      empCode: p?.empCode ?? "",
      totSal: r2(totSal),
      basicSalary: r2(basicSalary),
      claimDeduction: r2(claimDeduction),
      claimDeductionItems,
      ot15: r2(ot15),
      ot20: r2(ot20),
      extraAdditions,
      deductions,
      additionsTotal: r2(additionsTotal),
      deductionsTotal: r2(deductionsTotal),
      empEpf, empSocso, empEis, pcb, cp38, zakat,
      emplyrEpf, emplyrSocso, emplyrEis, hrdf,
      statutory,
      statutoryLocked,
      nettWages: r2(nettWages),
      totalCost: r2(totalCost),
    };
  });

  const sum = (pick: (r: (typeof rows)[number]) => number) =>
    parseFloat(rows.reduce((s, r) => s + pick(r), 0).toFixed(2));

  res.json({
    rows,
    totals: {
      totSal: sum((r) => r.totSal),
      additionsTotal: sum((r) => r.additionsTotal),
      deductionsTotal: sum((r) => r.deductionsTotal),
      empEpf: sum((r) => r.empEpf),
      empSocso: sum((r) => r.empSocso),
      empEis: sum((r) => r.empEis),
      pcb: sum((r) => r.pcb),
      cp38: sum((r) => r.cp38),
      zakat: sum((r) => r.zakat),
      nettWages: sum((r) => r.nettWages),
      emplyrEpf: sum((r) => r.emplyrEpf),
      emplyrSocso: sum((r) => r.emplyrSocso),
      emplyrEis: sum((r) => r.emplyrEis),
      hrdf: sum((r) => r.hrdf),
      totalCost: sum((r) => r.totalCost),
    },
  });
});

/** Upsert one worker's payroll figures. Keyed on the worker, not a row id. */
router.put("/contracts/:id/support-services-payroll", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  if (!(await tablesReady(res))) return;
  if (!(await loadSupportServicesContract(id, res))) return;
  // The Payroll Summary Report is part of the approved claim — its earnings
  // columns are read straight off the claim lines — so it locks with it.
  try {
    await assertUnlocked(id, "claim");
  } catch (err) {
    if (handleLocked(err, res)) return;
    throw err;
  }

  const b = (req.body ?? {}) as Record<string, unknown>;
  const workerName = String(b.workerName ?? "").trim();
  if (!workerName) {
    res.status(400).json({ error: "workerName is required" });
    return;
  }

  const values = {
    contractId: id,
    workerName,
    empCode: b.empCode != null ? String(b.empCode) : null,
    empEpf: num(b.empEpf).toFixed(2),
    empSocso: num(b.empSocso).toFixed(2),
    empEis: num(b.empEis).toFixed(2),
    pcb: num(b.pcb).toFixed(2),
    cp38: num(b.cp38).toFixed(2),
    zakat: num(b.zakat).toFixed(2),
    // Employer EPF/SOCSO/EIS are not written here: they are calculated on
    // read, and stored only by the statutory lock, which a row save sent
    // from a stale screen must not overwrite.
    hrdf: num(b.hrdf).toFixed(2),
    additions: ADJ(b.additions),
    deductions: ADJ(b.deductions),
  };

  const [row] = await db
    .insert(supportServicesPayrollLinesTable)
    .values(values)
    .onConflictDoUpdate({
      target: [
        supportServicesPayrollLinesTable.contractId,
        supportServicesPayrollLinesTable.workerName,
      ],
      set: { ...values, updatedAt: new Date() },
    })
    .returning();

  res.json(row);
});

/* ── Referring a claim line to the HR Payroll Summary ──────────────────── */
//
// The HR Payroll Summary (`hr_payroll_summary_lines`) is the payroll ledger:
// one row per worker per calendar month, keyed in or read off a payroll PDF.
// This claim is a different thing — what a client is billed for an SRF — and
// the two are deliberately not joined. What follows is the one bridge across:
// a person can pull a month's actual payroll onto their claim line, having
// seen it first, rather than retyping the figures out of another screen.

/** The worker names on this SRF's roster, with their manpower ids. */
async function rosterFor(contract: { id: number; parentContractId: number | null }) {
  return db
    .select({ id: manpowerTable.id, name: manpowerTable.name })
    .from(manpowerTable)
    .where(
      and(
        eq(manpowerTable.contractId, contract.parentContractId ?? contract.id),
        isNull(manpowerTable.discardedAt),
      ),
    );
}

/**
 * Which manpower records a claim's worker name refers to.
 *
 * An exact token match wins outright; only if there is none does a partial
 * match count, and then only when it is unambiguous. Returning several ids is
 * deliberate: a worker registered twice on one contract has payroll under
 * both, and hiding one would hide a month.
 */
function resolveWorker(
  workerName: string | null,
  roster: { id: number; name: string | null }[],
): number[] {
  const key = nameKey(workerName);
  if (!key) return [];
  const exact = roster.filter((p) => nameKey(p.name) === key);
  if (exact.length > 0) return exact.map((p) => p.id);
  return roster.filter((p) => namesOverlap(workerName, p.name)).map((p) => p.id);
}

const ADJ_TOTAL = (list: HrPayrollAdjustment[] | null) =>
  (list ?? []).reduce((t, a) => t + Math.abs(num(a.amount)), 0);

/**
 * `GET /api/contracts/:id/support-services-claim/payroll-months?worker=NAME`
 *
 * The HR Payroll Summary months this worker actually has figures in — only
 * those, because a month with nothing keyed in has nothing to bring across
 * and offering it would just be a dead end. Newest first: a claim is nearly
 * always being made for the month just gone.
 */
router.get(
  "/contracts/:id/support-services-claim/payroll-months",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const worker = String(req.query["worker"] ?? "").trim();
    if (!worker) {
      res.status(400).json({ error: "A ?worker name is required" });
      return;
    }
    if (!(await tablesReady(res))) return;
    const contract = await loadSupportServicesContract(id, res);
    if (!contract) return;

    const roster = await rosterFor(contract);
    const manpowerIds = resolveWorker(worker, roster);
    if (manpowerIds.length === 0) {
      // Not an error: the claim carries whatever name the quotation carried,
      // and a worker who never made it onto the roster simply has no payroll.
      res.json({ worker, matched: false, months: [] });
      return;
    }

    const ages = await agesByWorker(contract);
    const age = ages.get(workerKey(worker)) ?? null;

    const rows = await db
      .select()
      .from(hrPayrollSummaryLinesTable)
      .where(inArray(hrPayrollSummaryLinesTable.manpowerId, manpowerIds))
      .orderBy(
        desc(hrPayrollSummaryLinesTable.periodYear),
        desc(hrPayrollSummaryLinesTable.periodMonth),
      );

    const months = rows.map((r) => {
      const basic = num(r.basicSalary);
      const otNormal = num(r.otNormal);
      const otSunPh = num(r.otSunPh);
      const additions = ADJ_TOTAL(r.additions);
      const deductions = ADJ_TOTAL(r.deductions);
      const gross = basic + otNormal + otSunPh + additions - deductions;
      return {
        year: r.periodYear,
        month: r.periodMonth,
        manpowerId: r.manpowerId,
        empCode: r.empCode,
        basicSalary: round2(basic),
        otNormal: round2(otNormal),
        otSunPh: round2(otSunPh),
        additions: r.additions ?? [],
        deductions: r.deductions ?? [],
        additionsTotal: round2(additions),
        deductionsTotal: round2(deductions),
        gross: round2(gross),
        // What HR actually paid out, for comparison only — the claim never
        // bills these figures.
        payrollEmployer: {
          epf: round2(num(r.emplyrEpf)),
          socso: round2(num(r.emplyrSocso)),
          eis: round2(num(r.emplyrEis)),
          hrdf: round2(num(r.hrdf)),
          total: round2(
            num(r.emplyrEpf) + num(r.emplyrSocso) + num(r.emplyrEis) + num(r.hrdf),
          ),
        },
        // What the claim's Statutory Contribution line will read once these
        // figures land on it. Computed the only way the claim ever computes
        // it — off the published tables — so the preview shows the number
        // that will actually appear, not the one HR paid.
        claimStatutory: claimStatutoryFor(basic, otNormal + otSunPh, age),
        importedFrom: r.importedFrom,
        importedAt: r.importedAt ? r.importedAt.toISOString() : null,
        updatedAt: r.updatedAt.toISOString(),
      };
    });

    res.json({ worker, matched: true, age, months });
  },
);

/**
 * `POST /api/contracts/:id/support-services-claim/apply-payroll`
 * body: `{ worker, year, month }`
 *
 * Writes the month's Basic Salary and the two OT figures onto that worker's
 * claim lines. **Statutory Contribution is not written** — the claim derives
 * it from Basic Salary and OT on every read, so it follows from these three
 * on its own; writing it would put a second, staler copy of the same number
 * in the database. That is also why the figure the claim ends up billing is
 * the published-table one and not whatever HR actually remitted.
 */
router.post(
  "/contracts/:id/support-services-claim/apply-payroll",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    if (!(await tablesReady(res))) return;
    const contract = await loadSupportServicesContract(id, res);
    if (!contract) return;
    try {
      await assertUnlocked(id, "claim");
    } catch (err) {
      if (handleLocked(err, res)) return;
      throw err;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const worker = String(body["worker"] ?? "").trim();
    const year = Number(body["year"]);
    const month = Number(body["month"]);
    if (!worker || !Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      res.status(400).json({ error: "worker, year and month are required" });
      return;
    }

    const roster = await rosterFor(contract);
    const manpowerIds = resolveWorker(worker, roster);
    if (manpowerIds.length === 0) {
      res.status(404).json({
        error: `${worker} is not on this contract's manpower roster, so there is no payroll to pull.`,
      });
      return;
    }

    const [line] = await db
      .select()
      .from(hrPayrollSummaryLinesTable)
      .where(
        and(
          inArray(hrPayrollSummaryLinesTable.manpowerId, manpowerIds),
          eq(hrPayrollSummaryLinesTable.periodYear, year),
          eq(hrPayrollSummaryLinesTable.periodMonth, month),
        ),
      )
      .limit(1);
    if (!line) {
      res.status(404).json({
        error: "That month has no payroll figures for this worker.",
      });
      return;
    }

    const claimLines = await db
      .select()
      .from(supportServicesClaimLinesTable)
      .where(eq(supportServicesClaimLinesTable.contractId, id));
    const mine = claimLines.filter((l) => workerKey(l.workerName) === workerKey(worker));
    if (mine.length === 0) {
      res.status(404).json({ error: `${worker} has no lines on this claim.` });
      return;
    }

    // Money goes in as the quantity against the line's own unit price — the
    // same convention the OT and prorate calculators already write with, so a
    // line carrying a real rate instead of RM1 still lands on the right total.
    /**
     * The HR deduction items picked in the preview, by their position in the
     * month's `deductions` list, become the Basic Salary line's deduction.
     * Picked rather than totalled: HR's list can hold things that are not a
     * cut to the salary being billed (an advance, a loan repayment). Absent
     * from the body, the claim keeps the deduction it already has.
     */
    const picked = body["deductionItems"];
    let hrDeduction: number | null = null;
    let hrPickedItems: { label: string; amount: number }[] | null = null;
    if (picked !== undefined) {
      if (!Array.isArray(picked) || !picked.every((i) => Number.isInteger(i))) {
        res.status(400).json({ error: "deductionItems must be a list of item positions" });
        return;
      }
      const items = line.deductions ?? [];
      const unknown = (picked as number[]).filter((i) => i < 0 || i >= items.length);
      if (unknown.length > 0) {
        res.status(400).json({
          error: "That payroll month's deductions have changed — reopen it and pick again.",
        });
        return;
      }
      hrPickedItems = [...new Set(picked as number[])]
        .sort((a, b) => a - b)
        .map((i) => ({
          label: String(items[i]!.label ?? "").trim() || "Deduction",
          amount: round2(Math.abs(num(items[i]!.amount))),
        }));
      hrDeduction = round2(hrPickedItems.reduce((t, it) => t + it.amount, 0));
      if (hrDeduction > num(line.basicSalary)) {
        res.status(400).json({
          error: "The picked deductions come to more than the Basic Salary.",
        });
        return;
      }
    }

    const amounts: Record<string, number> = {
      "Basic Salary": num(line.basicSalary),
      "Normal OT Hours": num(line.otNormal),
      "Sun/PH OT Hours": num(line.otSunPh),
    };

    const applied: { rateType: string; from: number; to: number }[] = [];
    const missing: string[] = [];
    for (const rateType of Object.keys(amounts)) {
      const target = mine.find((l) => l.rateType === rateType);
      if (!target) {
        // Reported, never invented: adding a line the quotation never carried
        // would put an unquoted item on a client's bill.
        missing.push(rateType);
        continue;
      }
      const price = num(target.unitPrice);
      // HR's Basic Salary is the salary as keyed; any deduction already on
      // the line still comes off it, so the claimed amount stays gross − it.
      const isBasic = rateType === "Basic Salary";
      const deduction = isBasic
        ? (hrDeduction ?? Math.min(num(target.basicDeduction), amounts[rateType]!))
        : 0;
      const claimed = amounts[rateType]! - deduction;
      const qty = round2(price > 0 ? claimed / price : claimed);
      if (
        qty === num(target.unitQty) &&
        (!isBasic ||
          (num(target.basicGross) === round2(amounts[rateType]!) &&
            num(target.basicDeduction) === deduction &&
            hrPickedItems === null))
      )
        continue;
      await db
        .update(supportServicesClaimLinesTable)
        .set({
          unitQty: qty.toFixed(2),
          ...(isBasic
            ? {
                basicGross: amounts[rateType]!.toFixed(2),
                basicDeduction: deduction.toFixed(2),
                // Picked items replace the old ones; none picked, no items.
                ...(hrPickedItems !== null
                  ? { basicDeductionItems: hrPickedItems.length > 0 ? hrPickedItems : null }
                  : {}),
              }
            : {}),
        })
        .where(eq(supportServicesClaimLinesTable.id, target.id));
      applied.push({
        rateType,
        from: round2(num(target.unitQty) * (price > 0 ? price : 1)),
        to: round2(amounts[rateType]!),
      });
    }

    const lines = await readClaim(id);
    res.json({
      applied,
      missing,
      source: { year, month },
      lines,
      total: parseFloat(lines.reduce((s, l) => s + l.totalPrice, 0).toFixed(2)),
    });
  },
);

export default router;
