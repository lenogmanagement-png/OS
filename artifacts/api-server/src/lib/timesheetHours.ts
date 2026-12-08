/**
 * Turning a timesheet's clock times into the MCS rows.
 *
 * The OCR reads only what is physically written on the sheet (a time in and a
 * time out per day, plus the written hour columns as a cross check) and every
 * hour figure is derived here. A model asked to read *and* apply payroll rules
 * quietly does arithmetic in its head and gets Saturdays wrong; the rules are
 * ordinary code so they can be read and corrected without re-prompting.
 *
 * The rules, as agreed with the operations team (December 2026) and checked
 * against Azman Bin Jaafar's November 2026 sheet:
 *
 *   Hours        come from Time In and Time Out only. The Normal, OT and
 *                Sun/PH figures written on the sheet only flag a row when
 *                they disagree.
 *   Lunch        one hour comes off only when the shift covers 12:00 to 13:00,
 *                Saturday included.
 *   Day test     worked hours rounded to the nearest 0.5 (an exact 15 minute
 *                tie rounds down). Monday to Friday, 8 or more is one working
 *                day (the top row). Under 8, the hours go on Hourly Normal
 *                with no day mark, for daily and Monthly Manpower alike.
 *   OT start     Time In + 9 h Monday to Thursday, + 9.5 h Friday, + 7 h
 *                Saturday. OT counts completed half hours only (rounds down).
 *   Saturday     Monthly Manpower: one working day for any hours. Daily
 *                manpower: the first 6 hours on Hourly Normal, no day mark.
 *                OT follows the start rule for both.
 *   Sunday / PH  every hour is Sun/PH, completed half hours only.
 *   Crossed out  OT that is struck through or marked as not claimed plots 0
 *                and the row is flagged.
 */

/** Deducted when the shift covers the whole lunch hour, 12:00 to 13:00. */
export const LUNCH_BREAK_HOURS = 1;
export const LUNCH_START_MINUTES = 12 * 60;
export const LUNCH_END_MINUTES = 13 * 60;

/** The MCS grid steps by half an hour. */
export const HOUR_GRANULARITY = 0.5;

/** Worked hours on a weekday that make one working day. */
export const NORMAL_HOURS_WEEKDAY = 8;
/** Hourly Normal a daily-manpower Saturday can carry before the rest waits for OT. */
export const NORMAL_HOURS_SATURDAY = 6;

/** Hours after Time In that OT starts, by weekday (0 = Sunday). */
export const OT_START_AFTER_HOURS = {
  weekday: 9,
  friday: 9.5,
  saturday: 7,
} as const;

/** How an SRF bills labour, from `contracts.type`. */
export type SrfKind = "monthly" | "daily";

/** "Monthly Manpower" is monthly; Manpower Supply, Service and the rest are daily. */
export function srfKindFromContractType(type: unknown): SrfKind {
  return String(type ?? "").toLowerCase().includes("monthly")
    ? "monthly"
    : "daily";
}

/**
 * Gazetted public holidays for Wilayah Persekutuan Labuan, with their names.
 *
 * Source: officeholidays.com Labuan tables for 2026 and 2027, checked on
 * 7 December 2026. Islamic holidays move with moon sighting and the government
 * can gazette extra or in lieu days, so HR should confirm each year and add
 * the next one here. Any hours worked on these dates go to Sun/PH, and the
 * reviewer sees the holiday name on the row.
 */
