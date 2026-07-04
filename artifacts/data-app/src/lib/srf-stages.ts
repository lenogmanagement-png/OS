// Shared SRF workflow stage logic — used by the contract form, the SRF Records
// table, the Kanban board and the Digital Workflow map so the "current stage"
// is computed identically everywhere.

export type StageInput = {
  ctrNumber?: string | null;
  type?: string | null;
  srfReference?: string | null;
  quotationNo?: string | null;
  quotationValue?: number | string | null;
  poNo?: string | null;
  poValue?: number | string | null;
  jobCompleted?: string | null;
  mcsDocStatus?: string | null;
  cost?: number | string | null;
  invoiceNo?: string | null;
  invoiceAmount?: number | string | null;
  srfSubmission?: string | null;
  paymentStatus?: string | null;
};

const str = (v: unknown): boolean =>
  v !== null && v !== undefined && String(v).trim() !== "";
const truthyNum = (v: unknown): boolean => !!v && Number(v) !== 0;
const filledNum = (v: unknown): boolean =>
  v !== null && v !== undefined && String(v) !== "";

export type Stage = {
  id: number;
  name: string;
  short: string;
  desc: string;
  isDone: (v: StageInput) => boolean;
};

export const SRF_STAGES: Stage[] = [
  { id: 1, name: "New Request", short: "Request", desc: "CTR No, Type & SRF Reference",
    isDone: (v) => str(v.ctrNumber) && str(v.type) && str(v.srfReference) },
  { id: 2, name: "Quotation", short: "Quotation", desc: "Quotation No & Value",
    isDone: (v) => str(v.quotationNo) && truthyNum(v.quotationValue) },
  { id: 3, name: "Purchase Order", short: "PO", desc: "PO No, Value & Date",
    isDone: (v) => str(v.poNo) && truthyNum(v.poValue) },
  { id: 4, name: "Job Progress", short: "Job", desc: "Completion, TS & docs",
    isDone: (v) => v.jobCompleted === "Yes" },
  { id: 5, name: "Tech Docs & Cost", short: "Docs & Cost", desc: "MCS, CWC, cost & margin",
    isDone: (v) => str(v.mcsDocStatus) && filledNum(v.cost) },
  { id: 6, name: "Invoice", short: "Invoice", desc: "Invoice No & Amount",
    isDone: (v) => str(v.invoiceNo) && filledNum(v.invoiceAmount) },
  { id: 7, name: "Doc Submission", short: "Submission", desc: "SRF submission & print all",
    isDone: (v) => str(v.srfSubmission) },
  { id: 8, name: "Payment", short: "Payment", desc: "Payment status & dates",
    isDone: (v) => v.paymentStatus === "Paid" },
];

export const TOTAL_STAGES = SRF_STAGES.length;

// The first not-yet-complete stage (1..8). Returns 8 when everything is done.
export function detectCurrentStage(v: StageInput): number {
  for (const s of SRF_STAGES) if (!s.isDone(v)) return s.id;
  return TOTAL_STAGES;
}

// Number of completed stages (0..8), used for progress bars.
export function completedStages(v: StageInput): number {
  return SRF_STAGES.filter((s) => s.isDone(v)).length;
}

export function isFullyComplete(v: StageInput): boolean {
  return completedStages(v) === TOTAL_STAGES;
}
