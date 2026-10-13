/**
 * Approve / revise / view history, for the job completion claim, the
 * quotation and the invoice.
 *
 * One router for all three because the lifecycle is one lifecycle: a document
 * is drafted, approved (which locks it), and can then only change by starting
 * a revision that archives what was approved. The rules themselves live in
 * `lib/documentRevisions.ts`, beside the snapshot code, so the mutating
 * endpoints on the claim and the proposals enforce exactly what this router
 * reports.
 */
import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import {
  db,
  activityLogTable,
  contractsTable,
  documentRevisionsTable,
} from "@workspace/db";
import { requireContractSuperAdmin } from "../middlewares/auth";
import { sorTypeOf } from "../lib/mcsStage";
import {
  DOCUMENT_LABEL,
  isLocked,
  isRevisableDocument,
  listRevisions,
  revisionOf,
  snapshotDocument,
  startRevision,
  type RevisableDocument,
} from "../lib/documentRevisions";

const router: IRouter = Router();

/**
 * Where approving the claim leaves the SRF's own workflow.
 *
 * A Support Services SRF has no Manpower Control Sheet — its Stage 4 document
 * is the job completion claim and the Payroll Summary Report built from it —
 * so nothing was ever moving `mcsDocStatus` or `srfSubmission` on one. The
 * claim's approval is the same gate `POST /contracts/:id/mcs-approve` is for
 * every other SoR type, and it now lands in the same place: MCS Approved, and
 * the SRF Pending Invoice for Finance.
 *
 * `mcsApproved` goes with it because the stage counters read the boolean, not
 * the status text — the server's `completedRequiredStages` counts MCS
 * Approval for every SRF, so without it a Support Services SRF could never
 * pass Stage 5 no matter how much of the work was done.
 */
const SUBMISSION_AFTER_PENDING_INVOICE = new Set([
  "Invoiced",
  "Signed",
  "Complete",
]);

async function load(idRaw: string, kindRaw: string) {
  const id = Number(idRaw);
  if (!Number.isInteger(id)) return { error: "Invalid contract id" as const };
  if (!isRevisableDocument(kindRaw))
    return { error: "Unknown document — expected claim, quotation or invoice" as const };
  const [contract] = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.id, id))
    .limit(1);
  if (!contract) return { error: "Contract not found" as const };
  return { contract, kind: kindRaw as RevisableDocument };
}

/** `GET /api/contracts/:id/documents/:kind` — lock state and revision history. */
router.get("/contracts/:id/documents/:kind", async (req, res): Promise<void> => {
  const found = await load(req.params["id"]!, req.params["kind"]!);
  if ("error" in found) {
    res.status(found.error === "Contract not found" ? 404 : 400).json({ error: found.error });
    return;
  }
  const { contract, kind } = found;
  res.json({
    kind,
    label: DOCUMENT_LABEL[kind],
    locked: isLocked(contract, kind),
    revision: revisionOf(contract, kind),
    status:
      kind === "claim"
        ? contract.claimStatus
        : kind === "quotation"
          ? contract.quotationSubmissionStatus
          : contract.invoiceStatus,
    revisions: await listRevisions(contract.id, kind),
  });
});

/**
 * `GET /api/document-revisions/:revisionId` — one archived revision in full.
 *
 * The stored snapshot is returned as-is. Nothing is recomputed: a revision
 * that restated itself against today's rates would not be a record of what
 * was approved.
 */
router.get("/document-revisions/:revisionId", async (req, res): Promise<void> => {
  const id = Number(req.params["revisionId"]);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid revision id" });
    return;
  }
  const [row] = await db
    .select()
    .from(documentRevisionsTable)
    .where(eq(documentRevisionsTable.id, id))
    .limit(1);
  if (!row) {
    res.status(404).json({ error: "Revision not found" });
    return;
  }
  res.json({ ...row, total: Number(row.total) });
});

/**
 * `POST /api/contracts/:id/documents/:kind/approve` — approve and lock.
 *
 * Only the claim is approved here. The quotation and the invoice already have
 * their own approval flows with their own preconditions (an invoice must be
 * finalised first; a quotation goes through review then submission), and
 * duplicating them would create a second way to reach the same state.
 *
 * Super admin only, for the same reason `/contracts/:id/mcs-approve` is:
 * approving here now moves the SRF to MCS Approved and Pending Invoice, so
 * an ungated route would be a second, open door into the gate that one
 * guards. Revising stays open to whoever edits claims — it reopens the
 * document for editing and changes no SRF status.
 */
