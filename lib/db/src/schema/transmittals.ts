import {
  pgTable,
  serial,
  integer,
  text,
  date,
  numeric,
  timestamp,
  index,
  unique,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { optionalDateInput } from "./fields";
import { z } from "zod/v4";
import { contractsTable } from "./contracts";

/**
 * SRF Submission Transmittals — the covering document a batch of completed
 * SRFs is handed to the client under.
 *
 * The transmittal used to be print-only: tick some SRFs, print the sheet,
 * and nothing was kept. It is now a register, because "which transmittal did
 * we send this SRF on?" is a question people ask months later and a printed
 * sheet cannot answer.
 */

/**
 * One issued transmittal.
 *
 * The number is `Lenog-TRS-MP-<CTR>-MMYY-XXX`, e.g.
 * `Lenog-TRS-MP-CTR2024-001-0126-003`. Because the CTR reference is *inside*
 * the number, the sequence is per contract: each contract runs its own
 * 001, 002, … and they restart every January, which is the same annual reset
 * the Quotation Running Number register uses (see `quotationRunningNumbers.ts`).
 *
 * `ctrReference` is stored rather than joined for the same reason
 * `supportServicesClaimLines.unitPrice` is copied at prefill: the number is
 * printed on an issued document, and renaming the contract later must not
 * retroactively restate a reference the client already holds.
 */
export const transmittalsTable = pgTable(
  "transmittals",
  {
    id: serial("id").primaryKey(),

    /** The master contract this was raised under. */
    contractId: integer("contract_id")
      .notNull()
      .references(() => contractsTable.id, { onDelete: "cascade" }),

    /** The full printed string — stored so the register reads without rebuilding it. */
    transmittalNo: text("transmittal_no").notNull(),
    /** The XXX part, sequential within (contract, year). */
    runningNumber: integer("running_number").notNull(),
    /** "0126" — the MMYY the number embeds. Month first, then 2-digit year. */
    monthYear: text("month_year").notNull(),
    /**
     * The 4-digit year the sequence resets on. Held separately from
     * `monthYear` because that is a *display* fragment with the month in
     * front — deriving the year back out of it to allocate the next number
     * would be parsing our own formatting.
     */
    seriesYear: integer("series_year").notNull(),
    /** The contract's CTR reference as it stood when this was issued. */
    ctrReference: text("ctr_reference"),

    /** The date on the document, which need not be the day it was keyed in. */
    issuedDate: date("issued_date").notNull(),
    remark: text("remark"),

    createdBy: text("created_by"),
    createdById: integer("created_by_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    // The backstop against two transmittals claiming one number, the same
    // guard the CAPA register puts on its running number.
    // Column order matches how `drizzle-kit` reads the constraint back from
    // the database (the table's physical order), not how it reads aloud — see
    // the long note on `hr_offer_letters` for why. Declared the natural way,
    // every push proposes re-adding a constraint that is already there and
    // stops on a prompt. The name is pinned for the same reason: it is
    // generated from the column order, and reordering would change it.
    oneNumberPerContractYear: unique(
      "transmittals_contract_id_series_year_running_number_unique",
    ).on(table.contractId, table.runningNumber, table.seriesYear),
    byContract: index("transmittals_contract_idx").on(table.contractId),
  }),
);

/**
 * One SRF on one transmittal.
 *
 * Every printed column is **snapshotted here**, not joined live off the SRF.
 * A transmittal is an issued document: the PO value it declared is what the
 * client was told, and an SRF edited next month must not silently restate a
 * sheet already sent. `srfContractId` is kept alongside so the register can
 * still answer "which transmittal was this SRF on?" and link back to it —
 * the snapshot is what prints, the FK is what searches.
 *
 * The FK is `onDelete: "set null"` rather than cascade for the same reason:
 * discarding an SRF must not quietly empty a row out of a document that was
 * already handed over.
 */
export const transmittalItemsTable = pgTable(
  "transmittal_items",
  {
    id: serial("id").primaryKey(),
    transmittalId: integer("transmittal_id")
      .notNull()
      .references(() => transmittalsTable.id, { onDelete: "cascade" }),

    /** The SRF row this line came from. Null once that SRF is deleted. */
    srfContractId: integer("srf_contract_id").references(
      () => contractsTable.id,
      { onDelete: "set null" },
    ),

    /** Position on the printed sheet, 1-based. */
    sortOrder: integer("sort_order").notNull().default(0),

    // ── Snapshot of the printed columns ──────────────────────────────────
    ctrNumber: text("ctr_number"),
    srfReference: text("srf_reference"),
    srfDate: date("srf_date"),
    poNo: text("po_no"),
    poValue: numeric("po_value", { precision: 18, scale: 2 }),
    poDate: date("po_date"),
    invoiceNo: text("invoice_no"),
    invoiceAmount: numeric("invoice_amount", { precision: 18, scale: 2 }),
    // The SRF's free-text Section (`contracts.section_free_text`, labelled
    // "Section" in the UI — not `contracts.section`, which is the Sub-CTR).
    // Added later than the other columns, so sheets issued before it read
    // null and print the Section cell blank.
    section: text("section"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    byTransmittal: index("transmittal_items_transmittal_idx").on(
      table.transmittalId,
    ),
    // The SRF search reads through this — "which transmittals hold this SRF".
    bySrf: index("transmittal_items_srf_idx").on(table.srfContractId),
    byReference: index("transmittal_items_reference_idx").on(
      table.srfReference,
    ),
  }),
);

/** The printed sheet holds twenty rows; the dialog has always capped at that. */
export const TRANSMITTAL_MAX_ROWS = 20;

/** The fixed part of every transmittal number, before the CTR reference. */
export const TRANSMITTAL_PREFIX = "Lenog-TRS-MP";

/** "0126" — month first, then 2-digit year, as the format specifies. */
export function transmittalMonthYear(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yy = String(d.getFullYear()).slice(-2);
  return `${mm}${yy}`;
}

/**
 * Everything in the number before the sequence, including the trailing dash:
 * `Lenog-TRS-MP-<CTR>-MMYY-`.
 *
 * Split out from the formatter because the route allocates the sequence in
 * SQL (`MAX + 1` inside the insert, so two people issuing at once cannot
 * collide) and has to concatenate the printed number against that same
 * expression. It builds the string from this rather than formatting a
 * throwaway zero and trimming the digits back off.
 *
 * A contract with no CTR reference yet collapses the segment rather than
 * printing an empty one, so the number stays readable instead of carrying a
 * `--` where the reference should be.
 */
export function transmittalNoPrefix(
  ctrReference: string | null | undefined,
  monthYear: string,
): string {
  const ctr = (ctrReference ?? "").trim();
  return `${[TRANSMITTAL_PREFIX, ctr || null, monthYear].filter(Boolean).join("-")}-`;
}

/** `Lenog-TRS-MP-<CTR>-MMYY-XXX`. */
export function formatTransmittalNo(
  ctrReference: string | null | undefined,
  monthYear: string,
  runningNumber: number,
): string {
  return (
    transmittalNoPrefix(ctrReference, monthYear) +
    String(runningNumber).padStart(3, "0")
  );
}

const trimmed = (label: string) =>
  z.string().trim().min(1, `${label} is required`);

export const insertTransmittalItemSchema = createInsertSchema(
  transmittalItemsTable,
)
  .omit({ id: true, transmittalId: true, createdAt: true })
  .extend({
    srfContractId: z.number().int().nullable().optional(),
    sortOrder: z.number().int().optional(),
    ctrNumber: z.string().nullable().optional(),
    srfReference: z.string().nullable().optional(),
    // `transmittal_items.srf_date`/`po_date` are real `date` columns, but the
    // SRF rows these are copied from hold theirs as **text** (see
    // `contracts.srf_date`/`po_date`), and the contract form saves `""` for a
    // date nobody filled in. Copied across verbatim, that `""` reaches
    // Postgres as a date and the issue fails with `invalid input syntax for
    // type date: ""` — so these go through the same normaliser every other
    // nullable date column in the schema uses, not a bare `z.string()`.
    srfDate: optionalDateInput,
    poNo: z.string().nullable().optional(),
    poValue: z
      .union([z.number(), z.string()])
      .nullable()
      .optional()
      .transform((v) =>
        v === null || v === undefined || v === "" ? null : String(v),
      ),
    poDate: optionalDateInput,
    invoiceNo: z.string().nullable().optional(),
    section: z.string().nullable().optional(),
    invoiceAmount: z
      .union([z.number(), z.string()])
      .nullable()
      .optional()
      .transform((v) =>
        v === null || v === undefined || v === "" ? null : String(v),
      ),
  });

export const insertTransmittalSchema = z.object({
  issuedDate: trimmed("Issue date"),
  remark: z.string().nullable().optional(),
  items: z
    .array(insertTransmittalItemSchema)
    .min(1, "A transmittal needs at least one SRF")
    .max(
      TRANSMITTAL_MAX_ROWS,
      `A transmittal sheet holds ${TRANSMITTAL_MAX_ROWS} rows`,
    ),
});

export type Transmittal = typeof transmittalsTable.$inferSelect;
export type TransmittalItem = typeof transmittalItemsTable.$inferSelect;
