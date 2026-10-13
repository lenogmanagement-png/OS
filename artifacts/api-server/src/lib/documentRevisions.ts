/**
 * Approval locks and revision records for the three documents an SRF issues:
 * the job completion claim, the quotation and the invoice.
 *
 * The rule is the same for all three, which is why this is one module and one
 * table rather than three of each: an approved document is **read-only on the
 * server**, and the only way to change it is to start a revision, which
 * archives what was approved and records who reopened it and why.
 *
 * The lock is enforced here rather than in the UI. A `disabled` prop stops an
 * honest mistake; it does not stop a second tab, a stale page, or a request
 * that never went through the form at all — and the claim, quotation and
 * invoice are what a client is billed on.
 */
import { eq, and, asc, desc } from "drizzle-orm";
import {
  db,
  contractsTable,
  manpowerProposalsTable,
  supportServicesClaimLinesTable,
  documentRevisionsTable,
  REVISABLE_DOCUMENTS,
  type RevisableDocument,
  type RevisionLine,
  type RevisionSnapshot,
} from "@workspace/db";

export { REVISABLE_DOCUMENTS, type RevisableDocument };

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (n: number): number => parseFloat(n.toFixed(2));

export const isRevisableDocument = (v: unknown): v is RevisableDocument =>
  typeof v === "string" && (REVISABLE_DOCUMENTS as readonly string[]).includes(v);

/** What each document is called where a person reads it. */
export const DOCUMENT_LABEL: Record<RevisableDocument, string> = {
  claim: "Job completion claim",
  quotation: "Quotation",
  invoice: "Invoice",
};

type Contract = typeof contractsTable.$inferSelect;

/**
 * Whether a document is approved, and therefore locked.
 *
 * Quotation has no "Approved" of its own: a quotation that has been submitted
 * to the client is the equivalent state — it is out of the building, and
 * changing it behind the client's back is the thing being prevented. That is
 * already the condition the existing client-requested-revision flow tests, so
 * this agrees with it rather than inventing a second notion of approved.
 */
export function isLocked(contract: Contract, kind: RevisableDocument): boolean {
  switch (kind) {
    case "claim":
      return contract.claimStatus === "Approved";
    case "quotation":
      return contract.quotationSubmissionStatus === "Complete";
    case "invoice":
      return contract.invoiceStatus === "Approved";
  }
}

/** The current revision number of a document. */
export function revisionOf(contract: Contract, kind: RevisableDocument): number {
  switch (kind) {
    case "claim":
      return contract.claimRevision;
    case "quotation":
      return contract.quotationRevision;
    case "invoice":
      return contract.invoiceRevision;
  }
}

export class DocumentLockedError extends Error {
  constructor(
    public readonly kind: RevisableDocument,
    public readonly revision: number,
  ) {
    super(
      `${DOCUMENT_LABEL[kind]} R${revision} is approved and locked. Click Revise to start R${revision + 1}.`,
    );
    this.name = "DocumentLockedError";
  }
}

/**
 * Throw unless the document may be written to.
 *
 * There is no super-admin bypass. An approved document that a super admin can
 * quietly edit is not an approved document, and the revision trail is the
 * whole point — starting R1 costs one click and leaves the record intact.
 */
export async function assertUnlocked(
  contractId: number,
  kind: RevisableDocument,
): Promise<Contract> {
  const [contract] = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.id, contractId))
    .limit(1);
  if (!contract) throw new Error("Contract not found");
  if (isLocked(contract, kind))
    throw new DocumentLockedError(kind, revisionOf(contract, kind));
  return contract;
}

/* ── Snapshots ─────────────────────────────────────────────────────────── */