router.post(
  "/contracts/:id/documents/:kind/approve",
  requireContractSuperAdmin,
  async (req, res): Promise<void> => {
    // String(): with a middleware in front, Express widens req.params to
    // string | string[] here but not on the routes without one.
    const found = await load(
      String(req.params["id"]),
      String(req.params["kind"]),
    );
    if ("error" in found) {
      res.status(found.error === "Contract not found" ? 404 : 400).json({ error: found.error });
      return;
    }
    const { contract, kind } = found;
    if (kind !== "claim") {
      res.status(400).json({
        error: `The ${DOCUMENT_LABEL[kind].toLowerCase()} is approved through its own workflow, not here.`,
      });
      return;
    }
    if ((await sorTypeOf(contract)) !== "Support Services SoR") {
      res.status(400).json({ error: "Approve this SRF through the MCS stage after finalising every period." });
      return;
    }
    if (isLocked(contract, kind)) {
      res.status(400).json({ error: "This claim is already approved." });
      return;
    }
    // Re-approving a revised claim must not walk the SRF backwards: once it
    // has been invoiced, signed or completed, "Pending Invoice" is behind it.
    const submission = SUBMISSION_AFTER_PENDING_INVOICE.has(
      (contract.srfSubmission ?? "").trim(),
    )
      ? {}
      : { srfSubmission: "Pending Invoice" };

    const [row] = await db
      .update(contractsTable)
      .set({
        claimStatus: "Approved",
        mcsDocStatus: "Approved",
        mcsApproved: true,
        ...submission,
      })
      .where(eq(contractsTable.id, contract.id))
      .returning();

    // Same activity trail the MCS approval writes — this is the Support
    // Services equivalent of it, and the SRF's history should say so.
    try {
      const label = row.ctrNumber || row.quotationNo || `#${row.id}`;
      await db.insert(activityLogTable).values({
        entityType: "contract",
        entityId: row.id,
        entityLabel: label,
        action: "updated",
        summary: `Job completion claim approved for ${label} — MCS Approved${
          row.srfSubmission === "Pending Invoice" ? ", now Pending Invoice" : ""
        }`,
      });
    } catch {
      // Logging must never fail the approval.
    }

    res.json({
      kind,
      locked: true,
      revision: row.claimRevision,
      status: row.claimStatus,
      mcsDocStatus: row.mcsDocStatus,
      srfSubmission: row.srfSubmission,
    });
  },
);

/**
 * `POST /api/contracts/:id/documents/:kind/revise` — archive and reopen.
 * body: `{ reason }`
 *
 * The reason is required and stored. A history that records only what changed
 * and never why is the thing this was built to replace.
 */
router.post(
  "/contracts/:id/documents/:kind/revise",
  async (req, res): Promise<void> => {
    const found = await load(req.params["id"]!, req.params["kind"]!);
    if ("error" in found) {
      res.status(found.error === "Contract not found" ? 404 : 400).json({ error: found.error });
      return;
    }
    const { contract, kind } = found;
    if (kind === "claim" && (await sorTypeOf(contract)) !== "Support Services SoR") {
      res.status(400).json({ error: "Start this SRF's revision through the MCS stage." });
      return;
    }
    if (!isLocked(contract, kind)) {
      res.status(400).json({
        error: `${DOCUMENT_LABEL[kind]} is not approved, so there is nothing to revise — it can be edited directly.`,
      });
      return;
    }
    const reason = String((req.body ?? {})["reason"] ?? "").trim();
    if (reason.length < 3) {
      res.status(400).json({ error: "A reason for the revision is required." });
      return;
    }

    const { archived, contract: updated } = await startRevision({
      contract,
      kind,
      reason,
      user: req.user
        ? {
            id: req.user.id,
            name: [req.user.firstName, req.user.lastName].filter(Boolean).join(" "),
            email: req.user.email,
          }
        : null,
    });

    res.json({
      kind,
      locked: false,
      revision: revisionOf(updated, kind),
      archived: { ...archived, total: Number(archived.total) },
    });
  },
);

/**
 * `GET /api/contracts/:id/documents/:kind/current` — the document as it
 * stands, in the same shape a revision is stored in.
 *
 * What makes the history comparable: the current state and an archived one
 * read through the same viewer, so "what changed" is a diff of like with like
 * rather than two differently-shaped screens.
 */
router.get(
  "/contracts/:id/documents/:kind/current",
  async (req, res): Promise<void> => {
    const found = await load(req.params["id"]!, req.params["kind"]!);
    if ("error" in found) {
      res.status(found.error === "Contract not found" ? 404 : 400).json({ error: found.error });
      return;
    }
    const { contract, kind } = found;
    res.json({
      kind,
      revision: revisionOf(contract, kind),
      locked: isLocked(contract, kind),
      snapshot: await snapshotDocument(contract, kind),
    });
  },
);

export default router;
