import { Router, type IRouter } from "express";
import { eq, and, desc, asc, sql, inArray, ilike, or } from "drizzle-orm";
import {
  db,
  contractsTable,
  transmittalsTable,
  transmittalItemsTable,
  insertTransmittalSchema,
  transmittalNoPrefix,
  transmittalMonthYear,
  type Transmittal,
  type TransmittalItem,
} from "@workspace/db";
import { canAdministerContracts } from "../middlewares/auth";

/**
 * SRF Submission Transmittals.
 *
 * The number is `Lenog-TRS-MP-<CTR>-MMYY-XXX`. Because the CTR reference is
 * inside it, the sequence is **per contract**, and it restarts every January
 * — the same annual reset the Quotation Running Number register uses.
 */
const router: IRouter = Router();

const displayName = (user?: { firstName?: string; lastName?: string }) =>
  [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();

type TransmittalWithItems = Transmittal & { items: TransmittalItem[] };

/** Attaches each transmittal's items in one extra query rather than N. */
async function withItems(rows: Transmittal[]): Promise<TransmittalWithItems[]> {
  if (rows.length === 0) return [];
  const items = await db
    .select()
    .from(transmittalItemsTable)
    .where(
      inArray(
        transmittalItemsTable.transmittalId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(transmittalItemsTable.sortOrder), asc(transmittalItemsTable.id));

  const byTransmittal = new Map<number, TransmittalItem[]>();
  for (const item of items) {
    const list = byTransmittal.get(item.transmittalId);
    if (list) list.push(item);
    else byTransmittal.set(item.transmittalId, [item]);
  }
  return rows.map((r) => ({ ...r, items: byTransmittal.get(r.id) ?? [] }));
}

/**
 * Every transmittal raised under one contract, newest first.
 *
 * Scoped to the contract because the number is: a transmittal belongs to the
 * contract whose CTR reference it prints. The cross-contract question ("which
 * transmittal was this SRF on?") is the search endpoint below, which is not
 * scoped — otherwise it could only be asked by someone who already knew the
 * answer.
 */
router.get("/contracts/:id/transmittals", async (req, res): Promise<void> => {
  const contractId = Number(req.params.id);
  if (!Number.isInteger(contractId)) {
    res.status(400).json({ error: "Invalid contract id" });
    return;
  }
  const rows = await db
    .select()
    .from(transmittalsTable)
    .where(eq(transmittalsTable.contractId, contractId))
    .orderBy(desc(transmittalsTable.id));
  res.json(await withItems(rows));
});

/**
 * `GET /transmittals/search?srf=SRF-0042`
 *
 * Which transmittals carry this SRF, across every contract. Matches the
 * snapshotted reference rather than joining the SRF row, so it still finds a
 * transmittal whose SRF was later renamed or discarded — which is exactly
 * when someone needs to look it up.
 */
router.get("/transmittals/search", async (req, res): Promise<void> => {
  const term = String(req.query.srf ?? "").trim();
  if (!term) {
    res.status(400).json({ error: "A search term is required" });
    return;
  }
  const hits = await db
    .selectDistinct({ transmittalId: transmittalItemsTable.transmittalId })
    .from(transmittalItemsTable)
    .where(
      or(
        ilike(transmittalItemsTable.srfReference, `%${term}%`),
        ilike(transmittalItemsTable.ctrNumber, `%${term}%`),
        ilike(transmittalItemsTable.poNo, `%${term}%`),
        ilike(transmittalItemsTable.invoiceNo, `%${term}%`),
      ),
    );
  if (hits.length === 0) {
    res.json([]);
    return;
  }
  const rows = await db
    .select()
    .from(transmittalsTable)
    .where(
      inArray(
        transmittalsTable.id,
        hits.map((h) => h.transmittalId),
      ),
    )
    .orderBy(desc(transmittalsTable.id));

  // The contract each one belongs to, so a hit found from another contract
  // says where it lives rather than just naming a number.
  const contracts = await db
    .select({
      id: contractsTable.id,
      ctrNumber: contractsTable.ctrNumber,
      description: contractsTable.description,
    })
    .from(contractsTable)
    .where(
      inArray(
        contractsTable.id,
        [...new Set(rows.map((r) => r.contractId))],
      ),
    );
  const byId = new Map(contracts.map((c) => [c.id, c]));

  const withRows = await withItems(rows);
  res.json(
    withRows.map((t) => ({
      ...t,
      contract: byId.get(t.contractId) ?? null,
    })),
  );
});

router.get("/transmittals/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [row] = await db
    .select()
    .from(transmittalsTable)
    .where(eq(transmittalsTable.id, id));
  if (!row) {
    res.status(404).json({ error: "Transmittal not found" });
    return;
  }
  const [withRow] = await withItems([row]);
  res.json(withRow);
});

/**
 * Issue a transmittal under a contract.
 *
 * The running number is allocated from `MAX(running_number) + 1` within this
 * contract *and* this year, in the insert statement itself, so two people
 * issuing at the same moment cannot read the same maximum. The unique
 * constraint on (contract, year, number) is the backstop.
 *
 * The CTR reference is taken from the contract at this moment and stored on
 * the row: it is printed on a document the client keeps, and renaming the
 * contract later must not restate a reference already handed over.
 */
router.post("/contracts/:id/transmittals", async (req, res): Promise<void> => {
  const contractId = Number(req.params.id);
  if (!Number.isInteger(contractId)) {
    res.status(400).json({ error: "Invalid contract id" });
    return;
  }
  const [contract] = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.id, contractId));
  if (!contract) {
    res.status(404).json({ error: "Contract not found" });
    return;
  }

  const parsed = insertTransmittalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { issuedDate, remark, items } = parsed.data;

  // MMYY comes from the issue date, not from today: a sheet dated last month
  // must carry last month's stamp.
  const issued = new Date(`${issuedDate}T00:00:00`);
  if (Number.isNaN(issued.getTime())) {
    res.status(400).json({ error: "Invalid issue date" });
    return;
  }
  const monthYear = transmittalMonthYear(issued);
  const seriesYear = issued.getFullYear();
  const ctrReference = contract.ctrNumber;

  const next = sql`(SELECT COALESCE(MAX(${transmittalsTable.runningNumber}), 0) + 1
                    FROM ${transmittalsTable}
                    WHERE ${transmittalsTable.contractId} = ${contractId}
                      AND ${transmittalsTable.seriesYear} = ${seriesYear})`;

  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(transmittalsTable)
      .values({
        contractId,
        runningNumber: next,
        monthYear,
        seriesYear,
        ctrReference,
        issuedDate,
        remark: remark ?? null,
        // Formatted from the same expression that allocates the sequence, so
        // the printed number and the running number cannot drift apart.
        transmittalNo: sql`${transmittalNoPrefix(ctrReference, monthYear)} || LPAD((${next})::text, 3, '0')`,
        createdBy: displayName(req.user) || req.user?.email || null,
        createdById: req.user?.id ?? null,
      })
      .returning();

    if (!row) throw new Error("Failed to create transmittal");

    await tx.insert(transmittalItemsTable).values(
      items.map((item: any, i: number) => ({
        ...(item as any),
        transmittalId: row.id,
        sortOrder: item.sortOrder ?? i + 1,
      })),
    );
    return row;
  });

  const [full] = await withItems([created]);
  res.status(201).json(full);
});

