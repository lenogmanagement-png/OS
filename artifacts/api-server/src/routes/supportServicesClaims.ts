import { Router, type IRouter, type Response } from "express";
import { eq, and, asc, sql, isNull } from "drizzle-orm";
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
} from "@workspace/db";
import {
  socsoEmployer,
  socsoCategoryFor,
  eisEmployer,
  CONTRIBUTION_CEILING,
  type ContributionBand,
  type SocsoCategory,
} from "../lib/statutoryTables";

const router: IRouter = Router();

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

/* ── Employer statutory contributions ──────────────────────────────────── */

/**
 * How the three employer contributions are reached:
 *
 *   EPF   — a percentage of Basic Salary only. 13%, or 12% where the monthly
 *           salary is above RM5,000, or 4% from age 60.
 *   SOCSO — read off the published Act 4 contribution table on Basic Salary
 *           + OT. Category 1 under 60, Category 2 from 60.
 *   EIS   — read off the published Act 800 contribution table, same wage.
 *
 * **Only EPF is a percentage.** SOCSO and EIS are stepped tables — the wage
 * falls in a band and the band names a fixed ringgit amount — and they used
 * to be approximated here as 1.75%/1.25% and 0.2% of the capped wage. That
 * approximation overstated every salary, because the published amount is
 * struck off the middle of its band rather than the top. See
 * `lib/statutoryTables.ts`, which holds both tables and the documents they
 * were transcribed from.
 *
 * Age comes from the worker's `employees` record through the contract's
 * manpower roster; where it cannot be resolved the under-60 basis applies,
 * which is the same answer as before ages were consulted at all.
 */
const EPF_RATE = 0.13;
const EPF_RATE_ABOVE_THRESHOLD = 0.12;
const EPF_RATE_SENIOR = 0.04;
const EPF_SALARY_THRESHOLD = 5000;
const SENIOR_AGE = 60;

export type Statutory = {
  epf: number;
  socso: number;
  eis: number;
  total: number;
  /** What went into it, so the UI can explain the figure rather than assert it. */
  basic: number;
  ot: number;
  /** Basic + OT after the RM6,000 ceiling — the SOCSO and EIS base. */
  cappedWages: number;
  epfRate: number;
  /** 1 = under 60, 2 = 60 and over (no Invalidity Scheme). */
  socsoCategory: SocsoCategory;
  /** The table band the wage was read from — null where there are no wages. */
  socsoBand: ContributionBand | null;
  eisBand: ContributionBand | null;
  age: number | null;
};

function statutoryFor(basic: number, ot: number, age: number | null): Statutory {
  const senior = age != null && age >= SENIOR_AGE;
  const epfRate = senior
    ? EPF_RATE_SENIOR
    : basic > EPF_SALARY_THRESHOLD
      ? EPF_RATE_ABOVE_THRESHOLD
      : EPF_RATE;
  const socsoCategory = socsoCategoryFor(age, SENIOR_AGE);
  const cappedWages = Math.min(basic + ot, CONTRIBUTION_CEILING);

  const socsoBand = socsoEmployer(cappedWages, socsoCategory);
  const eisBand = eisEmployer(cappedWages);
  const epf = round2(basic * epfRate);
  const socso = socsoBand?.employer ?? 0;
  const eis = eisBand?.employer ?? 0;
  return {
    epf,
    socso,
    eis,
    total: round2(epf + socso + eis),
    basic: round2(basic),
    ot: round2(ot),
    cappedWages: round2(cappedWages),
    epfRate,
    socsoCategory,
    socsoBand,
    eisBand,
    age,
  };
}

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
 * The claim as the client sees it.
 *
 * The Statutory Contribution line is **derived, not typed**: it is EPF +
 * SOCSO + EIS on the Basic Salary and OT lines standing above it, recomputed
 * on every read so it can never fall out of step with them. The stored
 * quantity on that row is ignored; the figure that reaches the invoice is
 * this one, because the invoice sync reads through here too.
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
    totalPrice: round2(lineTotal(l)),
    statutory: null as Statutory | null,
  }));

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
    const st = statutoryFor(
      sum((l) => l.rateType === "Basic Salary"),
      sum((l) => OT_RATE_TYPES.includes(l.rateType)),
      ages.get(key) ?? null,
    );
    statutoryLine.statutory = st;
    statutoryLine.totalPrice = st.total;
    // Same convention the calculators use: the money is the quantity, against
    // whatever unit price the line carries (RM1 on a quoted statutory line).
    statutoryLine.unitQty = round2(
      statutoryLine.unitPrice > 0 ? st.total / statutoryLine.unitPrice : st.total,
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

  // Quantity is the only thing this endpoint writes. Position and rate come
  // from the quotation and are not the claim's to change.
  const raw = (req.body ?? {}).unitQty;
  const qty = Number(raw);
  if (!Number.isFinite(qty) || qty < 0) {
    res.status(400).json({ error: "unitQty must be a non-negative number" });
    return;
  }

  const [updated] = await db
    .update(supportServicesClaimLinesTable)
    .set({ unitQty: qty.toFixed(2) })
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

  if (contract.invoiceStatus === "Approved" && req.user?.role !== "super_admin") {
    res.status(403).json({
      error: "This invoice is approved and locked. Start a new revision, or ask a super admin to override.",
    });
    return;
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

  await db
    .update(contractsTable)
    .set({
      invoiceAmount: invoiceAmount.toFixed(2),
      invoiceDate: contract.invoiceDate ?? new Date().toISOString().split("T")[0],
      updatedAt: new Date(),
    })
    .where(eq(contractsTable.id, id));

  res.json({ invoiceAmount: parseFloat(invoiceAmount.toFixed(2)), lines: finalLines.length });
});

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
    const totSal = amountOf(ls, "Basic Salary");
    const ot15 = amountOf(ls, "Normal OT Hours");
    const ot20 = amountOf(ls, "Sun/PH OT Hours");
    const position = ls[0]?.parentPosition ?? "";

    const extraAdditions = ADJ(p?.additions);
    const deductions = ADJ(p?.deductions);
    const additionsTotal =
      ot15 + ot20 + extraAdditions.reduce((s, a) => s + a.amount, 0);
    const deductionsTotal = deductions.reduce((s, a) => s + a.amount, 0);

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
    // is a place to type a contribution by hand.
    const statutory = statutoryFor(totSal, ot15 + ot20, ages.get(workerKey(worker)) ?? null);
    const emplyrEpf = statutory.epf;
    const emplyrSocso = statutory.socso;
    const emplyrEis = statutory.eis;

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
      ot15: r2(ot15),
      ot20: r2(ot20),
      extraAdditions,
      deductions,
      additionsTotal: r2(additionsTotal),
      deductionsTotal: r2(deductionsTotal),
      empEpf, empSocso, empEis, pcb, cp38, zakat,
      emplyrEpf, emplyrSocso, emplyrEis, hrdf,
      statutory,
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
    emplyrEpf: num(b.emplyrEpf).toFixed(2),
    emplyrSocso: num(b.emplyrSocso).toFixed(2),
    emplyrEis: num(b.emplyrEis).toFixed(2),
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

export default router;
