import { Router, type IRouter } from "express";
import { eq, and, isNull, isNotNull, desc } from "drizzle-orm";
import { db, manpowerTable, ageFromNric } from "@workspace/db";

const router: IRouter = Router();

function getRawId(req: { params: { id: string | string[] } }): string {
  return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
}

const toNumOrNull = (v: unknown): number | null =>
  v == null ? null : Number(v);

// Postgres numeric columns come back from the driver as strings (to avoid
// float precision loss) — convert them to real numbers before they ever
// reach the frontend, otherwise arithmetic like Claim Rate (item rate +
// markup) silently does string concatenation instead of addition.
function computeManpower(row: typeof manpowerTable.$inferSelect) {
  return {
    ...row,
    // Derived on every read, never stored — see ageFromNric.
    age: ageFromNric(row.nric),
    contractItemRate: toNumOrNull(row.contractItemRate),
    claimMarkup: toNumOrNull(row.claimMarkup),
    salary: toNumOrNull(row.salary),
    basicCosting: toNumOrNull(row.basicCosting),
    profitMargin: toNumOrNull(row.profitMargin),
  };
}

// List manpower for a contract
router.get("/contracts/:id/manpower", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const rows = await db
    .select()
    .from(manpowerTable)
    .where(
      and(
        eq(manpowerTable.contractId, contractId),
        isNull(manpowerTable.discardedAt),
      ),
    )
    .orderBy(manpowerTable.createdAt);
  res.json(rows.map(computeManpower));
});

// Create manpower record
router.post("/contracts/:id/manpower", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { discardedAt: _discardedAt, ...body } = req.body as Record<string, unknown>;
  const [row] = await db
    .insert(manpowerTable)
    .values({ ...body, contractId } as any)
    .returning();
  res.status(201).json(computeManpower(row));
});

// Update manpower record
router.patch("/manpower/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  // These handlers spread the body straight through, so the only guard
  // against an ordinary edit hiding a record is to drop the key here.
  const { discardedAt: _discardedAt, ...body } = req.body as Record<string, unknown>;
  const [row] = await db
    .update(manpowerTable)
    .set(body as any)
    .where(eq(manpowerTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(computeManpower(row));
});

// Delete manpower record
router.delete("/manpower/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [row] = await db
    .delete(manpowerTable)
    .where(eq(manpowerTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.sendStatus(204);
});

/**
 * Discard all manpower records for a contract.
 *
 * Soft, not a DELETE: every row in the batch gets the same `discardedAt`
 * stamp, which both hides it from the list and gives the undo something to
 * restore. Ids survive, so a Manpower Account still resolves its
 * `linkedManpowerId` after a restore.
 */
router.delete("/contracts/:id/manpower", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  // One shared timestamp for the whole batch — computed here, not per row,
  // so it identifies exactly this discard when restoring.
  const discardedAt = new Date();
  const discarded = await db
    .update(manpowerTable)
    .set({ discardedAt })
    .where(
      and(
        eq(manpowerTable.contractId, contractId),
        isNull(manpowerTable.discardedAt),
      ),
    )
    .returning({ id: manpowerTable.id });
  res.json({
    deleted: discarded.length,
    discardedAt: discardedAt.toISOString(),
  });
});

/**
 * Every discard still available to undo, newest first.
 *
 * All of them, not just the last one: a discard does not expire, so one made
 * an hour or a month ago is still restorable, and the UI needs the list to
 * offer them. `discardedAt`/`count` at the top level describe the most
 * recent batch, which is what the one-click undo restores.
 */
router.get("/contracts/:id/manpower/discarded", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const rows = await db
    .select({ discardedAt: manpowerTable.discardedAt })
    .from(manpowerTable)
    .where(
      and(
        eq(manpowerTable.contractId, contractId),
        isNotNull(manpowerTable.discardedAt),
      ),
    )
    .orderBy(desc(manpowerTable.discardedAt));

  const byBatch = new Map<string, number>();
  for (const r of rows) {
    const iso = r.discardedAt!.toISOString();
    byBatch.set(iso, (byBatch.get(iso) ?? 0) + 1);
  }
  const batches = [...byBatch].map(([discardedAt, count]) => ({ discardedAt, count }));

  res.json({
    batches,
    discardedAt: batches[0]?.discardedAt ?? null,
    count: batches[0]?.count ?? 0,
    totalDiscarded: rows.length,
  });
});

/**
 * Undo a discard. Restores one batch — the one named by `discardedAt`, or
 * the most recent if none is given. Restoring by batch rather than "every
 * discarded row" means undoing today's discard can't silently resurrect one
 * from last month.
 */
router.post("/contracts/:id/manpower/restore", async (req, res): Promise<void> => {
  const contractId = parseInt(getRawId(req));
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }

  const raw = (req.body ?? {}).discardedAt;
  let batch: Date;
  if (raw != null) {
    batch = new Date(String(raw));
    if (Number.isNaN(batch.getTime())) {
      res.status(400).json({ error: "discardedAt is not a valid timestamp" });
      return;
    }
  } else {
    const [latest] = await db
      .select({ discardedAt: manpowerTable.discardedAt })
      .from(manpowerTable)
      .where(
        and(
          eq(manpowerTable.contractId, contractId),
          isNotNull(manpowerTable.discardedAt),
        ),
      )
      .orderBy(desc(manpowerTable.discardedAt))
      .limit(1);
    if (!latest?.discardedAt) {
      res.status(404).json({ error: "There is nothing to restore." });
      return;
    }
    batch = latest.discardedAt;
  }

  const restored = await db
    .update(manpowerTable)
    .set({ discardedAt: null })
    .where(
      and(
        eq(manpowerTable.contractId, contractId),
        eq(manpowerTable.discardedAt, batch),
      ),
    )
    .returning({ id: manpowerTable.id });

  if (restored.length === 0) {
    res.status(404).json({ error: "That discard has already been restored." });
    return;
  }
  res.json({ restored: restored.length });
});

export default router;
