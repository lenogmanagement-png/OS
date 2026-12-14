/**
 * When a placement counts as Active Manpower, month by month.
 *
 * `manpower.status` alone says only "Active now" or "Inactive now". Reading
 * it as true for every month made a leaver vanish from the months they
 * worked: the PO/SRF Tracker lost their history and Payroll Summary dropped
 * them from the month they left. `manpower.inactive_from` (the first day the
 * person no longer works, i.e. the day after their last working day) fixes
 * that. Jason's rule (2026-12-14): a person appears in every month that holds
 * at least one of their working days, and disappears from the month after
 * their last working day.
 *
 * Pure functions, no database: the API and the web app both import this, so
 * a screen and the endpoint behind it can never disagree on who is Active.
 */

export type ActivityFields = {
  status?: string | null;
  inactiveFrom?: string | null;
  discardedAt?: Date | string | null;
};

/** Where an inactive date came from. */
export const INACTIVE_SOURCES = ["hrms_termination", "manual"] as const;
export type InactiveSource = (typeof INACTIVE_SOURCES)[number];

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

/** YYYY-MM-DD that is a real calendar date. */
export function isIsoDay(v: unknown): v is string {
  if (typeof v !== "string" || !ISO_DAY.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Today in Malaysian time, YYYY-MM-DD. */
export function todayMyt(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
}

/** The current month in Malaysian time, YYYY-MM. */
export function currentMonthMyt(now: Date = new Date()): string {
  return todayMyt(now).slice(0, 7);
}

/** `day` moved by `days` calendar days. */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The inactive date for a last working day: the day after it. */
export function inactiveFromFor(lastWorkingDay: string): string {
  return addDays(lastWorkingDay, 1);
}

/** The last working day an inactive date stands for. */
export function lastWorkingDayOf(inactiveFrom: string): string {
  return addDays(inactiveFrom, -1);
}

/**
 * Whether the placement is Active Manpower in `month` (YYYY-MM).
 *
 * With an inactive date: Active in every month that starts before it, so the
 * month of the last working day is included and the month after is not.
 * Without one: today's flag, unchanged — a placement made Inactive with no
 * date is still hidden from every month until someone gives it a date.
 */
export function activeInMonth(p: ActivityFields, month: string): boolean {
  if (p.discardedAt) return false;
  if (!MONTH.test(month)) return false;
  if (p.inactiveFrom && isIsoDay(p.inactiveFrom))
    return p.inactiveFrom > `${month}-01`;
  return (p.status || "Active") === "Active";
}

/** Whether the placement is Active Manpower on `day` (YYYY-MM-DD). */
export function activeOnDay(p: ActivityFields, day: string): boolean {
  if (p.discardedAt) return false;
  if (p.inactiveFrom && isIsoDay(p.inactiveFrom)) return p.inactiveFrom > day;
  return (p.status || "Active") === "Active";
}

/** What `status` should read today for a placement with this inactive date. */
export function statusForInactiveFrom(inactiveFrom: string, today: string = todayMyt()): "Active" | "Inactive" {
  return inactiveFrom <= today ? "Inactive" : "Active";
}

/**
 * The short label a screen shows for a dated leaver, or null for anyone
 * without an inactive date. "Leaving 15 Dec 2026" while the last day is still
 * ahead, "Left 15 Dec 2026" once it has passed.
 */
export function leaverLabel(
  p: { inactiveFrom?: string | null; inactiveSource?: string | null },
  today: string = todayMyt(),
): string | null {
  if (!p.inactiveFrom || !isIsoDay(p.inactiveFrom)) return null;
  const last = lastWorkingDayOf(p.inactiveFrom);
  const shown = new Date(`${last}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const verb = p.inactiveFrom > today ? "Leaving" : "Left";
  const who = p.inactiveSource === "hrms_termination" ? " (HRMS)" : "";
  return `${verb} ${shown}${who}`;
}
