import { Router, type IRouter } from "express";
import { eq, desc, like } from "drizzle-orm";
import { db, quotationRunningNumbersTable } from "@workspace/db";

const router: IRouter = Router();

const PREFIX = "QT-MP"; // fixed — see note below if this ever needs to vary

function currentYearMonth(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  return `${yy}${mm}`;
}

function formatQuotationNo(yearMonth: string, runningNumber: number): string {
  return `${PREFIX}-${yearMonth}_${String(runningNumber).padStart(3, "0")}`;
}

// List every entry — newest first, for the registry page.
router.get("/quotation-running-numbers", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(quotationRunningNumbersTable)
    .orderBy(desc(quotationRunningNumbersTable.createdAt));
  res.json(rows);
});

// Generate the next running number for the current year+month, log it
// against the given SRF, and return the formatted quotation number — this
// is what Stage 2 calls to auto-fill a brand new quotation number.
router.post(
  "/quotation-running-numbers/generate",
  async (req, res): Promise<void> => {
    const srfReference = (req.body?.srfReference as string | undefined)?.trim();
    if (!srfReference) {
      res.status(400).json({ error: "srfReference is required" });
      return;
    }

    const yearMonth = currentYearMonth();
    const year = yearMonth.slice(0, 2); // "26" from "2607" — resets annually, not monthly
    const existing = await db
      .select({ runningNumber: quotationRunningNumbersTable.runningNumber })
      .from(quotationRunningNumbersTable)
      .where(like(quotationRunningNumbersTable.yearMonth, `${year}%`));

    const nextRunningNumber =
      existing.length === 0
        ? 1
        : Math.max(...existing.map((e) => e.runningNumber)) + 1;
    const quotationNo = formatQuotationNo(yearMonth, nextRunningNumber);

    const [row] = await db
      .insert(quotationRunningNumbersTable)
      .values({
        runningNumber: nextRunningNumber,
        yearMonth,
        srfReference,
        quotationNo,
      })
      .returning();

    res.status(201).json(row);
  },
);

// Manual entry — for backfilling quotation numbers that were issued before
// this registry existed, or for correcting/logging one by hand.
router.post("/quotation-running-numbers", async (req, res): Promise<void> => {
  const { runningNumber, srfReference, yearMonth, quotationNo } =
    req.body ?? {};
  if (!runningNumber || !srfReference || !yearMonth || !quotationNo) {
    res.status(400).json({
      error:
        "runningNumber, srfReference, yearMonth, and quotationNo are all required",
    });
    return;
  }
  const [row] = await db
    .insert(quotationRunningNumbersTable)
    .values({
      runningNumber: Number(runningNumber),
      srfReference: String(srfReference),
      yearMonth: String(yearMonth),
      quotationNo: String(quotationNo),
    })
    .returning();
  res.status(201).json(row);
});

// Remove an entry — e.g. a mistaken or duplicate log.
router.delete(
  "/quotation-running-numbers/:id",
  async (req, res): Promise<void> => {
    const id = parseInt(req.params["id"] as string, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [row] = await db
      .delete(quotationRunningNumbersTable)
      .where(eq(quotationRunningNumbersTable.id, id))
      .returning();
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.sendStatus(204);
  },
);

export default router;
