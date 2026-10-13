/**
 * Turning a timesheet's clock times into the three MCS hour columns.
 *
 * The OCR reads only what is physically written on the sheet — a time in and
 * a time out per day — and every hour figure is derived here. That split is
 * deliberate: a model asked to read *and* apply payroll rules will quietly do
 * arithmetic in its head and get Saturdays wrong. Reading is what it is good
 * at; the rules are ordinary code, and they belong somewhere they can be read
 * and corrected without re-prompting anything.
 *
 * The rules, as payroll states them:
 *
 *   Monday–Friday   first 8 hours are Normal, the rest is OT
 *   Saturday        first 6 hours are Normal, the rest is OT
 *   Sunday          every hour is Sun/PH
 *   Public holiday  every hour is Sun/PH (Wilayah Persekutuan Labuan gazette)
 *
 * One hour of lunch comes off the clocked span first, on every day type
 * including Sunday.
 */

/** Deducted from the clocked span before any hour is classified. */
export const LUNCH_BREAK_HOURS = 1;

/**
 * Hours are counted in half-hours, rounded to the nearest one.
 *
 * A clocked span is rarely a round figure — 08:00 to 17:20 is 8h20m of work
 * after lunch — and payroll counts in halves, so 8.33 is neither payable nor
 * typeable into the sheet (whose inputs step by 0.5). The rounding is to the
 * *nearest* half: 0.24 → 0, 0.26 → 0.5, 0.74 → 0.5, 0.76 → 1.0, with an exact
 * quarter going up.
 *
 * It is applied **once**, to the worked total, before the day is split into
 * Normal and OT. Rounding each column separately instead would let the parts
 * disagree with the whole — two columns of 0.25 rounding to 0.5 apiece and
 * summing to more than the day.
 */
export const HOUR_GRANULARITY = 0.5;

/** Normal hours a full day is worth, before the rest becomes OT. */
export const NORMAL_HOURS_WEEKDAY = 8;
export const NORMAL_HOURS_SATURDAY = 6;

/**
 * Gazetted public holidays for Wilayah Persekutuan Labuan, as `YYYY-MM-DD`.
 *
 * **This list is empty until payroll supplies the gazette.** It is not a
 * placeholder to be filled in from memory: the dates move every year, several
 * are set by lunar observation, and Labuan's list differs from both the
 * federal list and the neighbouring states'. A wrong date silently reclassifies
 * a whole day of somebody's wages between Normal and Sun/PH, so an empty list
 * — which treats a holiday as its ordinary weekday until told otherwise, and
 * leaves the reviewer to correct it in the OCR result — is the safer default.
 *
 * Sundays need no entry here; they are recognised from the date itself.
 */
export const LABUAN_PUBLIC_HOLIDAYS: readonly string[] = [];

export type DayType = "weekday" | "saturday" | "sunday" | "holiday";

/** `YYYY-MM-DD` for a local date, without a timezone shift through ISO. */
export function isoDate(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

/**
 * Which rule a date falls under. A public holiday outranks the weekday it
 * lands on; a holiday falling on a Sunday is simply a Sunday either way.
 */
export function dayTypeFor(
  date: Date,
  holidays: readonly string[] = LABUAN_PUBLIC_HOLIDAYS,
): DayType {
  const dow = date.getDay();
  if (dow === 0) return "sunday";
  if (holidays.includes(isoDate(date))) return "holiday";
  return dow === 6 ? "saturday" : "weekday";
}

/**
 * Minutes since midnight from whatever a person wrote in the box, or null.
 *
 * Handwritten sheets are not consistent and never will be: `8:00`, `0800`,
 * `8.00`, `8am`, `8.00 AM`, `17:30`, `5.30pm` all mean something. Anything
 * that cannot be read as a time — a dash, "OFF", "MC", a blank — is null,
 * which the caller treats as "no hours", never as midnight.
 */
export function parseClock(raw: unknown): number | null {
  if (raw == null) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s || /^(-|—|–|nil|off|mc|al|ph|n\/a)$/.test(s)) return null;

  const meridiem = /(a\.?m\.?|p\.?m\.?)/.exec(s)?.[1]?.replace(/\./g, "") ?? null;
  const digits = s.replace(/(a\.?m\.?|p\.?m\.?)/g, "").trim();

  let hh: number;
  let mm: number;
  const separated = /^(\d{1,2})\s*[:.：]\s*(\d{1,2})$/.exec(digits);
  const bare = /^(\d{3,4})$/.exec(digits);
  const hourOnly = /^(\d{1,2})$/.exec(digits);
  if (separated) {
    hh = Number(separated[1]);
    mm = Number(separated[2]);
  } else if (bare) {
    const v = bare[1]!;
    hh = Number(v.slice(0, v.length - 2));
    mm = Number(v.slice(-2));
  } else if (hourOnly) {
    hh = Number(hourOnly[1]);
    mm = 0;
  } else {
    return null;
  }
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || mm > 59) return null;

  // 12-hour clock only where the sheet actually said am/pm — a bare "5" on a
  // timesheet is 5am by the clock and the reviewer can see it either way.
  if (meridiem === "pm" && hh < 12) hh += 12;
  if (meridiem === "am" && hh === 12) hh = 0;
  if (hh > 24) return null;
  return hh * 60 + mm;
}

export type DayHours = {
  /** As read off the sheet, `HH:MM`, or null where the box was unreadable. */
  timeIn: string | null;
  timeOut: string | null;
  dayType: DayType;
  /** Separate holiday flag for Samur's PH row, including holidays on Sundays. */
  isPublicHoliday: boolean;
  /** Clocked span in hours, before lunch. Null where a time is missing. */
  span: number | null;
  /** Span less the lunch break — what gets classified. */
  worked: number | null;
  normal: number | null;
  ot: number | null;
  sunPh: number | null;
  /** Set where the times imply a shift running past midnight. */
  overnight: boolean;
  /**
   * Why a row produced no hours, for the reviewer. Null when it worked out.
   */
  issue: "missing-time" | "unreadable-time" | "zero-span" | null;
};

