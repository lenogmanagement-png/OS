/** TA cost quantities, calculated per day without changing attendance or claims. */
export function taCostTotals(days: Array<{
  dayOfWeek: number;
  workingDay: number | null;
  normal: number | null;
  ot: number | null;
  sunPh: number | null;
  ph?: number | null;
}>) {
  let workingDays = 0, normal = 0, ot = 0, sunPh = 0;
  for (const day of days) {
    const holidayHours = (day.sunPh ?? 0) + (day.ph ?? 0);
    // The MCS Sun/PH column identifies holidays as well as Sundays.
    if (holidayHours > 0 || day.dayOfWeek === 0) {
      if (holidayHours > 0 || (day.normal ?? 0) > 0 || (day.ot ?? 0) > 0 || (day.workingDay ?? 0) > 0) sunPh += 11;
      continue;
    }
    const saturday = day.dayOfWeek === 6;
    const normalHours = day.normal ?? 0;
    if ((day.workingDay ?? 0) > 0) workingDays += day.workingDay!;
    else if (normalHours >= (saturday ? 6 : 8)) workingDays += 1;
    else normal += Math.min(11, normalHours + Math.min(day.ot ?? 0, saturday ? 5 : 3));
    ot += Math.max(0, (day.ot ?? 0) - (saturday ? 5 : 3));
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return { workingDays: round(workingDays), normal: round(normal), ot: round(ot), sunPh: round(sunPh) };
}