async function claimLines(contractId: number): Promise<RevisionLine[]> {
  const rows = await db
    .select()
    .from(supportServicesClaimLinesTable)
    .where(eq(supportServicesClaimLinesTable.contractId, contractId))
    .orderBy(
      asc(supportServicesClaimLinesTable.sortOrder),
      asc(supportServicesClaimLinesTable.id),
    );
  return rows.map((l) => ({
    workerName: l.workerName,
    position: l.parentPosition,
    rateType: l.rateType,
    itemCode: l.itemCode,
    unit: l.durationUnit,
    unitPrice: round2(num(l.unitPrice)),
    qty: round2(num(l.unitQty)),
    total: round2(num(l.unitPrice) * num(l.unitQty)),
  }));
}

async function proposalLines(
  contractId: number,
  category: "quotation" | "invoice",
): Promise<RevisionLine[]> {
  const rows = await db
    .select()
    .from(manpowerProposalsTable)
    .where(
      and(
        eq(manpowerProposalsTable.contractId, contractId),
        eq(manpowerProposalsTable.category, category),
      ),
    )
    .orderBy(asc(manpowerProposalsTable.createdAt), asc(manpowerProposalsTable.id));
  return rows.map((l) => ({
    workerName: l.workerName,
    position: l.parentPosition || l.position || null,
    rateType: l.rateType,
    itemCode: l.itemCode,
    unit: l.durationUnit,
    unitPrice: round2(num(l.unitPrice)),
    // A proposal's quantity is its `duration`; `qty` is the Pax count and is
    // always 1 on these lines.
    qty: round2(num(l.duration)),
    total: round2(num(l.totalAmount)),
  }));
}

/**
 * The document exactly as it stands right now.
 *
 * The claim's Statutory Contribution line is derived on read from Basic
 * Salary and OT, so the figure stored here is the one that was on screen when
 * the document was approved — which is the point. A snapshot that recomputed
 * itself later would not be a record of anything.
 */
export async function snapshotDocument(
  contract: Contract,
  kind: RevisableDocument,
): Promise<RevisionSnapshot> {
  const lines =
    kind === "claim"
      ? await claimLines(contract.id)
      : await proposalLines(contract.id, kind);

  const header =
    kind === "claim"
      ? {
          documentNo: contract.srfReference,
          documentDate: null,
          value: null as number | null,
          status: contract.claimStatus,
        }
      : kind === "quotation"
        ? {
            documentNo: contract.quotationNo,
            documentDate: contract.quotationDate,
            value:
              contract.quotationValue == null ? null : Number(contract.quotationValue),
            status: contract.quotationSubmissionStatus,
          }
        : {
            documentNo: contract.invoiceNo,
            documentDate: contract.invoiceDate,
            value:
              contract.invoiceAmount == null ? null : Number(contract.invoiceAmount),
            status: contract.invoiceStatus,
          };

  const total = round2(lines.reduce((s, l) => s + l.total, 0));
  return { header: { ...header, value: header.value ?? total }, lines, total };
}

/* ── Starting a revision ───────────────────────────────────────────────── */

/**
 * Archive the approved document and reopen it as the next revision.
 *
 * The snapshot is taken *before* the status changes, so the record holds the
 * approved state rather than the reopened one. Returns the archived row.
 */