export const LABUAN_HOLIDAY_NAMES: Readonly<Record<string, string>> = {
  "2026-01-01": "New Year's Day",
  "2026-02-02": "Federal Territory Day",
  "2026-02-03": "Thaipusam (in lieu)",
  "2026-02-17": "Chinese New Year",
  "2026-02-18": "Chinese New Year Holiday",
  "2026-03-07": "Nuzul Al-Quran",
  "2026-03-20": "Hari Raya Aidilfitri Holiday",
  "2026-03-21": "Hari Raya Aidilfitri",
  "2026-03-22": "Hari Raya Aidilfitri Holiday",
  "2026-03-23": "Hari Raya Aidilfitri Holiday",
  "2026-05-01": "Labour Day",
  "2026-05-27": "Hari Raya Haji",
  "2026-05-30": "Pesta Kaamatan",
  "2026-05-31": "Wesak Day / Pesta Kaamatan",
  "2026-06-01": "Birthday of SPB Yang di-Pertuan Agong",
  "2026-06-17": "Awal Muharram",
  "2026-08-25": "Maulidur Rasul",
  "2026-08-31": "National Day",
  "2026-09-16": "Malaysia Day",
  "2026-11-08": "Deepavali",
  "2026-11-09": "Deepavali (in lieu)",
  "2026-12-25": "Christmas Day",
  "2027-01-01": "New Year's Day",
  "2027-02-01": "Federal Territory Day",
  "2027-02-06": "Chinese New Year",
  "2027-02-07": "Chinese New Year Holiday",
  "2027-02-24": "Nuzul Al-Quran",
  "2027-03-10": "Hari Raya Aidilfitri",
  "2027-03-11": "Hari Raya Aidilfitri Holiday",
  "2027-05-01": "Labour Day",
  "2027-05-17": "Hari Raya Haji",
  "2027-05-20": "Wesak Day",
  "2027-05-30": "Pesta Kaamatan",
  "2027-05-31": "Pesta Kaamatan",
  "2027-06-06": "Awal Muharram",
  "2027-06-07": "Birthday of SPB Yang di-Pertuan Agong",
  "2027-08-15": "Maulidur Rasul",
  "2027-08-31": "National Day",
  "2027-09-16": "Malaysia Day",
  "2027-10-29": "Deepavali",
  "2027-12-25": "Christmas Day",
};

/** The holiday dates alone, `YYYY-MM-DD`. Sundays need no entry. */
export const LABUAN_PUBLIC_HOLIDAYS: readonly string[] =
  Object.keys(LABUAN_HOLIDAY_NAMES);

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

/** What else the sheet says about a day, besides its two times. */
export type DayExtras = {
  /** How the SRF bills labour. Decides Saturday. Defaults to daily. */
  kind?: SrfKind;
  /** The OT on that row is struck through or marked as not claimed. */
  otCrossedOut?: boolean;
  /** The figures written in the sheet's own hour columns, for the cross check. */
  writtenNormal?: number | null;
  writtenOt?: number | null;
  writtenSunPh?: number | null;
};

export type DayHours = {
  /** As read off the sheet, `HH:MM`, or null where the box was unreadable. */
  timeIn: string | null;
  timeOut: string | null;
  dayType: DayType;
  /** Separate holiday flag for Samur's PH row, including holidays on Sundays. */
  isPublicHoliday: boolean;
  /** The gazette name of the holiday, where the date is one. */
  holidayName: string | null;
  /** Clocked span in hours, before lunch. Null where a time is missing. */
  span: number | null;
  /** Span less lunch, rounded to the nearest 0.5 (tie down). */
  worked: number | null;
  /**
   * 1 where the day is one working day on the MCS top row. Null otherwise.
   * A working day is stored as `normal` = 8 (weekday) or 6 (Saturday), which
   * is what the editor's `computeWorkingDay` reads back as one day.
   */
  workingDay: 1 | null;
  /** Hourly Normal, or the stored hours of a working day (see above). */
  normal: number | null;
  ot: number | null;
  sunPh: number | null;
  /** Set where the times imply a shift running past midnight. */
  overnight: boolean;
  /** Why a row produced no hours, for the reviewer. Null when it worked out. */
  issue: "missing-time" | "unreadable-time" | "zero-span" | null;
  /** Plain sentences for the reviewer: disagreements, crossed out OT, holidays. */
  flags: string[];
};

const round2 = (n: number) => parseFloat(n.toFixed(2));

/** Nearest half hour from minutes; an exact 15 minute tie rounds down. */
export function roundDayHours(minutes: number): number {
  const m = Math.max(0, Math.round(minutes));
  const halves = Math.floor(m / 30);
  const rest = m - halves * 30;
  return (rest > 15 ? halves + 1 : halves) / 2;
}

