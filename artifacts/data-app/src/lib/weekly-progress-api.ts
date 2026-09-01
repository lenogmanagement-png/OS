/**
 * Weekly Contract Progress Update.
 *
 * Hand-written client, like every module added after openapi.yaml stopped
 * being the source of truth — same shape as its neighbours here.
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
}

export interface WeeklyProgress {
  /** Monday of the reported week, YYYY-MM-DD. */
  weekStart: string;
  /** Sunday of the same week. */
  weekEnd: string;
  rows: WeeklyProgressRow[];
  totals: Pick<
    WeeklyProgressRow,
    "closureCount" | "closureAmount" | "scCount" | "scAmount"
  >;
}

async function request<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: "include" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}

/** One week of closure and service-confirmation activity, per contract. */
export function getWeeklyProgress(weekStart: string): Promise<WeeklyProgress> {
  return request<WeeklyProgress>(
    `/api/contracts/weekly-progress?weekStart=${encodeURIComponent(weekStart)}`,
  );
}

/** Monday of the week `date` falls in, as YYYY-MM-DD. Mirrors the server's. */
export function weekStartOf(date: Date): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // getDay: 0 = Sunday, which is the END of a Monday-based week, not its start.
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** `weekStart` shifted by whole weeks, staying on a Monday. */
export function shiftWeeks(weekStart: string, weeks: number): string {
  const d = new Date(weekStart + "T00:00:00");
  d.setDate(d.getDate() + weeks * 7);
  return weekStartOf(d);
}
