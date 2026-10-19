/** MCS stores 31 day slots per worker, indexed from the period's first day. */
export function mcsRangeError(from: string, to: string): string | null {
  const day = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
      ? date.getTime()
      : null;
  };
  const start = day(from);
  const end = day(to);
  if (start == null || end == null) return "Choose a valid start and end date.";
  if (end < start) return "Date to must be on or after Date from.";
  if ((end - start) / 86400000 + 1 > 31)
    return "Each MCS date range can cover up to 31 days. Add another page for the remaining dates.";
  return null;
}
