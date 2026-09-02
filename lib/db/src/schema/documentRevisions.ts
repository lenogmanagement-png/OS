import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  jsonb,
  numeric,
  index,
} from "drizzle-orm/pg-core";
import { contractsTable } from "./contracts";

/**
 * The three documents an SRF issues, each of which locks on approval and can
 * only be changed by starting a revision.
 */
export const REVISABLE_DOCUMENTS = ["claim", "quotation", "invoice"] as const;
export type RevisableDocument = (typeof REVISABLE_DOCUMENTS)[number];

/**
 * One line of a document, in the one shape all three share.
 *
 * Normalised on write rather than stored raw: the three documents live in two
 * different tables with different column names for the same idea (a claim
 * line's `unitQty` is a proposal's `duration`), and a revision viewer that had
 * to branch per document kind would drift from the tables it mirrors. What is
 * kept is what a person reads down the page — who, what, how much.
 */
export type RevisionLine = {
  workerName: string | null;
  position: string | null;
  rateType: string | null;
  itemCode: string | null;
  unit: string | null;
  unitPrice: number;
  qty: number;
  total: number;
};

export type RevisionSnapshot = {
  /** The document's own identity as it stood — number, date, value, status. */
  header: {
    documentNo: string | null;
    documentDate: string | null;
    value: number | null;
    status: string | null;
  };
  lines: RevisionLine[];
  /** Sum of the lines at the moment of archiving, not recomputed on read. */
  total: number;
};

/**
 * An archived state of a job completion claim, quotation or invoice.
 *
 * Written at the moment someone clicks Revise on an approved document: the
 * row holds the document exactly as it was approved, together with who
 * unlocked it and the reason they gave. Nothing here is ever recomputed on
 * read — the point of a revision record is to say what the document said at
 * the time, so a later change to a rate table or a statutory schedule must
 * not reach back and restate it.
 *
 * Deliberately one table for all three documents rather than three: the
 * lifecycle is identical, and a single table is what lets one viewer, one
 * endpoint and one set of rules cover them. `documentKind` carries which.
 */
export const documentRevisionsTable = pgTable(
  "document_revisions",
  {
    id: serial("id").primaryKey(),
    contractId: integer("contract_id")
      .notNull()
      .references(() => contractsTable.id, { onDelete: "cascade" }),
    /** One of REVISABLE_DOCUMENTS. */
    documentKind: text("document_kind").notNull(),
    /**
     * The revision number this row *is* — R0 is the first approved state, the
     * one archived when the first revision was started. The document itself
     * carries the number it is now working towards.
     */
    revision: integer("revision").notNull(),
    /** Why it was reopened. Required — a revision with no reason explains nothing. */
    reason: text("reason").notNull(),
    revisedByUserId: integer("revised_by_user_id"),
    /** Copied, not joined: the record must still name someone after they leave. */
    revisedByName: text("revised_by_name"),
    revisedAt: timestamp("revised_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** The document's total when archived, denormalised for the history list. */
    total: numeric("total", { precision: 18, scale: 2 }).notNull().default("0"),
    snapshot: jsonb("snapshot").$type<RevisionSnapshot>().notNull(),
  },
  (t) => ({
    forDocument: index("document_revisions_doc_idx").on(
      t.contractId,
      t.documentKind,
      t.revision,
    ),
  }),
);
