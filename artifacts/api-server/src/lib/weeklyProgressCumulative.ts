export interface DailyProgressAmounts {
  date: string;
  closureAmount: number;
  scAmount: number;
  paidAmount: number;
}

/** The latest six calendar months, carrying forward all earlier activity. */
export function cumulativeProgress(daily: DailyProgressAmounts[], through?: string) {
  const ordered = daily.filter((row) => {
    const timestamp = Date.parse(row.date);
    return Number.isFinite(timestamp) &&
      new Date(timestamp).toISOString().slice(0, 10) === row.date &&
      (!through || row.date <= through);
  }).sort((a, b) => a.date.localeCompare(b.date));
  if (!ordered.length) return { series: [], totalMonths: 0 };

  const firstMonth = ordered[0].date.slice(0, 7);
  const start = new Date(`${firstMonth}-01T00:00:00Z`);
  const end = new Date(`${through ?? ordered.at(-1)!.date}T00:00:00Z`);
  const totalMonths = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    end.getUTCMonth() - start.getUTCMonth() + 1;
  const windowStart = new Date(end);
  windowStart.setUTCDate(1);
  windowStart.setUTCMonth(windowStart.getUTCMonth() - 5);
  if (windowStart > start) start.setTime(windowStart.getTime());

  const totals = { closureAmount: 0, scAmount: 0, paidAmount: 0 };
  const series: (DailyProgressAmounts & { month: string })[] = [];
  let eventIndex = 0;
  for (const day = new Date(start); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    while (eventIndex < ordered.length && ordered[eventIndex].date <= date) {
      const row = ordered[eventIndex++];
      totals.closureAmount += row.closureAmount;
      totals.scAmount += row.scAmount;
      totals.paidAmount += row.paidAmount;
    }
    series.push({ date, month: date.slice(0, 7), ...totals });
  }
  return { series, totalMonths };
}
