import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  numeric,
  boolean,
  jsonb,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const contractsTable = pgTable("contracts", {
  id: serial("id").primaryKey(),

  // Parent / Child hierarchy
  parentContractId: integer("parent_contract_id"), // null = parent contract (master)

  // Basic Info
  plant: text("plant"),
  subLocation: text("sub_location"),
  ctrNumber: text("ctr_number"),
  requester: text("requester"),
  contractorName: text("contractor_name"),
  client: text("client"),
  /**
   * The client's postal address, as it should print on the Quotation, the
   * Invoice and the CWC. Free text, one address line per newline — a
   * textarea, not structured fields, because it is only ever reproduced
   * verbatim on a document and never queried or sorted on.
   *
   * Additive and nullable: the documents fall back to the address they used
   * to hard-code, so every existing contract prints exactly as before until
   * someone fills this in.
   *
   * Lives on the master contract only. SRFs inherit it through their parent,
   * the same way Plant and Client already do.
   */
  clientAddress: text("client_address"),
  // Contract owners (parent contracts only) — [{ name, contact, email }]
  contractOwners: jsonb("contract_owners").$type<
    { name: string; contact: string; email: string }[] | null
  >(),
  // Sub-CTRs registered on the parent contract — SRFs pick their Sub-CTR
  // from this list instead of a fixed global list. Each Sub-CTR carries its
  // own CTR Code (the client assigns a separate contract code per
  // section/department) — an SRF's own CTR Code follows whichever Sub-CTR
  // it's tagged with.
  //
  // Named "sectionsV2" in the database because this registry used to be
  // called "Client Sections & CTR Codes"; it is Sub-CTR everywhere in the
  // UI now. The column name is left alone — renaming it is a destructive
  // diff to drizzle-kit push, and the meaning is unchanged.
  //
  // This lives in a NEW column (not a renamed/retyped "sections") on
  // purpose — converting the old text[] column in place to jsonb requires
  // an explicit, risky type-cast migration, and production databases on
  // Replit can't be altered that way from here regardless. Adding a new
  // column is always a safe, simple operation; the old "sections" column
  // (if it still exists in a given database) is just left alone, unused.
  sectionsV2: jsonb("sections_v2").$type<
    { name: string; ctrCode: string }[] | null
  >(),
  // Contract dates (parent contracts) — LOA Date, Contract Start/End Date
  loaDate: text("loa_date"),
  contractStartDate: text("contract_start_date"),
  contractEndDate: text("contract_end_date"),
  // Accumulated Contract Value — the contract value budget assigned by the client.
  acv: numeric("acv", { precision: 18, scale: 2 }),
  acvTopups: jsonb("acv_topups").$type<
    { amount: number; date: string; note: string | null }[] | null
  >(),
  // Which Schedule of Rate structure this contract uses — picked once at
  // contract creation and applies to every SRF under it. "fixed" is the
  // original hourly/daily/monthly rate structure; "support_services" uses
  // the Basic Salary / Management Fee / Statutory Contribution structure
  // instead. Only meaningful on the parent contract record.
  sorType: text("sor_type").notNull().default("Fixed SoR"), // "Fixed SoR" | "Support Services SoR" | "Direct SoR" | "Samur SOR"

  // Quotation
  quotationNo: text("quotation_no").notNull(),
  quotationValue: numeric("quotation_value", { precision: 18, scale: 2 }),
  quotationDate: text("quotation_date"),
  // Manpower details free text + OT estimation flag — captured on Stage 1.
  manpowerDetails: text("manpower_details"), // legacy free-text — superseded by manpowerRows below, kept for backward compatibility
  otEstimation: boolean("ot_estimation"), // legacy — superseded by the per-row otEstimation in manpowerRows
  // Structured manpower breakdown for the quotation — Position (from the
  // parent contract's Schedule of Rates), Name (free text for Daily
  // Manpower, or a specific person from the active roster for Monthly
  // Manpower), Number of Pax, and a per-row OT Estimation flag.
  manpowerRows: jsonb("manpower_rows").$type<
    | {
        position: string;
        name: string | null;
        pax: number | null;
        otEstimation: boolean;
      }[]
    | null
  >(),
  // Quotation revision/approval workflow — quotationNo is the base name and
  // never changes on its own; the displayed number appends "R{revision}"
  // once revision > 0.
  //
  // Three-stage flow: Draft (computed from quotationNo/Value being filled,
  // no stored status needed) -> Reviewal (Finance accepts/rejects; a
  // rejection sends it back to Draft with the SAME quotation number, no
  // revision bump) -> Submission (marked submitted once sent to the client;
  // if the client asks for a revision AFTER submission, that's what
  // triggers the real revision bump — R1, R2 etc — and resets the flow).
  quotationStatus: text("quotation_status").notNull().default("Draft"), // legacy, unused by the new flow but kept for backward compatibility
  quotationReviewStatus: text("quotation_review_status")
    .notNull()
    .default("Pending"), // "Pending" | "Rejected" | "Complete"
  quotationSubmissionStatus: text("quotation_submission_status")
    .notNull()
    .default("Pending"), // "Pending" | "Complete" | "Require Revision"
  quotationRevision: integer("quotation_revision").notNull().default(0),
  quotationRevisionHistory: jsonb("quotation_revision_history").$type<
    | {
        revision: number;
        quotationNo: string;
        quotationValue: number | null;
        quotationDate: string | null;
        archivedAt: string;
      }[]
    | null
  >(),
  // Same workflow, mirrored for the invoice.
  invoiceStatus: text("invoice_status").notNull().default("Draft"), // "Draft" | "Finalised" | "Approved"
  invoiceRevision: integer("invoice_revision").notNull().default(0),
  invoiceRevisionHistory: jsonb("invoice_revision_history").$type<
    | {
        revision: number;
        invoiceNo: string | null;
        invoiceAmount: number | null;
        invoiceDate: string | null;
        archivedAt: string;
      }[]
    | null
  >(),
  // When the invoice's line items were last imported from the job completion
  // document (the "Import" step of the invoice stage box). Null means not
  // imported in the current revision: starting an invoice revision clears it,
  // which is what unlocks Import again. Finalise requires it.
  invoiceImportedAt: timestamp("invoice_imported_at", { withTimezone: true }),
  // The accepted MCS Final Claim's per-worker line items, kept here for the
  // invoice's Import step instead of being written straight into the invoice
  // (Fixed SoR and Direct SoR). Set by POST /mcs/:sheetId/accept-claim. The
  // Support Services claim needs no copy: Import reads its lines live.
  jobCompletionLines: jsonb("job_completion_lines").$type<
    | {
        workerName: string;
        parentPosition: string;
        itemCode: string | null;
        rateType: string;
        qty: number;
        uom: string;
        duration: number;
        durationUnit: string;
        unitPrice: number;
      }[]
    | null
  >(),
  // Job completion claim approval. The claim is a document in its own right —
  // it can be settled before an invoice is even raised — so it carries its own
  // status rather than borrowing the invoice's. "Draft" | "Approved"; approved
  // means locked, and only starting a revision reopens it (see
  // `document_revisions`).
  claimStatus: text("claim_status").notNull().default("Draft"),
  claimRevision: integer("claim_revision").notNull().default(0),
  // Who the quotation is addressed to (e.g. "Zailin/Yakim/Zaidi") — filled in
  // by the user in Stage 2, printed on the generated Quotation document.
  quotationAttention: text("quotation_attention"),
  // Support Services quotations only — whether each line item's individual
  // worker name is printed alongside their position, or the position
  // alone. Defaults to true so existing quotations don't change unless
  // someone explicitly toggles it off in Stage 2.
  quotationShowNames: boolean("quotation_show_names").notNull().default(true),
  // MCS-derived final claim amount (server-derived from MCS hours × Schedule of Rates)
  mcsClaimValue: numeric("mcs_claim_value", { precision: 18, scale: 2 }),

  // Purchase Order
  poNo: text("po_no"),
  poFocal: text("po_focal"),
  initialPoValue: numeric("initial_po_value", { precision: 18, scale: 2 }),
  poValue: numeric("po_value", { precision: 18, scale: 2 }),
  poDate: text("po_date"),

  // The PO as it actually stands when the SRF is submitted, recorded in
  // Stage 6 rather than Stage 3.
  //
  // Stage 3's poValue is the PO the job started on. By the time the service
  // confirmation goes in, the client has often re-issued or topped it up, and
  // the accrual report has to show what will really be billed against — that
  // is the "Actual PO" column. Kept as its own pair of fields rather than
  // overwriting Stage 3, because the difference between the two is the
  // variation order the report exists to surface.
  actualPoNo: text("actual_po_no"),
  actualPoAmount: numeric("actual_po_amount", { precision: 18, scale: 2 }),

  // SRF
  // The running number shown as the leftmost column in the SRF list and on
  // the transmittal. Stored as text (not a number) because partial claims
  // append a decimal suffix — e.g. "176", then "176.1", "176.2" for the
  // follow-up partial claims against the same original number.
  runningNumber: text("running_number"),
  srfReference: text("srf_reference"),
  srfDate: text("srf_date"),

  // Job Classification
  type: text("type"), // Manpower Supply | Service | Monthly Manpower | Material
  // Manpower entries this SRF covers, for Monthly Manpower type SRFs only —
  // one SRF represents one month and can cover multiple people at once.
  // Drives the PO/SRF-per-month tracking grid in Active Manpower.
  monthlyManpowerIds: jsonb("monthly_manpower_ids").$type<number[] | null>(),
  /**
   * An extra SRF raised against people who already have one this month.
   *
   * The usual case is an OT-only SRF: the month's manpower is covered by the
   * main SRF and a second one is raised for overtime alone. Both name the same
   * people, so the PO/SRF Tracker in Active Manpower — which matches an SRF to
   * a person by name and month — saw two answers for one cell and kept
   * whichever it read last, quietly showing the OT SRF's numbers as if they
   * were the month's.
   *
   * Marking the second one here takes it out of that match. It is deliberately
   * a flag on the SRF rather than a rule inferred from the data: "which of
   * these two is the additional one" is a judgement about intent that nothing
   * on the record can be read to mean. Nothing else changes — the SRF is a
   * normal SRF everywhere else, and still carries its own quotation, PO,
   * claim and money.
   *
   * Additive with a default, so every SRF ever raised is a normal one.
   */
  isAdditionalSrf: boolean("is_additional_srf").notNull().default(false),
  jobType: text("job_type"), // E-Work | Unplanned | LAP | Turnaround | Shutdown | Pitstop
  // The Sub-CTR this SRF is tagged with — one of the names registered in the
  // parent contract's `sectionsV2` registry. Picking it is what sets the
  // SRF's own ctrNumber and quotationAttention (see inheritedFromParent in
  // routes/contracts.ts). Labelled "Sub-CTR" in the UI; the column keeps its
  // original "section" name because renaming it is a destructive diff to
  // drizzle-kit push and nothing about the stored values changed.
  section: text("section"),
  // Free-text Section, added when "Section" stopped meaning the Sub-CTR
  // registry. Purely descriptive — nothing is derived from it, and unlike
  // `section` it is not constrained to any list. SRFs only; master contracts
  // no longer carry a Section at all.
  sectionFreeText: text("section_free_text"),
  description: text("description"),

  // Job Execution
  dateStart: text("date_start"),
  dateEnd: text("date_end"),
  jobCompleted: text("job_completed"), // Yes | No
  tsFromWorker: text("ts_from_worker"), // date string

  // Documentation Status
  // Signed | Pending Approval | Finalised | Approved | [Blank]. For Fixed
  // and Direct SoR it is driven only by the MCS stage box (blank = Draft → Finalised →
  // Approved; Revise returns it to blank) — see routes/mcsStage.ts.
  mcsDocStatus: text("mcs_doc_status"),
  // Yes | No | Approved. "Approved" is set by approving a Fixed SoR MCS (the
  // stage box) and cleared by revising it; readers treat it like "Yes".
  cwcApproval: text("cwc_approval"),
  // Fixed and Direct SoR MCS revisions: bumped by Revise, each with the
  // reason it was reopened.
  mcsRevision: integer("mcs_revision").notNull().default(0),
  mcsRevisionHistory: jsonb("mcs_revision_history").$type<
    | {
        revision: number;
        reason: string;
        revisedBy: string | null;
        revisedAt: string;
        claimValue: number | null;
      }[]
    | null
  >(),
  // "Pending Invoice" | "Invoiced" | "Signed" | "Complete" | null — the
  // options offered by SRF_STATUSES in the contract form. "Complete" is the
  // authoritative "this SRF is done" signal used across the dashboards.
  //
  // This comment previously read "Completed | Pending Invoice | Pending
  // Finance's Creation" — note "Completed" with a trailing d, which is NOT
  // the value written, plus two values nothing has ever written. Same trap
  // that `paymentStatus` below documented for years; compare against the
  // real values only.
  srfSubmission: text("srf_submission"),
  /**
   * When this SRF became Closed — the moment `srfSubmission` first turned
   * "Complete", stamped by the PATCH handler rather than typed by anyone.
   *
   * Closure had no date at all before the Weekly Contract Progress Update
   * needed one: `srfSubmission` is a status with no timestamp beside it, and
   * `updatedAt` moves on every later edit, so "closed this week" was
   * unanswerable. Cleared again if the status moves back off "Complete", so
   * a mistaken close that is undone does not leave a closure date behind.
   *
   * Null on every SRF closed before this column existed — deliberately not
   * backfilled, since no stored date is the closure date. The weekly module
   * falls back to the SC date and then the invoice date for those, and says
   * so; see `closureDateOf` in routes/weeklyProgress.ts.
   */
  srfClosedAt: timestamp("srf_closed_at", { withTimezone: true }),

  /**
   * The closure date as the business states it — Stage 6's one editable date.
   *
   * Seeded from `srfClosedAt` (the same transition writes both, as the
   * Malaysian-local calendar day) and then left alone, so someone can correct
   * it to the day the SRF actually closed rather than the day it was keyed
   * in. Re-saving an already-closed SRF never moves it; reopening clears it,
   * the same as `srfClosedAt`.
   *
   * Kept separate from `srfClosedAt` rather than making that column editable:
   * the stamp stays the untouched record of when the status moved, and this
   * is the reported figure. Weekly Contract Progress Update reads this first
   * — see the COALESCE in routes/weeklyProgress.ts.
   *
   * `text` holding YYYY-MM-DD, matching every other user-entered date on this
   * table (`invoiceDate`, `scSubmissionDate`) and what an <input type="date">
   * submits.
   */
  srfClosureDate: text("srf_closure_date"),

  // Invoice / Claim
  invoiceNo: text("invoice_no"),
  invoiceDate: text("invoice_date"),
  scSubmissionDate: text("sc_submission_date"),
  invoiceAmount: numeric("invoice_amount", { precision: 18, scale: 2 }),
  // The Invoice Amount as it stood when the invoice was last approved — what
  // the SRF list shows as the SRF's invoice value. `invoiceAmount` is the
  // working figure, set by the invoice stage's Import (the total of the
  // imported line items) before anyone has finalised or approved it. Only
  // POST /invoice-approve writes this, so the list moves when the invoice
  // does. Starting a revision leaves it at the last approved figure until
  // the revision is approved in turn. Backfilled once from
  // `invoiceAmount` when added (2026-09-25) so existing SRFs kept their value.
  approvedInvoiceAmount: numeric("approved_invoice_amount", {
    precision: 18,
    scale: 2,
  }),
  invoiceRemark: text("invoice_remark"),
  // Free text on the Accrual tab specifically — deliberately separate
  // from `remark`/`remarkPriority` (the SRF list's own remark), since
  // Accrual is a distinct read-only report where every other column is
  // pulled straight from the SRF record and only this one is editable.
  accrualRemark: text("accrual_remark"),

  // Cost
  cost: numeric("cost", { precision: 18, scale: 2 }),
  // Percentage as a fraction — 0.1 = 10% — and 10% is the standing rate, so
  // it is the column default rather than something typed on every SRF. Still
  // editable per SRF (the form's "Misc Cost Rate" field and the SRF list's
  // "Misc Cost %" column both write it), and a row that means 0 can say 0.
  // Existing rows are untouched: a default applies to inserts, so nothing
  // already costed changes its Total Cost.
  miscCost: numeric("misc_cost", { precision: 10, scale: 4 }).default("0.1"),
  // Per-person cost breakdown for Direct SoR SRFs, entered in Stage 4 just
  // above the Manpower Control Sheet. One row per person registered in
  // Stage 1's manpower list; `cost` above is the sum of every row's five
  // figures, which is what Stage 5 then turns into Total Cost / Profit /
  // Margin. Stored as jsonb for the same reason manpowerRows is: it's a
  // small ordered list edited wholesale by one form, never queried by
  // column. Direct SoR only — the other SoR types leave it null and keep
  // typing `cost` in by hand.
  costListing: jsonb("cost_listing").$type<
    | {
        name: string;
        basicSalary: number | null;
        epfSocsoEis: number | null;
        ot: number | null;
        transportation: number | null;
        accommodation: number | null;
      }[]
    | null
  >(),

  // Payment
  erpDate: text("erp_date"),
  // Exactly two values are ever written: "Sent for Payment" (set
  // automatically once the ERP / sent-for-payment date is entered) and
  // "Received Payment" (never automatic — only a person marks this). May
  // also be null on records that haven't reached payment yet.
  //
  // This comment previously read "Paid | Processing | Payment | Pending",
  // none of which this app has ever written. Several counters across the
  // dashboards were built against those values and silently read zero
  // forever. Do not compare against them; see also `scStatus` below.
  paymentStatus: text("payment_status"),
  // When Payment Status was set to "Received Payment" (or the legacy "Paid"),
  // stamped by the server on that change and cleared if it moves away again.
  // What the Weekly Contract Progress Update counts as "paid this week".
  // Added 2026-09-25: SRFs paid before then have none.
  paymentReceivedAt: timestamp("payment_received_at", { withTimezone: true }),
  expectedPayment: text("expected_payment"),

  // Parent contract payment term (days) — drives Stage 9 expected payment date
  paymentTermDays: integer("payment_term_days"), // 30 | 45 | 60 | 90

  // Stage 5 / 6 approval gates
  mcsApproved: boolean("mcs_approved").notNull().default(false),
  invoiceApproved: boolean("invoice_approved").notNull().default(false),
  // Whether the linked MCS contains OT hours (set server-side); drives Stage 7 OT-form requirement
  mcsHasOt: boolean("mcs_has_ot").notNull().default(false),

  // Stage 7 supporting documents checklist
  docTimesheet: boolean("doc_timesheet").notNull().default(false),
  docAttendance: boolean("doc_attendance").notNull().default(false),
  docOtForm: boolean("doc_ot_form").notNull().default(false),

  // Stage 8 document submission checklist
  subSrfForm: boolean("sub_srf_form").notNull().default(false),
  subCwc: boolean("sub_cwc").notNull().default(false),
  subMcs: boolean("sub_mcs").notNull().default(false),
  subInvoice: boolean("sub_invoice").notNull().default(false),
  subSupportingDocs: boolean("sub_supporting_docs").notNull().default(false),
  subOtForm: boolean("sub_ot_form").notNull().default(false),
  subTransmittal: boolean("sub_transmittal").notNull().default(false),

  /**
   * Vestigial. A leftover probe column that exists in the deployed database
   * but was never referenced by any code — `text`, nullable, and empty in all
   * 976 rows at the time of writing.
   *
   * It is declared here **only so the schema matches the database**. While it
   * was undeclared, `drizzle-kit` saw it as a column to DROP, which made every
   * pending change look destructive — so `db:sync` correctly refused to apply
   * anything, and genuinely additive work (new tables) silently never reached
   * the database. Features then failed at runtime with
   * `relation "..." does not exist`.
   *
   * Declaring it is the non-destructive way out: nothing is dropped, the empty
   * column simply keeps existing, and additive changes flow again. If someone
   * decides to be rid of it, dropping it is a deliberate one-line decision for
   * a human to make against a real database — not something to infer from the
   * fact that nothing reads it.
   */
  hookProbe: text("hook_probe"),

  // Stage 9 service confirmation status (SC date reuses scSubmissionDate above).
  //
  // "Yet to Submit" | "Submitted" — derived from scSubmissionDate, but only
  // when an SRF is saved through the form. Imported and older rows can hold
  // a real SC date alongside a null or stale scStatus, so this field is NOT
  // a reliable "has the SC been submitted?" signal. Always branch on
  // scSubmissionDate instead; scStatus is for display only.
  scStatus: text("sc_status"),

  remark: text("remark"),
  // Stage 10 remark priority (optional stage)
  remarkPriority: text("remark_priority"), // None | Low | Medium | High

  // SRF lifecycle — manually flagged cancellation (Ongoing/Closed are derived from stages)
  cancelled: boolean("cancelled").notNull().default(false),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertContractSchema = createInsertSchema(contractsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertContract = z.infer<typeof insertContractSchema>;
export type Contract = typeof contractsTable.$inferSelect;
