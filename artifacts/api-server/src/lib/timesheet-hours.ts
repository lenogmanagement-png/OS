// Timesheet plotting engine for the Manpower Control Sheet (MCS).
//
// The OCR model only transcribes what is written on a timesheet (Time In,
// Time Out, the hour columns as written, crossed out marks). Everything
// below turns those raw times into the four MCS rows, using the rules
// agreed with the owner on 7 December 2026:
//
//   H1  Hours come from Time In and Time Out only. Written hour columns are
//       a cross check: a mismatch flags the row, it never changes the plot.
//   H2  1 hour lunch is deducted only when the shift covers 12:00 to 13:00.
//   H3  The Day test uses worked hours rounded to the nearest 0.5, an exact
//       15 minute tie rounding down (7 h 54 m counts as 8).
//   H4  OT starts at Time In + 9 h (Mon to Thu), + 9.5 h (Fri), + 7 h (Sat).
//   H5  OT (Normal and Sun/PH) counts completed half hours only (round down).
//   H6  OT crossed out on the sheet ("x mau claim") plots 0 and is flagged.
//   R1  Mon to Fri: 8 h or more is Day 1, under 8 goes to Hourly Normal.
//   R2  Saturday: Monthly Manpower is Day 1 for any hours; daily manpower
//       puts the first 6 hours on Hourly Normal. OT per H4/H5 for both.
//   R3  Sunday and R4 Labuan public holidays: all hours on OT Sun/PH.
//
// This file has no imports on purpose so `node --test` can run it directly.

export type SrfKind = "monthly" | "daily";
export type DayType = "weekday" | "saturday" | "sunday" | "holiday";

export interface TranscribedDay {
  /** ISO date, YYYY-MM-DD */
  date: string;
  timeIn: string | null;
  timeOut: string | null;
  writtenNormal?: number | null;
  writtenOt?: number | null;
  writtenSunPh?: number | null;
  otCrossedOut?: boolean;
  unreadable?: boolean;
}

export interface PlottedDay {
  date: string;
  dayType: DayType;
  holidayName: string | null;
  timeIn: string | null;
  timeOut: string | null;
  /** Worked minutes after lunch, null when the times could not be read */
  workedMinutes: number | null;
  /** MCS top row: 1 for a full day, null otherwise */
  workingDay: 1 | null;
  hourlyNormal: number | null;
  ot: number | null;
  sunPh: number | null;
  flags: string[];
}

const LUNCH_START = 12 * 60;
const LUNCH_END = 13 * 60;
const LONG_SHIFT_MINUTES = 16 * 60;

/**
 * Normalise a handwritten or printed time into "HH:MM" (24 hour).
 * Accepts "730", "0730", "7:30", "7.30", "19:27", "1927", "7:30 AM",
 * "4:30pm". Returns null when it cannot be read as a valid time.
 */