/** Completed half hours only, from minutes. OT and Sun/PH use this. */
export function floorHalfHours(minutes: number): number {
  return Math.floor(Math.max(0, Math.round(minutes)) / 30) / 2;
}

/** To the nearest half hour (kept for callers outside the OCR path). */
export const toNearestHalf = (n: number) =>
  round2(Math.round(n / HOUR_GRANULARITY) * HOUR_GRANULARITY);
const hhmm = (mins: number) =>
  `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const written = (n: number | null | undefined): n is number =>
  n != null && Number.isFinite(n);

/**
 * One day's MCS rows from its two clock times.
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
  extras: DayExtras = {},
): DayHours {
  const kind: SrfKind = extras.kind ?? "daily";
  const dayType = dayTypeFor(date, holidays);
  const iso = isoDate(date);
  const isPublicHoliday = holidays.includes(iso);
  const holidayName = isPublicHoliday
    ? (LABUAN_HOLIDAY_NAMES[iso] ?? "Public holiday")
    : null;
  const inMins = parseClock(rawIn);
  const outMins = parseClock(rawOut);
  const flags: string[] = [];
  const empty = (issue: DayHours["issue"]): DayHours => ({
    timeIn: inMins == null ? null : hhmm(inMins),
    timeOut: outMins == null ? null : hhmm(outMins),
    dayType,
    isPublicHoliday,
    holidayName,
    span: null,
    worked: null,
    workingDay: null,
    normal: null,
    ot: null,
    sunPh: null,
    overnight: false,
    issue,
    flags,
  });

  const wroteSomething = (v: unknown) => String(v ?? "").trim() !== "";
  if (inMins == null || outMins == null) {
    // A box left blank is a day not worked; a box with something illegible in
    // it is a day somebody must look at. They are not the same thing.
    const illegible =
      (inMins == null && wroteSomething(rawIn)) ||
      (outMins == null && wroteSomething(rawOut));
    if (illegible)
      flags.push("Time In or Time Out could not be read. Enter this day by hand.");
    return empty(illegible ? "unreadable-time" : "missing-time");
  }

  const overnight = outMins <= inMins;
  const start = inMins;
  const end = overnight ? outMins + 24 * 60 : outMins;
  const spanMins = end - start;
  if (spanMins <= 0) return empty("zero-span");
  if (overnight) flags.push("Shift crosses midnight. Please confirm the times.");

  const coversLunch = start <= LUNCH_START_MINUTES && end >= LUNCH_END_MINUTES;
  const workedMins = spanMins - (coversLunch ? LUNCH_BREAK_HOURS * 60 : 0);
  if (workedMins > 16 * 60)
    flags.push("Shift longer than 16 hours. Please confirm the times.");
  const worked = roundDayHours(workedMins);

  let workingDay: 1 | null = null;
  let normal = 0;
  let ot = 0;
  let sunPh = 0;
  if (dayType === "sunday" || dayType === "holiday") {
    sunPh = floorHalfHours(workedMins);
    if (dayType === "holiday") flags.push(`Public holiday: ${holidayName}.`);
  } else {
    const dow = date.getDay();
    const otAfter =
      dayType === "saturday"
        ? OT_START_AFTER_HOURS.saturday
        : dow === 5
          ? OT_START_AFTER_HOURS.friday
          : OT_START_AFTER_HOURS.weekday;
    ot = floorHalfHours(end - (start + otAfter * 60));
    if (dayType === "saturday") {
      if (kind === "monthly") {
        workingDay = 1;
        normal = NORMAL_HOURS_SATURDAY;
      } else {
        normal = Math.min(worked, NORMAL_HOURS_SATURDAY);
      }
    } else if (worked >= NORMAL_HOURS_WEEKDAY) {
      workingDay = 1;
      normal = NORMAL_HOURS_WEEKDAY;
    } else {
      normal = worked;
    }
  }

  if (extras.otCrossedOut && (ot > 0 || sunPh > 0)) {
    const was = ot > 0 ? ot : sunPh;
    if (ot > 0) ot = 0;
    else sunPh = 0;
    flags.push(
      `OT is crossed out on the sheet, so 0 is plotted (times give ${fmt(was)} h).`,
    );
  }

  // The written columns never decide anything; they only point a reviewer at
  // a row where the paper and the clock disagree.
  if (!extras.otCrossedOut) {
    // Hours written on the row but the OT box left empty, while the times
    // give OT: usually a misread time out. Caught 5 and 25 Nov on Azman.
    if (
      ot > 0 &&
      !written(extras.writtenOt) &&
      (written(extras.writtenNormal) || written(extras.writtenSunPh))
    )
      flags.push(`Times give ${fmt(ot)} h OT, but no OT is written on the sheet.`);
    if (written(extras.writtenOt) && extras.writtenOt !== ot)
      flags.push(`Sheet says ${fmt(extras.writtenOt)} h OT, times give ${fmt(ot)} h.`);
    if (written(extras.writtenSunPh) && extras.writtenSunPh !== sunPh)
      flags.push(
        `Sheet says ${fmt(extras.writtenSunPh)} h Sun/PH, times give ${fmt(sunPh)} h.`,
      );
  }
  if (
    workingDay == null &&
    normal > 0 &&
    written(extras.writtenNormal) &&
    extras.writtenNormal !== 0 &&
    extras.writtenNormal !== normal
  )
    flags.push(
      `Sheet says ${fmt(extras.writtenNormal)} h normal, times give ${fmt(normal)} h.`,
    );

  return {
    timeIn: hhmm(inMins),
    timeOut: hhmm(outMins),
    dayType,
    isPublicHoliday,
    holidayName,
    span: round2(spanMins / 60),
    worked,
    workingDay,
    // Zero reads as "nothing in this column" everywhere downstream, and the
    // MCS grid should show an empty cell rather than a 0.
    normal: normal > 0 ? round2(normal) : null,
    ot: ot > 0 ? round2(ot) : null,
    sunPh: sunPh > 0 ? round2(sunPh) : null,
    overnight,
    issue: null,
    flags,
  };
}

/**
 * Flag rows that have times but nothing in any hour column, on a sheet whose
 * other rows do fill the hour columns in.
 *
 * On a sheet like that, a worked day always has its hours written too, so
 * times on a bare row are most often the model copying a neighbouring row's
 * times onto a blank day (14 and 22 Nov on Azman's sheet). A sheet that only
 * ever records times is left alone. Mutates the days' `flags`.
 */
export function flagTimesWithoutHours(
  days: Iterable<{
    timeIn: string | null;
    timeOut: string | null;
    writtenNormal: number | null;
    writtenOt: number | null;
    writtenSunPh: number | null;
    normal: number | null;
    ot: number | null;
    sunPh: number | null;
    flags: string[];
  }>,
): void {
  const list = [...days];
  const hasWritten = (d: (typeof list)[number]) =>
    d.writtenNormal != null || d.writtenOt != null || d.writtenSunPh != null;
  const writtenRows = list.filter(hasWritten).length;
  if (writtenRows < 3) return;
  for (const d of list) {
    const anyHours = (d.normal ?? 0) + (d.ot ?? 0) + (d.sunPh ?? 0) > 0;
    if (anyHours && d.timeIn && d.timeOut && !hasWritten(d))
      d.flags.push(
        "Times were read on a row with no hours written. Check this day is not blank on the paper.",
      );
  }
}

/**
 * The day of the month a row key from the model stands for, or null.
 *
 * The prompt asks for the bare day number ("2"), but the sheet prints its
 * rows as "2-Nov", and a model told to place values by the printed date will
 * sometimes key the row exactly as printed. A strict `Number(key)` dropped
 * every such row and returned a worker with no days at all, so the forms a
 * timesheet actually uses are all accepted: "2", "02", "2-Nov", "2 Nov",
 * "02/11", "02.11.2026", "Nov 2", "2026-11-02".
 */
export function dayOfMonthFromKey(raw: unknown): number | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  const m =
    iso?.[3] ??
    /^(\d{1,2})(?:\D|$)/.exec(s)?.[1] ??
    /^[A-Za-z]{3,9}\.?\s*(\d{1,2})(?:\D|$)/.exec(s)?.[1] ??
    null;
  if (m == null) return null;
  const n = Number(m);
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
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
