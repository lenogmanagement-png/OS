/**
 * Weekly Contract Progress Update.
 *
 * Hand-written client, like every module added after openapi.yaml stopped
 * being the source of truth — same shape as its neighbours here.
 *
 * The week runs Saturday to Friday, counted by date.
 */

export interface WeeklyProgressRow {
  contractId: number;
  ctrNumber: string | null;
  description: string | null;
  plant: string | null;
  client: string | null;
  /** SRFs that reached Closed inside the week. */
  closureCount: number;
  /** Their invoiced value, in RM. */
  closureAmount: number;
  /** SRFs whose Service Confirmation was submitted inside the week. */
  scCount: number;
  scAmount: number;
  /** SRFs marked Received Payment inside the week (stamped since 2026-09-25). */
  paidCount: number;
  paidAmount: number;
}

export interface WeeklyProgress {
  /** Saturday of the reported week, YYYY-MM-DD. */
  weekStart: string;
  /** Friday of the same week. */
  weekEnd: string;
  /** Daily running invoice amounts through weekEnd, first six calendar months. */
  cumulative: {
    totalMonths: number;
    series: {
      date: string;
      month: string;
      closureAmount: number;
      scAmount: number;
      paidAmount: number;
    }[];
  };
  rows: WeeklyProgressRow[];
  /** One entry per day, Saturday to Friday. */
  daily: { date: string; closed: number; sc: number; paid: number }[];
  totals: Pick<
    WeeklyProgressRow,
    | "closureCount"
    | "closureAmount"
    | "scCount"
    | "scAmount"
    | "paidCount"
    | "paidAmount"
  >;
}

export interface PendingPoRow {
  id: number;
  contractId: number;
  contractTitle: string;
  srfReference: string | null;
  description: string | null;
  sectionFreeText: string | null;
  quotationNo: string | null;
  quotationValue: number | null;
  dateStart: string | null;
  dateEnd: string | null;
  status: "Ongoing" | "Starting soon";
  /** Days until the job starts, for "Starting soon"; null once started. */
  daysToStart: number | null;
}

async function request<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: "include" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}

const contractQs = (contractIds: string[]) =>
  contractIds.length > 0
    ? `contractId=${encodeURIComponent(contractIds.join(","))}`
    : "";

/** One week of closures, SCs and payments, per contract and per day. */
export function getWeeklyProgress(
  weekStart: string,
  contractIds: string[] = [],
): Promise<WeeklyProgress> {
  const qs = [
    `weekStart=${encodeURIComponent(weekStart)}`,
    contractQs(contractIds),
  ]
    .filter(Boolean)
    .join("&");
  return request<WeeklyProgress>(`/api/contracts/weekly-progress?${qs}`);
}

/** SRFs with no PO yet whose job is running or starts within five days. */
export function getPendingPo(
  contractIds: string[] = [],
): Promise<{ today: string; horizon: string; rows: PendingPoRow[] }> {
  const qs = contractQs(contractIds);
  return request(
    `/api/contracts/weekly-progress/pending-po${qs ? `?${qs}` : ""}`,
  );
}

/** Saturday of the Saturday–Friday week `date` falls in. Mirrors the server. */
export function weekStartOf(date: Date): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // getDay: 0 = Sunday … 6 = Saturday; step back to the last Saturday.
  d.setDate(d.getDate() - ((d.getDay() + 1) % 7));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** `weekStart` shifted by whole weeks, staying on a Saturday. */
export function shiftWeeks(weekStart: string, weeks: number): string {
  const d = new Date(weekStart + "T00:00:00");
  d.setDate(d.getDate() + weeks * 7);
  return weekStartOf(d);
}

export interface NextMonthPo {
  /** The month reported, YYYY-MM (next month unless one was asked for). */
  month: string;
  totals: { active: number; withPo: number; srfNoPo: number; noSrf: number };
  byContract: {
    contractId: number;
    /** The bracketed tag from the contract title, e.g. "OS1". */
    code: string;
    title: string;
    active: number;
    withPo: number;
    srfNoPo: number;
    noSrf: number;
  }[];
  /** Active manpower with no PO for the month, SRF or not. */
  missing: {
    manpowerId: number;
    contractId: number;
    contractCode: string;
    contractTitle: string;
    name: string | null;
    position: string;
    srfs: { id: number; srfReference: string | null; poNo: string | null }[];
    hasSrf: boolean;
    hasPo: boolean;
    status: "SRF, no PO" | "No SRF";
  }[];
}

/** PO/SRF coverage of active manpower for a month (default next month). */
export function getNextMonthPo(
  contractIds: string[] = [],
  month?: string,
): Promise<NextMonthPo> {
  const qs = [contractQs(contractIds), month ? `month=${month}` : ""]
    .filter(Boolean)
    .join("&");
  return request(
    `/api/contracts/weekly-progress/next-month-po${qs ? `?${qs}` : ""}`,
  );
}
