import { Router, type IRouter } from "express";
import { eq, sql, desc, isNull } from "drizzle-orm";
import {
  db,
  hrOfferLettersTable,
  insertHrOfferLetterSchema,
  offerLetterRefSeries,
  contractsTable,
} from "@workspace/db";
import {
  parseManualOurRef,
  OfferReferenceConflict,
  OfferReferenceAllocationConflict,
  isReferenceUniqueViolation,
} from "../lib/offerLetterReference";
import { requireModule } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hr/offer-letters", requireModule("hr_administration"));

/**
 * The whole register, newest first. Every letter type comes back in one list —
 * the register page filters them client-side, so the cards on its front page
 * share a single cached query rather than refetching per type.
 */
router.get("/hr/offer-letters", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: hrOfferLettersTable.id,
      manualOurRef: hrOfferLettersTable.manualOurRef,
      letterType: hrOfferLettersTable.letterType,
      refSeries: hrOfferLettersTable.refSeries,
      refYear: hrOfferLettersTable.refYear,
      runningNumber: hrOfferLettersTable.runningNumber,
      letterDate: hrOfferLettersTable.letterDate,
      employeeName: hrOfferLettersTable.employeeName,
      nric: hrOfferLettersTable.nric,
      address: hrOfferLettersTable.address,
      position: hrOfferLettersTable.position,
      monthlySalary: hrOfferLettersTable.monthlySalary,
      employmentStartDate: hrOfferLettersTable.employmentStartDate,
      employmentEndDate: hrOfferLettersTable.employmentEndDate,
      placeOfWork: hrOfferLettersTable.placeOfWork,
      reportingTo: hrOfferLettersTable.reportingTo,
      // Independent Contractor Contract only; null on the employment letters.
      effectiveDate: hrOfferLettersTable.effectiveDate,
      servicesProvided: hrOfferLettersTable.servicesProvided,
      ratePeriod: hrOfferLettersTable.ratePeriod,
      hourlyRate: hrOfferLettersTable.hourlyRate,
      contractId: hrOfferLettersTable.contractId,
      // Joined rather than stored: the register shows the contract the
      // employee is attached to, and it must follow a renamed CTR.
      ctrNumber: contractsTable.ctrNumber,
      createdAt: hrOfferLettersTable.createdAt,
      updatedAt: hrOfferLettersTable.updatedAt,
    })
    .from(hrOfferLettersTable)
    .leftJoin(
      contractsTable,
      eq(hrOfferLettersTable.contractId, contractsTable.id),
    )
    .orderBy(
      desc(hrOfferLettersTable.refYear),
      desc(hrOfferLettersTable.runningNumber),
    );
  res.json(rows);
});

/**
 * Master contracts for the "Attached to Contract" picker. Master only
 * (`parent_contract_id IS NULL`) — an offer letter attaches a person to the
 * contract they are employed under, not to one of its SRFs.
 */
router.get("/hr/offer-letters/contracts", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: contractsTable.id,
      ctrNumber: contractsTable.ctrNumber,
      plant: contractsTable.plant,
      sorType: contractsTable.sorType,
      cancelled: contractsTable.cancelled,
    })
    .from(contractsTable)
    .where(isNull(contractsTable.parentContractId))
    .orderBy(contractsTable.ctrNumber);
  res.json(rows);
});

/**
 * Allocates the next `Our Ref` running number for a series and year, and
 * inserts the row in one statement, so two letters created at the same moment
 * cannot read the same maximum and both claim it. The unique
 * (ref_year, ref_series, running_number) constraint is the backstop if they
 * somehow do.
 *
 * Scoped to the series as well as the year because ECS and FRE count
 * independently — a contractor contract does not consume an employment
 * letter's number.
 */
async function insertWithNextRunningNumber(
  values: Record<string, unknown>,
  refYear: number,
  refSeries: string,
  executor: Pick<typeof db, "insert"> = db,
) {
  const next = sql`(SELECT COALESCE(MAX(${hrOfferLettersTable.runningNumber}), 0) + 1
                    FROM ${hrOfferLettersTable}
                    WHERE ${hrOfferLettersTable.refYear} = ${refYear}
                      AND ${hrOfferLettersTable.refSeries} = ${refSeries})`;
  const [created] = await executor
    .insert(hrOfferLettersTable)
    .values({ ...values, refYear, refSeries, runningNumber: next } as any)
    .returning();
  return created;
}

