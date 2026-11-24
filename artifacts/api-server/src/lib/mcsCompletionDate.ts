export type SheetPeriod = {
  id: number;
  month: number;
  year: number;
  dateFrom?: string | null;
  dateTo?: string | null;
};
type PlottedEntry = Record<string, unknown> & {
  mcsSheetId: number;
  workerName: string;
};

function isoDay(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? date
    : null;
}

export function mcsPeriodBounds(sheet: SheetPeriod) {
  if (sheet.dateFrom && sheet.dateTo) {
    const start = isoDay(sheet.dateFrom);
    const end = isoDay(sheet.dateTo);
    return start && end && end >= start ? { start, end } : null;
  }
  if (
    !Number.isInteger(sheet.year) ||
    sheet.year < 1000 ||
    sheet.year > 9999 ||
    !Number.isInteger(sheet.month) ||
    sheet.month < 1 ||
    sheet.month > 12
  ) return null;
  return {
    start: new Date(Date.UTC(sheet.year, sheet.month - 1, 1)),
    end: new Date(Date.UTC(sheet.year, sheet.month, 0)),
  };
}

/** First and last calendar days with positive work, across every MCS range. */
export function mcsPlottedDates(
  sheets: SheetPeriod[],
  entries: PlottedEntry[],
): { startDate: string | null; date: string | null } {
  const periods = new Map<number, { start: Date; end: Date }>();
  for (const sheet of sheets) {
    const bounds = mcsPeriodBounds(sheet);
    if (bounds) periods.set(sheet.id, bounds);
  }
  let earliest: string | null = null;
  let latest: string | null = null;
  for (const entry of entries) {
    const period = periods.get(entry.mcsSheetId);
    if (!period || !entry.workerName?.trim()) continue;
    for (let day = 1; day <= 31; day++) {
      const date = new Date(period.start);
      date.setUTCDate(date.getUTCDate() + day - 1);
      if (date > period.end) break;
      const worked = ["Normal", "Ot", "SunPh", "Ph"].some((kind) => {
        const hours = Number(entry[`day${day}${kind}`]);
        return Number.isFinite(hours) && hours > 0;
      });
      if (!worked) continue;
      const value = date.toISOString().slice(0, 10);
      if (earliest == null || value < earliest) earliest = value;
      if (latest == null || value > latest) latest = value;
    }
  }
  return { startDate: earliest, date: latest };
}

/** Last calendar day with positive plotted work, across every MCS range. */
export function mcsCompletionDate(sheets: SheetPeriod[], entries: PlottedEntry[]): string | null {
  return mcsPlottedDates(sheets, entries).date;
}
