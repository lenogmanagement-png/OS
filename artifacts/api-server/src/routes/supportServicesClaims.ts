import { Router, type IRouter, type Response } from "express";
import { eq, and, asc, sql } from "drizzle-orm";
import {
  db,
  contractsTable,
  manpowerProposalsTable,
  supportServicesClaimLinesTable,
  supportServicesPayrollLinesTable,
} from "@workspace/db";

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

async function readClaim(contractId: number) {
  const lines = await db
    .select()
    .from(supportServicesClaimLinesTable)
    .where(eq(supportServicesClaimLinesTable.contractId, contractId))
    .orderBy(asc(supportServicesClaimLinesTable.sortOrder), asc(supportServicesClaimLinesTable.id));
  return lines.map((l) => ({
    ...l,
    unitPrice: num(l.unitPrice),
    unitQty: num(l.unitQty),
    totalPrice: parseFloat(lineTotal(l).toFixed(2)),
  }));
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
        durationUnit: q.durationUnit ?? null,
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
    unitPrice: num(updated.unitPrice),
    unitQty: num(updated.unitQty),
    totalPrice: parseFloat(lineTotal(updated).toFixed(2)),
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
  if (!(await loadSupportServicesContract(id, res))) return;

  const claim = await readClaim(id);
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
    const emplyrEpf = num(p?.emplyrEpf);
    const emplyrSocso = num(p?.emplyrSocso);
    const emplyrEis = num(p?.emplyrEis);
    const hrdf = num(p?.hrdf);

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
