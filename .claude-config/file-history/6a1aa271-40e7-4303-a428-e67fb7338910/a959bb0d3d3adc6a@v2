import { Router, type IRouter } from "express";
import { eq, sql, desc } from "drizzle-orm";
import {
  db,
  oebtCapaReportsTable,
  insertOebtCapaReportSchema,
  capaNoFor,
} from "@workspace/db";
import { requireModule } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/oebt/capa", requireModule("oebt"));

/**
 * The CAPA log, oldest first — the paper log (LENOG-ISO-OPN-F06) is numbered
 * 1..n down the page in issue order, and the register mirrors it so the row
 * numbers match the document people already have.
 */
router.get("/oebt/capa", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(oebtCapaReportsTable)
    .orderBy(oebtCapaReportsTable.runningNumber);
  res.json(rows);
});

/**
 * Allocates the next CAPA number and inserts in one statement, so two reports
 * raised at the same moment cannot read the same maximum. `unique(running_number)`
 * is the backstop. Numbering is continuous across years, as the existing log runs.
 */
router.post("/oebt/capa", async (req, res): Promise<void> => {
  const parsed = insertOebtCapaReportSchema.safeParse({
    ...req.body,
    capaNo: "000",
    runningNumber: 0,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { capaNo: _c, runningNumber: _r, ...data } = parsed.data;

  const next = sql`(SELECT COALESCE(MAX(${oebtCapaReportsTable.runningNumber}), 0) + 1
                    FROM ${oebtCapaReportsTable})`;
  const [created] = await db
    .insert(oebtCapaReportsTable)
    .values({
      ...(data as any),
      runningNumber: next,
      // Derived from the same expression, so the printed number and the
      // sequence can never drift apart.
      capaNo: sql`LPAD((${next})::text, 3, '0')`,
    })
    .returning();
  res.status(201).json(created);
});

router.patch("/oebt/capa/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(oebtCapaReportsTable)
    .where(eq(oebtCapaReportsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  const parsed = insertOebtCapaReportSchema.safeParse({ ...existing, ...req.body });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  // The CAPA number is printed on the issued report and referenced in the
  // log, so an edit may correct anything except which record this is.
  const { capaNo: _c, runningNumber: _r, ...data } = parsed.data;
  const [updated] = await db
    .update(oebtCapaReportsTable)
    .set(data as any)
    .where(eq(oebtCapaReportsTable.id, id))
    .returning();
  res.json(updated);
});

/**
 * Restricted to super admins on the same reasoning as the other registers:
 * the row is the only record that this CAPA number was ever used, and the
 * numbering is not reissued.
 */
router.delete("/oebt/capa/:id", async (req, res): Promise<void> => {
  if (req.user?.role !== "super_admin") {
    res.status(403).json({
      error: "Deleting a CAPA record is restricted to super admins.",
    });
    return;
  }
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deleted] = await db
    .delete(oebtCapaReportsTable)
    .where(eq(oebtCapaReportsTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  res.json({ ok: true });
});

export default router;
