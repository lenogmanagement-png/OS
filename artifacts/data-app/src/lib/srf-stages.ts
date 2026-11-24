// Shared SRF workflow stage logic — used by the contract form, the SRF Records
// table and the Kanban board, so the "current stage" is computed identically
// everywhere.
//
// The workflow has 7 stages. Stages 1–6 are required and drive completion;
// an SRF is "done" once Stage 6 (Submission & Payment) is complete. Stage 7
// (Remark & Priority) is optional and never blocks completion or progress.

export const SRF_SUBMISSION_STATUSES = [
  "Pending Invoice",
  "Invoiced",
  "Signed",
  "Complete",
  "Returned",
];

export type StageInput = {
  ctrNumber?: string | null;
  type?: string | null;
  srfReference?: string | null;
  quotationNo?: string | null;
  quotationValue?: number | string | null;
  poNo?: string | null;
  poValue?: number | string | null;
  jobCompleted?: string | null;
  // Support Services contracts don't use MCS at all — only CWC — so Stage 4
  // can't require mcsApproved for them the way it does for everyone else.
  sorType?: string | null;
  // Stage 4 — server-derived approvals (Job Progress + MCS Approval combined)
  mcsApproved?: boolean | null;
  invoiceApproved?: boolean | null;
  // Stage 6 — submission status & payment
  srfSubmission?: string | null;
  scSubmissionDate?: string | null;
  paymentStatus?: string | null;
  // Stage 7 — optional remark & priority
  remark?: string | null;
  remarkPriority?: string | null;
  // Lifecycle — manual cancellation flag
  cancelled?: boolean | null;
};

/**
 * Whether the field work on an SRF is finished.
 *
 * Two things can say so. The Job Completed flag is the direct statement,
 * but submitting the SRF is the same statement made downstream: an SRF
 * marked Complete or Returned has reached the client after the field work
 * finished. A return reopens the submission for correction. The Job
 * Completed flag can be blank on older SRFs that already reached the client.
 *
 * Every "is the job done / is it still ongoing" question in the app goes
 * through here — the mirror of this rule on the server lives in
 * api-server/src/lib/srfRules.ts.
 */
