// Shared SRF workflow stage logic — used by the contract form, the SRF Records
// table, the Kanban board and the Digital Workflow map so the "current stage"
// is computed identically everywhere.
//
// The workflow has 10 stages. Stages 1–9 are required and drive completion;
// an SRF is "done" once Stage 9 (Payment) is complete. Stage 10 (Remark &
// Priority) is optional and never blocks completion or progress.

export type StageInput = {
  ctrNumber?: string | null;
  type?: string | null;
  srfReference?: string | null;
  quotationNo?: string | null;
  quotationValue?: number | string | null;
  poNo?: string | null;
  poValue?: number | string | null;
  jobCompleted?: string | null;
  // Stage 5 / 6 — server-derived approvals
  mcsApproved?: boolean | null;
  invoiceApproved?: boolean | null;
  // Stage 7 — supporting documents (mcsHasOt is server-derived from the Manpower Control Sheet)
  mcsHasOt?: boolean | null;
  docTimesheet?: boolean | null;
  docAttendance?: boolean | null;
  docOtForm?: boolean | null;
  // Stage 8 — submission checklist
  subSrfForm?: boolean | null;
  subCwc?: boolean | null;
  subMcs?: boolean | null;
  subInvoice?: boolean | null;
  subSupportingDocs?: boolean | null;
  subTransmittal?: boolean | null;
  // Stage 9 — payment
  scStatus?: string | null;
  paymentStatus?: string | null;
  // Stage 10 — optional remark & priority
  remark?: string | null;
  remarkPriority?: string | null;
  // Lifecycle — manual cancellation flag
  cancelled?: boolean | null;
};

const str = (v: unknown): boolean =>
  v !== null && v !== undefined && String(v).trim() !== "";
const truthyNum = (v: unknown): boolean => !!v && Number(v) !== 0;
const bool = (v: unknown): boolean => v === true;

export type Stage = {
  id: number;
  name: string;
  short: string;
  desc: string;
  optional?: boolean;
  isDone: (v: StageInput) => boolean;
};

export const SRF_STAGES: Stage[] = [
  { id: 1, name: "New Request", short: "Request", desc: "CTR No, Type & SRF Reference",
    isDone: (v) => str(v.ctrNumber) && str(v.type) && str(v.srfReference) },
  { id: 2, name: "Quotation", short: "Quotation", desc: "Quotation No & Value",
    isDone: (v) => str(v.quotationNo) && truthyNum(v.quotationValue) },
  { id: 3, name: "Purchase Order", short: "PO", desc: "PO No & Value",
    isDone: (v) => str(v.poNo) && truthyNum(v.poValue) },
  { id: 4, name: "Job Progress", short: "Job", desc: "Job completion",
    isDone: (v) => v.jobCompleted === "Yes" },
  { id: 5, name: "Manpower Control Sheet Approval", short: "MCS", desc: "Monthly cost summary approved",
    isDone: (v) => bool(v.mcsApproved) },
  { id: 6, name: "Invoice Approval", short: "Invoice", desc: "Invoice approved",
    isDone: (v) => bool(v.invoiceApproved) },
  { id: 7, name: "Supporting Documents", short: "Docs", desc: "Timesheet, attendance & OT form",
    isDone: (v) =>
      bool(v.docTimesheet) &&
      (v.type !== "Monthly Manpower" || bool(v.docAttendance)) &&
      (!bool(v.mcsHasOt) || bool(v.docOtForm)) },
  { id: 8, name: "Submission", short: "Submission", desc: "SRF, CWC, Manpower Control Sheet, invoice, docs & transmittal",
    isDone: (v) =>
      bool(v.subSrfForm) && bool(v.subCwc) && bool(v.subMcs) &&
      bool(v.subInvoice) && bool(v.subSupportingDocs) && bool(v.subTransmittal) },
  { id: 9, name: "Payment", short: "Payment", desc: "Service confirmation & payment",
    isDone: (v) => v.scStatus === "Submitted" && v.paymentStatus === "Paid" },
  { id: 10, name: "Remark & Priority", short: "Remark", desc: "Optional remark & priority", optional: true,
    isDone: (v) => str(v.remark) || (str(v.remarkPriority) && v.remarkPriority !== "None") },
];

// Every stage (incl. the optional Stage 10) — used when rendering the full map.
export const TOTAL_STAGES = SRF_STAGES.length;

// Required stages only (1–9) — the denominator for progress & completion.
export const REQUIRED_STAGES = SRF_STAGES.filter((s) => !s.optional).length;

// The first not-yet-complete stage (1..10), including the optional Stage 10.
// Returns TOTAL_STAGES (10) only when every stage is complete.
export function detectCurrentStage(v: StageInput): number {
  for (const s of SRF_STAGES) {
    if (!s.isDone(v)) return s.id;
  }
  return TOTAL_STAGES;
}

// Number of completed required stages (0..9), used for completion logic.
export function completedStages(v: StageInput): number {
  return SRF_STAGES.filter((s) => !s.optional && s.isDone(v)).length;
}

// Number of completed stages counting the optional Stage 10 (0..10) — the
// numerator for the "x / 10" progress display shown in the UI.
export function totalCompletedStages(v: StageInput): number {
  return SRF_STAGES.filter((s) => s.isDone(v)).length;
}

export function isFullyComplete(v: StageInput): boolean {
  return completedStages(v) === REQUIRED_STAGES;
}

export type SrfStatus = "Ongoing" | "Closed" | "Cancelled";

// Lifecycle status of an SRF: manual cancellation wins, otherwise a fully
// complete SRF (all 9 required stages) is Closed, and anything else is Ongoing.
export function srfStatus(v: StageInput): SrfStatus {
  if (bool(v.cancelled)) return "Cancelled";
  if (isFullyComplete(v)) return "Closed";
  return "Ongoing";
}
