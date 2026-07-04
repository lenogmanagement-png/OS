import { pgTable, text, serial, integer, timestamp, numeric } from "drizzle-orm/pg-core";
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

  // Quotation
  quotationNo: text("quotation_no").notNull(),
  quotationValue: numeric("quotation_value", { precision: 18, scale: 2 }),
  quotationDate: text("quotation_date"),

  // Purchase Order
  poNo: text("po_no"),
  poFocal: text("po_focal"),
  initialPoValue: numeric("initial_po_value", { precision: 18, scale: 2 }),
  poValue: numeric("po_value", { precision: 18, scale: 2 }),
  poDate: text("po_date"),

  // SRF
  srfReference: text("srf_reference"),
  srfDate: text("srf_date"),

  // Job Classification
  type: text("type"),      // Manpower Supply | Service | Monthly Manpower | Material
  jobType: text("job_type"), // E-Work | Unplanned | LAP | Turnaround | Shutdown | Pitstop
  section: text("section"),  // Mechanical | Electrical | Rotating | Instrument | Workshop | Others
  description: text("description"),

  // Job Execution
  dateStart: text("date_start"),
  dateEnd: text("date_end"),
  jobCompleted: text("job_completed"),   // Yes | No
  tsFromWorker: text("ts_from_worker"),  // date string

  // Documentation Status
  mcsDocStatus: text("mcs_doc_status"),   // Signed | Pending Approval | Approved | [Blank]
  cwcApproval: text("cwc_approval"),      // Yes | No
  srfSubmission: text("srf_submission"),  // Completed | Pending Invoice | Pending Finance's Creation | [Blank]

  // Invoice / Claim
  invoiceNo: text("invoice_no"),
  invoiceDate: text("invoice_date"),
  scSubmissionDate: text("sc_submission_date"),
  invoiceAmount: numeric("invoice_amount", { precision: 18, scale: 2 }),

  // Cost
  cost: numeric("cost", { precision: 18, scale: 2 }),
  miscCost: numeric("misc_cost", { precision: 10, scale: 4 }), // percentage e.g. 0.1 = 10%

  // Payment
  erpDate: text("erp_date"),
  paymentStatus: text("payment_status"), // Paid | Processing | Payment | Pending
  expectedPayment: text("expected_payment"),

  remark: text("remark"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertContractSchema = createInsertSchema(contractsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertContract = z.infer<typeof insertContractSchema>;
export type Contract = typeof contractsTable.$inferSelect;
