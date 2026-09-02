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
import { db, contractsTable, documentRevisionsTable } from "@workspace/db";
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
 */
router.post(
  "/contracts/:id/documents/:kind/approve",
  async (req, res): Promise<void> => {
    const found = await load(req.params["id"]!, req.params["kind"]!);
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
    if (isLocked(contract, kind)) {
      res.status(400).json({ error: "This claim is already approved." });
      return;
    }
    const [row] = await db
      .update(contractsTable)
      .set({ claimStatus: "Approved" })
      .where(eq(contractsTable.id, contract.id))
      .returning();
    res.json({
      kind,
      locked: true,
      revision: row.claimRevision,
      status: row.claimStatus,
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