export function isJobCompleted(v: {
  jobCompleted?: string | null;
  srfSubmission?: string | null;
}): boolean {
  return (
    v.jobCompleted === "Yes" ||
    v.srfSubmission === "Complete" ||
    v.srfSubmission === "Returned"
  );
}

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
    name: "Job Completion Documentation",
    short: "Job Docs",
    desc: "Job completion & monthly cost summary approved",
    isDone: (v) =>
      isJobCompleted(v) &&
      (v.sorType === "Support Services SoR" || bool(v.mcsApproved)),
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
    name: "Submission & Payment",
    short: "Payment",
    desc: "SRF submission, service confirmation & payment",
    // Previously checked scStatus === "Submitted" && paymentStatus === "Paid".
    // scStatus turned out fine (it's auto-derived from scSubmissionDate
    // elsewhere in the form) — the real bug was "Paid", which is never an
    // actual value; paymentStatus runs "Processing" → "Sent for
    // Payment" → "Received Payment", so that half of the check was
    // silently never passing. Checking scSubmissionDate directly here
    // instead of scStatus is equivalent (they're kept in lockstep) and
    // avoids depending on that derivation always having run. Also folded
    // the old Stage 6 checklist's job into a single srfSubmission field,
    // now the one authoritative signal for "submission is done" instead
    // of two separately-tracked mechanisms.
    isDone: (v) =>
      v.srfSubmission === "Complete" &&
      str(v.scSubmissionDate) &&
      v.paymentStatus === "Received Payment",
  },
  {
    id: 7,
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

// Required stages only (1–6) — the denominator for progress & completion.
export const REQUIRED_STAGES = SRF_STAGES.filter((s) => !s.optional).length;

// The first not-yet-complete stage (1..7), including the optional final stage.
// Returns TOTAL_STAGES (7) only when every stage is complete.
export function detectCurrentStage(v: StageInput): number {
  for (const s of SRF_STAGES) {
    if (!s.isDone(v)) return s.id;
  }
  return TOTAL_STAGES;
}

// Kanban board placement: unlike detectCurrentStage (which stops at the
// FIRST incomplete stage, useful for a linear wizard telling someone what
// to fix next), this looks for the LATEST stage with real progress and
// places the card just after it. This matters because real data isn't
// always filled in strictly in order — e.g. an SRF can have its MCS
// approved while an earlier field like Quotation Value was simply never
// entered. A kanban card representing "what's the next actionable step"
// shouldn't get stuck behind that kind of gap once clearly more progress
// has happened downstream.
export function detectKanbanStage(v: StageInput): number {
  let lastDoneId = 0;
  for (const s of SRF_STAGES) {
    if (s.isDone(v)) lastDoneId = s.id;
  }
  if (lastDoneId === 0) return SRF_STAGES[0].id;
  if (lastDoneId >= TOTAL_STAGES) return TOTAL_STAGES;
  return lastDoneId + 1;
}

// Number of completed required stages (0..7), used for completion logic.
export function completedStages(v: StageInput): number {
  return SRF_STAGES.filter((s) => !s.optional && s.isDone(v)).length;
}

// Number of completed stages counting the optional final stage (0..8) — the
// numerator for the "x / 8" progress display shown in the UI.
export function totalCompletedStages(v: StageInput): number {
  return SRF_STAGES.filter((s) => s.isDone(v)).length;
}

/**
 * Every stored value of `srfSubmission` that means "this SRF is finished".
 *
 * There are two, and the difference is a trailing "d". The form and the SRF
 * list offer "Complete" as the only completed status, but
 * the bulk import path wrote "Completed", and the live table holds far more
 * of the latter than the former. Treating only "Complete" as done reports
 * every imported SRF as still ongoing.
 *
 * Exported so nothing has to re-derive the pair — including the SQL in
 * api-server/src/routes/weeklyProgress.ts, which mirrors this list.
 *
 * NOTE: `isFullyComplete` below deliberately still matches "Complete" alone.
 * Widening it flips a large number of records from Ongoing to Closed across
 * the Kanban board, the dashboards and every status counter at once, which is
 * a decision about the live system rather than a code cleanup. Weekly
 * Contract Progress Update reports against the full pair and says so.
 */
export const SRF_COMPLETE_VALUES = ["Complete", "Completed"] as const;

/** Whether a stored submission status is one of the finished ones. */
export function isSubmissionComplete(v: string | null | undefined): boolean {
  return (SRF_COMPLETE_VALUES as readonly string[]).includes(String(v ?? ""));
}

// An SRF is considered fully complete once its SRF Submission status is
// marked "Complete" — the individual stage checklist (used for the progress
// bar / stage nav) still tracks granular progress, but this single field is
// what actually determines whether the SRF as a whole is done.
export function isFullyComplete(v: StageInput): boolean {
  return v.srfSubmission === "Complete";
}

/**
 * Is this SRF's Service Confirmation still owed?
 *
 * Complete submissions with no SC date — the same population the dashboard's
 * "Pending to SC" card counts (`SRF_BUCKETS.pendingToSc` in the API's
 * routes/dashboard.ts), so a contract's own Overview and the dashboard cannot
 * report different money for the same question.
 *
 * The submission status is what narrows it. The SC date alone counts every
 * SRF that merely has an invoice figure keyed in while the job is still being
 * worked — on the live data that is 73 rows against 30 genuinely outstanding,
 * and on one contract it read RM 519,828 where RM 37,775 was owed.
 */
export function isAwaitingSc(v: {
  cancelled?: boolean | null;
  srfSubmission?: string | null;
  scSubmissionDate?: string | null;
}): boolean {
  return !v.cancelled && isFullyComplete(v) && !v.scSubmissionDate?.trim();
}

/**
 * Has the money been received?
 *
 * "Received Payment" is what this app writes, but the column also holds
 * "Paid" on legacy and imported rows — 43 of them — and reading only the
 * first leaves those counted as still outstanding. Mirrors PAID_STATUSES on
 * the server.
 */
export function isPaymentReceived(v: { paymentStatus?: string | null }): boolean {
  const status = (v.paymentStatus ?? "").trim().toLowerCase();
  return status === "received payment" || status === "paid";
}

export type SrfStatus = "Ongoing" | "Closed" | "Cancelled";

// Lifecycle status of an SRF: manual cancellation wins, otherwise a fully
// complete SRF (all required stages) is Closed, and anything else is Ongoing.
export function srfStatus(v: StageInput): SrfStatus {
  if (bool(v.cancelled)) return "Cancelled";
  if (isFullyComplete(v)) return "Closed";
  return "Ongoing";
}
