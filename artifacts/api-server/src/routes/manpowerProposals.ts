import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import { db, manpowerProposalsTable, contractsTable } from "@workspace/db";

const router: IRouter = Router();

function getRawId(req: { params: { id: string | string[] } }): string {
  return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
}

// Once a quotation/invoice is Approved, its line items are locked along
// with the summary value — editing a line item would otherwise silently
// bypass the lock via recomputeQuotationTotal below. A super admin can
// still make direct changes if genuinely needed.
async function categoryIsLocked(
  contractId: number,
  category: string,
): Promise<boolean> {
  const [contract] = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.id, contractId))
    .limit(1);
  if (!contract) return false;
  if (category === "quotation") return contract.quotationStatus === "Approved";
  if (category === "invoice") return contract.invoiceStatus === "Approved";
  return false;
}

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
    totalAmount: parseFloat(totalAmount.toFixed(2)),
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
  if (
    req.user?.role !== "super_admin" &&
    (await categoryIsLocked(contractId, category))
  ) {
    res
      .status(403)
      .json({
        error: `This ${category} is approved and locked. Start a new revision to change it, or ask a super admin to override.`,
      });
    return;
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
  if (
    req.user?.role !== "super_admin" &&
    (await categoryIsLocked(existing.contractId, existing.category))
  ) {
    res
      .status(403)
      .json({
        error: `This ${existing.category} is approved and locked. Start a new revision to change it, or ask a super admin to override.`,
      });
    return;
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
  if (
    req.user?.role !== "super_admin" &&
    (await categoryIsLocked(existing.contractId, existing.category))
  ) {
    res
      .status(403)
      .json({
        error: `This ${existing.category} is approved and locked. Start a new revision to change it, or ask a super admin to override.`,
      });
    return;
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