const round2 = (n: number) => parseFloat(n.toFixed(2));

/** To the nearest half hour, without leaving a float tail behind. */
export const toNearestHalf = (n: number) =>
  round2(Math.round(n / HOUR_GRANULARITY) * HOUR_GRANULARITY);
const hhmm = (mins: number) =>
  `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

/**
 * One day's hours from its two clock times.
 *
 * A shift whose out-time is at or before its in-time is read as running past
 * midnight rather than as a mistake — night shifts are ordinary — and flagged
 * so a reviewer can disagree.
 */
export function hoursForDay(
  rawIn: unknown,
  rawOut: unknown,
  date: Date,
  holidays: readonly string[] = LABUAN_PUBLIC_HOLIDAYS,
): DayHours {
  const dayType = dayTypeFor(date, holidays);
  const isPublicHoliday = holidays.includes(isoDate(date));
  const inMins = parseClock(rawIn);
  const outMins = parseClock(rawOut);
  const empty = (issue: DayHours["issue"]): DayHours => ({
    timeIn: inMins == null ? null : hhmm(inMins),
    timeOut: outMins == null ? null : hhmm(outMins),
    dayType,
    isPublicHoliday,
    span: null,
    worked: null,
    normal: null,
    ot: null,
    sunPh: null,
    overnight: false,
    issue,
  });

  const wroteSomething = (v: unknown) => String(v ?? "").trim() !== "";
  if (inMins == null || outMins == null) {
    // A box left blank is a day not worked; a box with something illegible in
    // it is a day somebody must look at. They are not the same thing.
    const illegible =
      (inMins == null && wroteSomething(rawIn)) ||
      (outMins == null && wroteSomething(rawOut));
    return empty(illegible ? "unreadable-time" : "missing-time");
  }

  const overnight = outMins <= inMins;
  const spanMins = overnight ? outMins + 24 * 60 - inMins : outMins - inMins;
  if (spanMins <= 0) return empty("zero-span");

  // The span stays exact — it is the evidence, and a reviewer comparing it
  // with the paper should see what the clock said. Only what gets counted is
  // rounded, and only once.
  const span = round2(spanMins / 60);
  const worked = toNearestHalf(Math.max(0, span - LUNCH_BREAK_HOURS));

  let normal = 0;
  let ot = 0;
  let sunPh = 0;
  if (dayType === "sunday" || dayType === "holiday") {
    sunPh = worked;
  } else {
    const cap =
      dayType === "saturday" ? NORMAL_HOURS_SATURDAY : NORMAL_HOURS_WEEKDAY;
    normal = round2(Math.min(worked, cap));
    ot = round2(Math.max(0, worked - cap));
  }

  return {
    timeIn: hhmm(inMins),
    timeOut: hhmm(outMins),
    dayType,
    isPublicHoliday,
    span,
    worked,
    // Zero reads as "nothing in this column" everywhere downstream, and the
    // MCS grid should show an empty cell rather than a 0.
    normal: normal > 0 ? normal : null,
    ot: ot > 0 ? ot : null,
    sunPh: sunPh > 0 ? sunPh : null,
    overnight,
    issue: null,
  };
}

/* ── Billing periods that do not start on the 1st ──────────────────────── */

/**
 * A timesheet does not have to be a calendar month. A sheet running
 * **25 July – 24 August** prints day numbers that climb to 31, restart at 1
 * and stop at 24 — so a bare "3" on that sheet is 3 August, and reading it as
 * 3 July puts a Monday's hours on a Thursday.
 *
 * The day numbers are therefore never trusted on their own. They are resolved
 * against the period the sheet covers, which is a search rather than
 * arithmetic: find the one date between `from` and `to` that falls on that day
 * of the month. For a plain calendar month this collapses to the identity —
 * day 3 is the 3rd — so both kinds of sheet go through the same path.
 */
export type Period = { from: Date; to: Date };

/** `YYYY-MM-DD` to a local midnight Date, or null if it is not one. */
export function parseIsoDate(raw: unknown): Date | null {
  const s = String(raw ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Whole days from `from` to `date`, 0-based. */
export function daysBetween(from: Date, date: Date): number {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const b = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** The period a calendar month covers — the 1st to the last day. */
export function monthPeriod(month: number, year: number): Period {
  return {
    from: new Date(year, month - 1, 1),
    to: new Date(year, month, 0),
  };
}

/** Days in a period, capped — a sheet's grid is 31 columns at most. */
export function periodLength(period: Period): number {
  return daysBetween(period.from, period.to) + 1;
}

/**
 * The date a printed day number refers to inside a period.
 *
 * `ambiguous` is set where the period is long enough to contain that day of
 * the month twice (a range over about a month). The first match is returned so
 * the row is still usable, and the caller can say so rather than pretend.
 */
export function resolvePrintedDay(
  printedDay: number,
  period: Period,
): { date: Date; offset: number; ambiguous: boolean } | null {
  const matches: Date[] = [];
  const total = periodLength(period);
  for (let i = 0; i < total && i < 400; i++) {
    const d = new Date(
      period.from.getFullYear(),
      period.from.getMonth(),
      period.from.getDate() + i,
    );
    if (d.getDate() === printedDay) matches.push(d);
  }
  const date = matches[0];
  if (!date) return null;
  return {
    date,
    offset: daysBetween(period.from, date) + 1,
    ambiguous: matches.length > 1,
  };
}
