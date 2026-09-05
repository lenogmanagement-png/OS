/**
 * Approval locks and revision history for the three documents an SRF issues.
 *
 * One client for all three: the job completion claim, the quotation and the
 * invoice share a lifecycle — approve, lock, revise with a reason — so they
 * share an endpoint, a viewer and this module.
 */

export const REVISABLE_DOCUMENTS = ["claim", "quotation", "invoice"] as const;
export type RevisableDocument = (typeof REVISABLE_DOCUMENTS)[number];

export interface RevisionLine {
  workerName: string | null;
  position: string | null;
  rateType: string | null;
  itemCode: string | null;
  unit: string | null;
  unitPrice: number;
  qty: number;
  total: number;
}

export interface RevisionSnapshot {
  header: {
    documentNo: string | null;
    documentDate: string | null;
    value: number | null;
    status: string | null;
  };
  lines: RevisionLine[];
  total: number;
}

/** A revision as it appears in the history list — no snapshot until opened. */
export interface RevisionSummary {
  id: number;
  revision: number;
  reason: string;
  revisedByName: string | null;
  revisedAt: string;
  total: string;
}

export interface DocumentState {
  kind: RevisableDocument;
  label: string;
  locked: boolean;
  revision: number;
  status: string;
  revisions: RevisionSummary[];
}

export interface RevisionDetail extends Omit<RevisionSummary, "total"> {
  contractId: number;
  documentKind: RevisableDocument;
  total: number;
  snapshot: RevisionSnapshot;
}

export class DocumentLockedError extends Error {
  constructor(
    message: string,
    public readonly kind: RevisableDocument,
    public readonly revision: number,
  ) {
    super(message);
    this.name = "DocumentLockedError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    // 423 is the document being closed, not the user being refused — worth
    // keeping distinct so a caller can offer Revise instead of "no access".
    if (res.status === 423 && body?.locked)
      throw new DocumentLockedError(body.error, body.kind, body.revision);
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export function getDocumentState(contractId: number, kind: RevisableDocument) {
  return request<DocumentState>(`/api/contracts/${contractId}/documents/${kind}`);
}

export function getRevision(revisionId: number) {
  return request<RevisionDetail>(`/api/document-revisions/${revisionId}`);
}

/** The document as it stands, in the shape a revision is stored in. */
export function getCurrentSnapshot(contractId: number, kind: RevisableDocument) {
  return request<{ kind: RevisableDocument; revision: number; locked: boolean; snapshot: RevisionSnapshot }>(
    `/api/contracts/${contractId}/documents/${kind}/current`,
  );
}

/**
 * What approving leaves behind. Approving the claim also moves the SRF —
 * MCS Approved, and Pending Invoice unless it is already past that — so the
 * new values come back rather than having to be refetched.
 */
export interface ApproveResult {
  locked: boolean;
  revision: number;
  status: string;
  mcsDocStatus?: string | null;
  srfSubmission?: string | null;
}

export function approveDocument(contractId: number, kind: RevisableDocument) {
  return request<ApproveResult>(
    `/api/contracts/${contractId}/documents/${kind}/approve`,
    { method: "POST" },
  );
}

export function reviseDocument(
  contractId: number,
  kind: RevisableDocument,
  reason: string,
) {
  return request<{ locked: boolean; revision: number }>(
    `/api/contracts/${contractId}/documents/${kind}/revise`,
    { method: "POST", body: JSON.stringify({ reason }) },
  );
}