export function normalizeTime(raw: unknown): string | null {
  if (raw == null) return null;
  let s = String(raw).trim().toLowerCase();
  if (!s) return null;
  let meridiem: "am" | "pm" | null = null;
  const m = s.match(/\s*([ap])\.?\s*m\.?$/);
  if (m) {
    meridiem = m[1] === "a" ? "am" : "pm";
    s = s.slice(0, m.index).trim();
  }
  s = s.replace(/[.\-h]/g, ":").replace(/\s+/g, "");
  let hh: number;
  let mm: number;
  if (/^\d{1,2}:\d{2}$/.test(s)) {
    const [a, b] = s.split(":");
    hh = Number(a);
    mm = Number(b);
  } else if (/^\d{3,4}$/.test(s)) {
    hh = Number(s.slice(0, s.length - 2));
    mm = Number(s.slice(-2));
  } else if (/^\d{1,2}$/.test(s)) {
    hh = Number(s);
    mm = 0;
  } else {
    return null;
  }
  if (meridiem === "pm" && hh < 12) hh += 12;
  if (meridiem === "am" && hh === 12) hh = 0;
  if (hh === 24 && mm === 0) hh = 0;
  if (!Number.isInteger(hh) || !Number.isInteger(mm)) return null;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Nearest 0.5 hour, an exact 15 minute tie rounds down (H3). */
export function roundDayHours(minutes: number): number {
  const halves = Math.floor(minutes / 30);
  const rest = minutes - halves * 30;
  return (rest > 15 ? halves + 1 : halves) / 2;
}

/** Completed half hours only (H5). */
export function floorHalfHours(minutes: number): number {
  return Math.floor(Math.max(0, minutes) / 30) / 2;
}

function dayTypeFor(
  date: string,
  holidays: Readonly<Record<string, string>>,
): { dayType: DayType; holidayName: string | null } {
  if (holidays[date])
    return { dayType: "holiday", holidayName: holidays[date] };
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (dow === 0) return { dayType: "sunday", holidayName: null };
  if (dow === 6) return { dayType: "saturday", holidayName: null };
  return { dayType: "weekday", holidayName: null };
}

function isFriday(date: string): boolean {
  return new Date(`${date}T00:00:00Z`).getUTCDay() === 5;
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function hasValue(n: number | null | undefined): n is number {
  return n != null && Number.isFinite(n) && n !== 0;
}

/**
 * Plot one transcribed timesheet day into MCS rows. Returns null for a day
 * with nothing on it (no times and no written hours), so blank rows simply
 * stay blank.
 */
export function plotDay(
  day: TranscribedDay,
  kind: SrfKind,
  holidays: Readonly<Record<string, string>>,
): PlottedDay | null {
  const timeIn = normalizeTime(day.timeIn);
  const timeOut = normalizeTime(day.timeOut);
  const { dayType, holidayName } = dayTypeFor(day.date, holidays);
  const anyWritten =
    hasValue(day.writtenNormal) ||
    hasValue(day.writtenOt) ||
    hasValue(day.writtenSunPh);

  const base: PlottedDay = {
    date: day.date,
    dayType,
    holidayName,
    timeIn,
    timeOut,
    workedMinutes: null,
    workingDay: null,
    hourlyNormal: null,
    ot: null,
    sunPh: null,
    flags: [],
  };

  if (!timeIn || !timeOut) {
    if (!anyWritten && !day.timeIn && !day.timeOut && !day.unreadable)
      return null;
    base.flags.push(
      "Time In or Time Out could not be read. Enter this day by hand.",
    );
    return base;
  }

  const start = toMinutes(timeIn);
  let end = toMinutes(timeOut);
  if (end <= start) {
    end += 24 * 60; // overnight shift
    base.flags.push("Shift crosses midnight. Please confirm.");
  }
  const coversLunch = start <= LUNCH_START && end >= LUNCH_END;
  const worked = end - start - (coversLunch ? 60 : 0);
  base.workedMinutes = worked;
  if (worked > LONG_SHIFT_MINUTES)
    base.flags.push("Shift longer than 16 hours. Please confirm the times.");
  if (day.unreadable)
    base.flags.push("Part of this row was hard to read. Please check it.");

  if (dayType === "sunday" || dayType === "holiday") {
    base.sunPh = floorHalfHours(worked) || null;
    if (dayType === "holiday")
      base.flags.push(`Worked on a public holiday (${holidayName}).`);
  } else {
    const otOffset =
      dayType === "saturday" ? 7 * 60 : isFriday(day.date) ? 9.5 * 60 : 9 * 60;
    const ot = floorHalfHours(end - (start + otOffset));
    const dayHours = roundDayHours(worked);
    if (dayType === "saturday") {
      if (kind === "monthly") base.workingDay = 1;
      else base.hourlyNormal = Math.min(dayHours, 6) || null;
    } else if (dayHours >= 8) {
      base.workingDay = 1;
    } else {
      base.hourlyNormal = dayHours || null;
    }
    base.ot = ot || null;
  }

  if (day.otCrossedOut && (base.ot || base.sunPh)) {
    const was = base.ot ?? base.sunPh ?? 0;
    if (base.ot) base.ot = null;
    else base.sunPh = null;
    base.flags.push(
      `OT is crossed out on the sheet, so 0 is plotted (times give ${fmt(was)} h).`,
    );
  }

  // H1 cross check against what is written on the sheet.
  if (!day.otCrossedOut) {
    const wOt = day.writtenOt ?? null;
    if (wOt != null && Number.isFinite(wOt) && wOt !== (base.ot ?? 0))
      base.flags.push(
        `Sheet says ${fmt(wOt)} h OT, times give ${fmt(base.ot ?? 0)} h.`,
      );
    const wSun = day.writtenSunPh ?? null;
    if (wSun != null && Number.isFinite(wSun) && wSun !== (base.sunPh ?? 0))
      base.flags.push(
        `Sheet says ${fmt(wSun)} h Sun/PH, times give ${fmt(base.sunPh ?? 0)} h.`,
      );
  }
  if (base.hourlyNormal != null && hasValue(day.writtenNormal)) {
    if (day.writtenNormal !== base.hourlyNormal)
      base.flags.push(
        `Sheet says ${fmt(day.writtenNormal)} h normal, times give ${fmt(base.hourlyNormal)} h.`,
      );
  }
  return base;
}

export function plotDays(
  days: TranscribedDay[],
  kind: SrfKind,
  holidays: Readonly<Record<string, string>>,
): PlottedDay[] {
  const out: PlottedDay[] = [];
  for (const d of days) {
    const p = plotDay(d, kind, holidays);
    if (p) out.push(p);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function srfKindFromContractType(type: unknown): SrfKind {
  return String(type ?? "")
    .trim()
    .toLowerCase() === "monthly manpower"
    ? "monthly"
    : "daily";
}

export interface PlotTotals {
  workingDays: number;
  hourlyNormal: number;
  ot: number;
  sunPh: number;
}

export function totals(days: PlottedDay[]): PlotTotals {
  return days.reduce<PlotTotals>(
    (acc, d) => ({
      workingDays: acc.workingDays + (d.workingDay ?? 0),
      hourlyNormal: acc.hourlyNormal + (d.hourlyNormal ?? 0),
      ot: acc.ot + (d.ot ?? 0),
      sunPh: acc.sunPh + (d.sunPh ?? 0),
    }),
    { workingDays: 0, hourlyNormal: 0, ot: 0, sunPh: 0 },
  );
}