router.post("/hr/offer-letters", async (req, res): Promise<void> => {
  let manualOurRef: string | null;
  try {
    manualOurRef = parseManualOurRef(req.body.manualOurRef);
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
    return;
  }
  if (req.body.letterType === "independent_contractor" && manualOurRef) {
    res
      .status(400)
      .json({
        error:
          "Manual Our Ref is available only for Fixed and Support Service Manpower.",
      });
    return;
  }
  // Internal allocation is still server-owned, regardless of client input.
  const parsed = insertHrOfferLetterSchema.safeParse({
    ...req.body,
    manualOurRef,
    refSeries: "ECS",
    refYear: 0,
    runningNumber: 0,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const {
    refSeries: _s,
    refYear: _y,
    runningNumber: _n,
    ...data
  } = parsed.data;

  // The reference year is the year of the letter itself, so a letter dated in
  // December keeps its December number even if it is filed in January.
  const refYear = Number(String(data.letterDate).slice(0, 4));
  if (!Number.isInteger(refYear)) {
    res.status(400).json({ error: "Invalid letter date" });
    return;
  }

  try {
    const series = offerLetterRefSeries(data.letterType);
    // Keep the contractor allocator and template behavior unchanged.
    const created =
      series === "FRE"
        ? await insertWithNextRunningNumber(data, refYear, series)
        : await db.transaction(async (tx) => {
            // Serialize ECS allocations and cross-column reference checks. The
            // MAX+1 expression and its scope remain exactly the same.
            await tx.execute(sql`SELECT pg_advisory_xact_lock(570057)`);
            if (manualOurRef) {
              const [duplicate] = await tx
                .select({ id: hrOfferLettersTable.id })
                .from(hrOfferLettersTable)
                .where(sql`${hrOfferLettersTable.manualOurRef} = ${manualOurRef}
                OR ('LENOG/HR-OL-' || ${hrOfferLettersTable.refSeries} || '/' ||
                    ${hrOfferLettersTable.refYear}::text || '-' ||
                    CASE WHEN ${hrOfferLettersTable.runningNumber} < 1000
                      THEN lpad(${hrOfferLettersTable.runningNumber}::text, 3, '0')
                      ELSE ${hrOfferLettersTable.runningNumber}::text END) = ${manualOurRef}`);
              if (duplicate) throw new OfferReferenceConflict();
            }
            const row = await insertWithNextRunningNumber(
              data,
              refYear,
              series,
              tx,
            );
            // A future internal number may already be reserved by a manual ref.
            // Roll back rather than silently skip a number or create ambiguity.
            const internalRef = `LENOG/HR-OL-${series}/${refYear}-${String(row.runningNumber).padStart(3, "0")}`;
            const [duplicate] = await tx
              .select({ id: hrOfferLettersTable.id })
              .from(hrOfferLettersTable)
              .where(sql`${hrOfferLettersTable.manualOurRef} = ${internalRef}
              AND ${hrOfferLettersTable.id} <> ${row.id}`);
            if (duplicate) throw new OfferReferenceAllocationConflict();
            return row;
          });
    res.status(201).json(created);
  } catch (error) {
    if (
      error instanceof OfferReferenceConflict ||
      isReferenceUniqueViolation(error)
    ) {
      res
        .status(409)
        .json({
          error:
            error instanceof OfferReferenceConflict
              ? error.message
              : new OfferReferenceConflict().message,
        });
      return;
    }
    throw error;
  }
});

router.patch("/hr/offer-letters/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(hrOfferLettersTable)
    .where(eq(hrOfferLettersTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  // There is no issuance state/evidence in this register. All saved
  // references remain protected, including newly created manual references.
  if (
    Object.hasOwn(req.body, "manualOurRef") &&
    req.body.manualOurRef !== existing.manualOurRef
  ) {
    res
      .status(403)
      .json({
        error:
          "Our Ref is locked after saving because this register cannot distinguish drafts from issued letters.",
      });
    return;
  }
  if (
    existing.manualOurRef &&
    req.body.letterType &&
    req.body.letterType !== existing.letterType
  ) {
    res
      .status(403)
      .json({
        error: "The document type of a saved manual reference is locked.",
      });
    return;
  }
  const parsed = insertHrOfferLetterSchema.safeParse({
    ...existing,
    ...req.body,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  // The reference number is fixed once issued: it is printed on the copy the
  // employee signed, so an edit may correct a name or a date but never the
  // series, year or number the document is filed under.
  const {
    refSeries: _s,
    refYear: _y,
    runningNumber: _n,
    manualOurRef: _m,
    ...data
  } = parsed.data;
  const [updated] = await db
    .update(hrOfferLettersTable)
    .set(data as any)
    .where(eq(hrOfferLettersTable.id, id))
    .returning();
  res.json(updated);
});

/**
 * Removal is for genuine mistakes — a duplicate, a test row — not for
 * withdrawing an offer, which leaves the issued letter standing. Restricted
 * to super admins on the same reasoning as the HSE registers: the row is the
 * only record that the reference number was ever used.
 */
router.delete("/hr/offer-letters/:id", async (req, res): Promise<void> => {
  if (req.user?.role !== "super_admin" && req.user?.role !== "hr_super_admin") {
    res.status(403).json({
      error: "Deleting an offer letter is restricted to HR super admins.",
    });
    return;
  }
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deleted] = await db
    .delete(hrOfferLettersTable)
    .where(eq(hrOfferLettersTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  res.json({ ok: true });
});

export default router;