export async function startRevision(opts: {
  contract: Contract;
  kind: RevisableDocument;
  reason: string;
  user?: { id?: number; name?: string | null; email?: string | null } | null;
}) {
  const { contract, kind, reason, user } = opts;
  const revision = revisionOf(contract, kind);
  const snapshot = await snapshotDocument(contract, kind);

  const [archived] = await db
    .insert(documentRevisionsTable)
    .values({
      contractId: contract.id,
      documentKind: kind,
      revision,
      reason: reason.trim().slice(0, 2000),
      revisedByUserId: user?.id ?? null,
      revisedByName: user?.name || user?.email || null,
      total: snapshot.total.toFixed(2),
      snapshot,
    })
    .returning();

  // Reopening resets the document's own workflow the way each already does
  // when it goes back for changes, so the rest of the app needs no new state.
  //
  // The quotation and invoice also keep appending to their original
  // `*RevisionHistory` JSONB arrays. Those hold header fields only and are
  // superseded by the snapshot above, but the contract form still reads them,
  // and a revision that appeared in one history and not the other would be
  // worse than a little duplication.
  const set: Partial<Contract> =
    kind === "claim"
      ? { claimStatus: "Draft", claimRevision: revision + 1, mcsDocStatus: null, mcsApproved: false }
      : kind === "quotation"
        ? {
            quotationRevision: revision + 1,
            quotationReviewStatus: "Pending",
            quotationSubmissionStatus: "Require Revision",
            quotationRevisionHistory: [
              ...(contract.quotationRevisionHistory ?? []),
              {
                revision,
                quotationNo: contract.quotationNo,
                quotationValue:
                  contract.quotationValue == null
                    ? null
                    : Number(contract.quotationValue),
                quotationDate: contract.quotationDate,
                archivedAt: new Date().toISOString(),
              },
            ],
          }
        : {
            invoiceRevision: revision + 1,
            invoiceStatus: "Draft",
            invoiceApproved: false,
            invoiceRevisionHistory: [
              ...(contract.invoiceRevisionHistory ?? []),
              {
                revision,
                invoiceNo: contract.invoiceNo,
                invoiceAmount:
                  contract.invoiceAmount == null
                    ? null
                    : Number(contract.invoiceAmount),
                invoiceDate: contract.invoiceDate,
                archivedAt: new Date().toISOString(),
              },
            ],
          };

  const [row] = await db
    .update(contractsTable)
    .set(set)
    .where(eq(contractsTable.id, contract.id))
    .returning();

  return { archived, contract: row };
}

/** Every archived revision of one document, newest first. */
export async function listRevisions(
  contractId: number,
  kind: RevisableDocument,
) {
  return db
    .select({
      id: documentRevisionsTable.id,
      revision: documentRevisionsTable.revision,
      reason: documentRevisionsTable.reason,
      revisedByName: documentRevisionsTable.revisedByName,
      revisedAt: documentRevisionsTable.revisedAt,
      total: documentRevisionsTable.total,
    })
    .from(documentRevisionsTable)
    .where(
      and(
        eq(documentRevisionsTable.contractId, contractId),
        eq(documentRevisionsTable.documentKind, kind),
      ),
    )
    .orderBy(desc(documentRevisionsTable.revision), desc(documentRevisionsTable.id));
}

/**
 * Answer a locked-document error as 423 Locked, or report it was not one.
 *
 * 423 rather than 403: the caller is not forbidden, the document is closed —
 * and the client turns that into "click Revise" rather than "you don't have
 * permission", which would send someone to a super admin who cannot help.
 */
export function handleLocked(err: unknown, res: { status: (n: number) => { json: (b: unknown) => void } }): boolean {
  if (!(err instanceof DocumentLockedError)) return false;
  res.status(423).json({ error: err.message, locked: true, kind: err.kind, revision: err.revision });
  return true;
}

/**
 * The lock that applies to a proposal row, which is a quotation or invoice line.
 *
 * Invoice lines are never written by hand: they are an exact copy of the job
 * completion document, put there only by the invoice stage's Import (POST
 * /contracts/:id/invoice-import). So any manual create/edit/delete of one is
 * refused whatever the invoice's status, answered like a lock (423).
 */
export async function assertProposalUnlocked(
  contractId: number,
  category: string | null | undefined,
): Promise<void> {
  if (category === "invoice") {
    // An approved invoice still answers with its normal lock message.
    const contract = await assertUnlocked(contractId, "invoice");
    const err = new DocumentLockedError(
      "invoice",
      revisionOf(contract, "invoice"),
    );
    err.message =
      "Invoice line items are an exact copy of the job completion document. Correct the job completion document, then use Import in the invoice stage.";
    throw err;
  }
  await assertUnlocked(contractId, "quotation");
}
