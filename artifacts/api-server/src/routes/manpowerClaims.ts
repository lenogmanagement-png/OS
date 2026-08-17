import { Router, type IRouter } from "express";
import { eq, asc, desc, inArray } from "drizzle-orm";
import { z } from "zod/v4";
import {
  db,
  manpowerClaimSubmissionsTable,
  manpowerClaimLinesTable,
  insertManpowerClaimSubmissionSchema,
  insertManpowerClaimLineSchema,
} from "@workspace/db";
import { requireManpowerAuth } from "../middlewares/manpowerAuth";

const router: IRouter = Router();

router.use("/manpower/claims", requireManpowerAuth);

// A claim is only ever meaningful with its lines attached — the header on its
// own carries no money — so every read returns them, plus the total summed
// from those same lines rather than from a stored column that could drift.
export function claimTotal(lines: { amount: string }[]): string {
  const cents = lines.reduce(
    (sum, l) => sum + Math.round(Number(l.amount) * 100),
    0,
  );
  return (cents / 100).toFixed(2);
}

export async function withLines<T extends { id: number }>(claims: T[]) {
  if (claims.length === 0) return [];
  const lines = await db
    .select()
    .from(manpowerClaimLinesTable)
    .where(
      inArray(
        manpowerClaimLinesTable.claimId,
        claims.map((c) => c.id),
      ),
    )
    .orderBy(asc(manpowerClaimLinesTable.expenseDate));
  return claims.map((c) => {
    const own = lines.filter((l) => l.claimId === c.id);
    return { ...c, lines: own, totalAmount: claimTotal(own) };
  });
}

router.get("/manpower/claims", async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(manpowerClaimSubmissionsTable)
    .where(
      eq(manpowerClaimSubmissionsTable.manpowerUserId, req.manpowerUser!.id),
    )
    .orderBy(desc(manpowerClaimSubmissionsTable.dateApplied));
  res.json(await withLines(rows));
});

const createClaimSchema = insertManpowerClaimSubmissionSchema.extend({
  // At least one line, or there is nothing to claim and nothing for HR to
  // sign — an empty claim would print as a form with a zero total.
  lines: z.array(insertManpowerClaimLineSchema).min(1, "Add at least one item"),
});

router.post("/manpower/claims", async (req, res): Promise<void> => {
  const parsed = createClaimSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { lines, ...header } = parsed.data;

  // Header and lines go in together: a claim that saved its header and then
  // failed on a line would sit in the list as an empty claim someone has to
  // notice and clean up.
  const created = await db.transaction(async (tx) => {
    const [claim] = await tx
      .insert(manpowerClaimSubmissionsTable)
      .values({
        ...header,
        manpowerUserId: req.manpowerUser!.id,
        status: "active",
        dateApplied: new Date().toISOString().slice(0, 10),
      })
      .returning();
    const insertedLines = await tx
      .insert(manpowerClaimLinesTable)
      .values(lines.map((l) => ({ ...l, claimId: claim.id })))
      .returning();
    return { ...claim, lines: insertedLines, totalAmount: claimTotal(insertedLines) };
  });

  res.status(201).json(created);
});

// Same request-then-approve shape as leave and overtime — this only flips
// status and records why; adminManpowerClaims.ts handles the actual approval.
// A claim is never edited or deleted by the claimant once submitted, because
// HR may already have signed it.
router.post(
  "/manpower/claims/:id/request-cancellation",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const remark =
      typeof req.body?.remark === "string" ? req.body.remark.trim() : "";
    if (!remark) {
      res
        .status(400)
        .json({ error: "A reason for the cancellation is required" });
      return;
    }
    const [claim] = await db
      .select()
      .from(manpowerClaimSubmissionsTable)
      .where(eq(manpowerClaimSubmissionsTable.id, id));
    if (!claim || claim.manpowerUserId !== req.manpowerUser!.id) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (claim.status !== "active") {
      res.status(400).json({ error: "This claim isn't active" });
      return;
    }
    const [updated] = await db
      .update(manpowerClaimSubmissionsTable)
      .set({ status: "cancellation_requested", cancellationRemark: remark })
      .where(eq(manpowerClaimSubmissionsTable.id, id))
      .returning();
    res.json(updated);
  },
);

export default router;
