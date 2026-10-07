/**
 * HR Contract Administration → Potential Manpower.
 *
 * Hand-written client, same shape as the other HR modules: a local
 * `request<T>()`, `credentials: "include"`, interfaces mirroring the server
 * (routes/hrPotentialManpower.ts, schema hr_potential_manpower).
 */

/**
 * The onboarding steps and the statuses each can take, in pipeline order —
 * mirrors POTENTIAL_MANPOWER_STEPS in lib/db/src/schema/hrPotentialManpower.ts,
 * which the server validates against. The first status is each step's
 * starting point.
 */
export const POTENTIAL_STEPS = {
  clientConfirmation: ["Not Submitted", "Submitted to Client", "Approved", "Rejected"],
  documentSubmission: ["Pending", "Partially Submitted", "Complete"],
  applicationForm: ["Pending", "Sent to Candidate", "Received"],
  offerLetter: ["Pending", "Issued", "Signed", "Declined"],
  onboardStatus: ["Pending", "In Progress", "Completed"],
  confirmation: ["Pending", "Confirmed", "Withdrawn"],
} as const;

export type PotentialStep = keyof typeof POTENTIAL_STEPS;

export const STEP_LABELS: Record<PotentialStep, string> = {
  clientConfirmation: "Confirmation from Client",
  documentSubmission: "Document Submission",
  applicationForm: "Application Form",
  offerLetter: "Offer Letter",
  onboardStatus: "Onboard Status",
  confirmation: "Confirmation",
};

/**
 * The status that means a step is done. Every step before Confirmation at
 * done is what "ready to confirm" means; confirming before then is allowed,
 * but the page says which steps are still open.
 */
export const STEP_DONE: Record<Exclude<PotentialStep, "confirmation">, string> = {
  clientConfirmation: "Approved",
  documentSubmission: "Complete",
  applicationForm: "Received",
  offerLetter: "Signed",
  onboardStatus: "Completed",
};

export interface PotentialManpower {
  id: number;
  name: string;
  nric: string | null;
  phone: string | null;
  position: string | null;
  contractId: number | null;
  /** YYYY-MM-DD. Becomes the worker's contract start date on confirmation. */
  expectedStartDate: string | null;
  /**
   * Basic salary, RM. A `numeric` column, so a two-decimal string; it becomes
   * the worker's Basic Salary on confirmation. The server also accepts what
   * a person types — "3,500" or "RM 3500".
   */
  salary: string | null;
  pic: string | null;
  clientConfirmation: string;
  documentSubmission: string;
  applicationForm: string;
  offerLetter: string;
  onboardStatus: string;
  confirmation: string;
  remark: string | null;
  /** The worker confirmation created on the contract. */
  manpowerId: number | null;
  confirmedAt: string | null;
  confirmedByName: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  contractCtrNumber: string | null;
  contractPlant: string | null;
  contractSubLocation: string | null;
  contractDescription: string | null;
}

export interface PotentialContract {
  id: number;
  ctrNumber: string | null;
  plant: string | null;
  subLocation: string | null;
  description: string | null;
  cancelled: boolean;
}

export type PotentialChanges = Partial<
  Pick<
    PotentialManpower,
    | "name"
    | "nric"
    | "phone"
    | "position"
    | "contractId"
    | "expectedStartDate"
    | "salary"
    | "pic"
    | "remark"
    | PotentialStep
  >
>;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as T;
}

export function listPotentialManpower(): Promise<PotentialManpower[]> {
  return request<PotentialManpower[]>("/api/hr/potential-manpower");
}

export function listPotentialContracts(): Promise<PotentialContract[]> {
  return request<PotentialContract[]>("/api/hr/potential-manpower/contracts");
}

export function createPotentialManpower(values: PotentialChanges): Promise<PotentialManpower> {
  return request<PotentialManpower>("/api/hr/potential-manpower", {
    method: "POST",
    body: JSON.stringify(values),
  });
}

/** Setting `confirmation: "Confirmed"` onboards them — see the server. */
export function updatePotentialManpower(id: number, changes: PotentialChanges): Promise<PotentialManpower> {
  return request<PotentialManpower>(`/api/hr/potential-manpower/${id}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
}

export function deletePotentialManpower(id: number): Promise<void> {
  return request<void>(`/api/hr/potential-manpower/${id}`, { method: "DELETE" });
}

/** CTR number · plant · sub location — the parts a person tells contracts apart by. */
export function potentialContractLabel(c: {
  id: number;
  ctrNumber: string | null;
  plant: string | null;
  subLocation: string | null;
}): string {
  const parts = [c.ctrNumber, c.plant, c.subLocation].filter(
    (v): v is string => typeof v === "string" && v.trim() !== "",
  );
  return parts.length ? parts.join(" · ") : `Contract #${c.id}`;
}
