// Shared SRF workflow stage logic — used by the contract form, the SRF Records
// table, the Kanban board and the Digital Workflow map so the "current stage"
// is computed identically everywhere.
//
// The workflow has 9 stages. Stages 1–8 are required and drive completion;
// an SRF is "done" once Stage 8 (Payment) is complete. Stage 9 (Remark &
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
  // Stage 4 — server-derived approvals (Job Progress + MCS Approval combined)
  mcsApproved?: boolean | null;
  invoiceApproved?: boolean | null;
  // Stage 6 — supporting documents (mcsHasOt is server-derived from the Manpower Control Sheet)
  mcsHasOt?: boolean | null;
  docTimesheet?: boolean | null;
  docAttendance?: boolean | null;
  docOtForm?: boolean | null;
  // Stage 7 — submission checklist
  subSrfForm?: boolean | null;
  subCwc?: boolean | null;
  subMcs?: boolean | null;
  subInvoice?: boolean | null;
  subSupportingDocs?: boolean | null;
  subTransmittal?: boolean | null;
  // Stage 8 — payment
  scStatus?: string | null;
  paymentStatus?: string | null;
  // Stage 9 — optional remark & priority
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
  {
    id: 1,
    name: "New Request",
    short: "Request",
    desc: "CTR No, Type & SRF Reference",
    isDone: (v) => str(v.ctrNumber) && str(v.type) && str(v.srfReference),
  },
  {
    id: 2,
    name: "Quotation",
    short: "Quotation",
    desc: "Quotation No & Value",
    isDone: (v) => str(v.quotationNo) && truthyNum(v.quotationValue),
  },
  {
    id: 3,
    name: "Purchase Order",
    short: "PO",
    desc: "PO No & Value",
    isDone: (v) => str(v.poNo) && truthyNum(v.poValue),
  },
  {
    id: 4,
    name: "Manpower Control Sheet Approval",
    short: "MCS",
    desc: "Job completion & monthly cost summary approved",
    isDone: (v) => v.jobCompleted === "Yes" && bool(v.mcsApproved),
  },
  {
    id: 5,
    name: "Invoice Approval",
    short: "Invoice",
    desc: "Invoice approved",
    isDone: (v) => bool(v.invoiceApproved),
  },
  {
    id: 6,
    name: "Supporting Documents",
    short: "Docs",
    desc: "Timesheet, attendance & OT form",
    isDone: (v) =>
      bool(v.docTimesheet) &&
      (v.type !== "Monthly Manpower" || bool(v.docAttendance)) &&
      (!bool(v.mcsHasOt) || bool(v.docOtForm)),
  },
  {
    id: 7,
    name: "Submission",
    short: "Submission",
    desc: "SRF, CWC, Manpower Control Sheet, invoice, docs & transmittal",
    isDone: (v) =>
      bool(v.subSrfForm) &&
      bool(v.subCwc) &&
      bool(v.subMcs) &&
      bool(v.subInvoice) &&
      bool(v.subSupportingDocs) &&
      bool(v.subTransmittal),
  },
  {
    id: 8,
    name: "Payment",
    short: "Payment",
    desc: "Service confirmation & payment",
    isDone: (v) => v.scStatus === "Submitted" && v.paymentStatus === "Paid",
  },
  {
    id: 9,
    name: "Remark & Priority",
    short: "Remark",
    desc: "Optional remark & priority",
    optional: true,
    isDone: (v) =>
      str(v.remark) || (str(v.remarkPriority) && v.remarkPriority !== "None"),
  },
];

// Every stage (incl. the optional final stage) — used when rendering the full map.
export const TOTAL_STAGES = SRF_STAGES.length;

// Required stages only (1–8) — the denominator for progress & completion.
export const REQUIRED_STAGES = SRF_STAGES.filter((s) => !s.optional).length;

// The first not-yet-complete stage (1..9), including the optional final stage.
// Returns TOTAL_STAGES (9) only when every stage is complete.
export function detectCurrentStage(v: StageInput): number {
  for (const s of SRF_STAGES) {
    if (!s.isDone(v)) return s.id;
  }
  return TOTAL_STAGES;
}

// Number of completed required stages (0..8), used for completion logic.
export function completedStages(v: StageInput): number {
  return SRF_STAGES.filter((s) => !s.optional && s.isDone(v)).length;
}

// Number of completed stages counting the optional final stage (0..9) — the
// numerator for the "x / 9" progress display shown in the UI.
export function totalCompletedStages(v: StageInput): number {
  return SRF_STAGES.filter((s) => s.isDone(v)).length;
}

export function isFullyComplete(v: StageInput): boolean {
  return completedStages(v) === REQUIRED_STAGES;
}

export type SrfStatus = "Ongoing" | "Closed" | "Cancelled";

// Lifecycle status of an SRF: manual cancellation wins, otherwise a fully
// complete SRF (all required stages) is Closed, and anything else is Ongoing.
export function srfStatus(v: StageInput): SrfStatus {
  if (bool(v.cancelled)) return "Cancelled";
  if (isFullyComplete(v)) return "Closed";
  return "Ongoing";
}
