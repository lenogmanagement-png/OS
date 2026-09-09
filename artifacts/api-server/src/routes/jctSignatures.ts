import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, jctSignaturesTable, signaturesTable } from "@workspace/db";
import { canAdministerContracts } from "../middlewares/auth";

const router: IRouter = Router();

// The "Prepared By" signature on an SRF's Job Completion Ticket. Mirrors the
// MCS sheet's sign/unsign pair in routes/timesheets.ts, including the rule
// that the signer is always the session user — there is no userId in any
// body here, so this can only ever apply your own signature.

router.get("/contracts/:id/jct-signature", async (req, res): Promise<void> => {
  const contractId = Number(req.params["id"]);
  if (!Number.isFinite(contractId)) {
    res.status(400).json({ error: "Invalid contract id" });
    return;
  }
  const [row] = await db
    .select()
    .from(jctSignaturesTable)
    .where(eq(jctSignaturesTable.contractId, contractId));
  res.json(row ?? null);
});

router.post("/contracts/:id/jct-signature", async (req, res): Promise<void> => {
  const contractId = Number(req.params["id"]);
  if (!Number.isFinite(contractId)) {
    res.status(400).json({ error: "Invalid contract id" });
    return;
  }
  const user = req.user!;

  // Refuse rather than sign with nothing to show: the whole point is placing
  // a real signature image on the printed ticket.
  const [signature] = await db
    .select()
    .from(signaturesTable)
    .where(eq(signaturesTable.userId, user.id));
  if (!signature) {
    res.status(400).json({
      error:
        "You don't have a signature on file — upload one on your Account Profile first.",
    });
    return;
  }

  // Re-signing replaces the previous signer outright. The ticket carries one
  // "Prepared By" box, so there is only ever one holder of it.
  const values = {
    contractId,
    signedByUserId: user.id,
    signedByName: `${user.firstName} ${user.lastName}`.trim(),
    signedByPosition: user.position ?? null,
    signedAt: new Date(),
  };
  const [row] = await db
    .insert(jctSignaturesTable)
    .values(values)
    .onConflictDoUpdate({
      target: jctSignaturesTable.contractId,
      set: {
        signedByUserId: values.signedByUserId,
        signedByName: values.signedByName,
        signedByPosition: values.signedByPosition,
        signedAt: values.signedAt,
      },
    })
    .returning();
  res.json(row);
});

// Restricted to whoever signed it and to super admins — nobody else gets to
// strip someone's signature off a document, but the signer must be able to
// undo an accidental press.
router.delete(
  "/contracts/:id/jct-signature",
  async (req, res): Promise<void> => {
    const contractId = Number(req.params["id"]);
    if (!Number.isFinite(contractId)) {
      res.status(400).json({ error: "Invalid contract id" });
      return;
    }
    const user = req.user!;
    const [row] = await db
      .select()
      .from(jctSignaturesTable)
      .where(eq(jctSignaturesTable.contractId, contractId));
    if (!row) {
      res.json(null);
      return;
    }
    if (row.signedByUserId !== user.id && !canAdministerContracts(user)) {
      res.status(403).json({
        error: `Only ${row.signedByName} or a super admin can remove this signature.`,
      });
      return;
    }
    await db
      .delete(jctSignaturesTable)
      .where(eq(jctSignaturesTable.contractId, contractId));
    res.json(null);
  },
);

export default router;
