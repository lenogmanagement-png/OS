// Malaysia / Federal Territory of Labuan public holidays — compiled from
// public sources, covers 2025–2026 only. IMPORTANT: fixed-date holidays
// (New Year, Labour Day, Federal Territory Day, Merdeka, Malaysia Day,
// Christmas) are reliable. Moving Islamic holidays (Hari Raya, Awal
// Muharram) and lunar ones (Chinese New Year, Deepavali) depend on moon
// sighting / almanac and can shift by a day even close to the date —
// different sources disagreed with each other while compiling this list.
// Verify against the official Cabinet gazette (kabinet.gov.my) before
// relying on this for actual pay calculations, and this needs a fresh
// list added for 2027 and beyond when the time comes.
export const MALAYSIA_PUBLIC_HOLIDAYS: Record<string, string> = {
  "2025-01-01": "New Year's Day",
  "2025-01-29": "Chinese New Year",
  "2025-01-30": "Chinese New Year (Day 2)",
  "2025-02-01": "Federal Territory Day",
  "2025-03-31": "Hari Raya Aidilfitri",
  "2025-04-01": "Hari Raya Aidilfitri (Day 2)",
  "2025-05-01": "Labour Day",
  "2025-05-12": "Wesak Day",
  "2025-05-30": "Harvest Festival (Kaamatan)",
  "2025-05-31": "Harvest Festival (Kaamatan) Day 2",
  "2025-06-02": "Agong's Birthday",
  "2025-06-07": "Hari Raya Aidiladha",
  "2025-06-27": "Awal Muharram",
  "2025-08-31": "Merdeka Day",
  "2025-09-16": "Malaysia Day",
  "2025-09-05": "Prophet Muhammad's Birthday",
  "2025-10-21": "Deepavali",
  "2025-12-25": "Christmas Day",
  "2026-01-01": "New Year's Day",
  "2026-02-01": "Federal Territory Day",
  "2026-02-02": "Federal Territory Day (Day 2)",
  "2026-02-17": "Chinese New Year",
  "2026-02-18": "Chinese New Year (Day 2)",
  "2026-03-20": "Hari Raya Aidilfitri",
  "2026-03-21": "Hari Raya Aidilfitri (Day 2)",
  "2026-05-01": "Labour Day",
  "2026-05-27": "Hari Raya Aidiladha",
  "2026-05-30": "Harvest Festival (Kaamatan)",
  "2026-05-31": "Harvest Festival (Kaamatan) Day 2",
  "2026-06-01": "Agong's Birthday",
  "2026-06-16": "Awal Muharram",
  "2026-08-25": "Prophet Muhammad's Birthday",
  "2026-08-31": "Merdeka Day",
  "2026-09-16": "Malaysia Day",
  "2026-11-08": "Deepavali",
  "2026-12-25": "Christmas Day",
};

/**
 * Formats a Date as "YYYY-MM-DD" using its LOCAL calendar date — never
 * via toISOString(), which converts to UTC first. In a timezone ahead of
 * UTC (like Malaysia, UTC+8), a Date built from local midnight shifts
 * back a full day once toISOString() converts it, e.g. local midnight
 * 1 Aug becomes "2026-07-31" in UTC. This is what caused new timesheets
 * to save as one day earlier than what was actually typed.
 */
export function toLocalDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function knownHolidayName(dateStr: string): string | null {
  return MALAYSIA_PUBLIC_HOLIDAYS[dateStr] ?? null;
}

export function isSunday(dateStr: string): boolean {
  return new Date(dateStr + "T00:00:00").getDay() === 0;
}

export function isSaturday(dateStr: string): boolean {
  return new Date(dateStr + "T00:00:00").getDay() === 6;
}

/** "Sunday", the holiday's name, or "" — same fallback used for the
 * remark field on both the entry screen and the printed document. */
export function defaultRemarkFor(dateStr: string): string {
  const holiday = knownHolidayName(dateStr);
  if (holiday) return holiday;
  if (isSunday(dateStr)) return "Sunday";
  return "";
}