/** The document's own fields. The number and its rows are not editable. */
router.patch("/transmittals/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(transmittalsTable)
    .where(eq(transmittalsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Transmittal not found" });
    return;
  }
  const remark =
    req.body?.remark === undefined
      ? existing.remark
      : req.body.remark === null || String(req.body.remark).trim() === ""
        ? null
        : String(req.body.remark);

  const [updated] = await db
    .update(transmittalsTable)
    .set({ remark })
    .where(eq(transmittalsTable.id, id))
    .returning();
  const [full] = await withItems([updated!]);
  res.json(full);
});

/**
 * Super admins only.
 *
 * The number is **not reissued** — the sequence keeps its gap, exactly as the
 * CAPA register does, because the deleted number was printed on a document
 * that may already be in someone's hands. Allocation reads `MAX + 1`, so
 * deleting the newest one does free that number for reuse; deleting one from
 * the middle leaves the gap permanently. The SRFs on it simply become
 * un-transmitted and can go on a new sheet.
 */
router.delete("/transmittals/:id", async (req, res): Promise<void> => {
  if (!req.user || !canAdministerContracts(req.user)) {
    res.status(403).json({
      error: "Deleting a transmittal is restricted to super admins.",
    });
    return;
  }
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deleted] = await db
    .delete(transmittalsTable)
    .where(eq(transmittalsTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Transmittal not found" });
    return;
  }
  res.json({ ok: true });
});

export default router;
