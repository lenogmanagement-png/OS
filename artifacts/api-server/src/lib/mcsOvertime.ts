import { mcsPeriodBounds, type SheetPeriod } from "./mcsCompletionDate";

type OvertimeEntry = {
  srfId: number;
  sheet: SheetPeriod;
  entry: Record<string, unknown> & { workerName: string };
};

type MonthlyOvertime = {
  srfId: number;
  month: string;
  normalOtHours: number;
  sunPhOtHours: number;
};

function workMonths(sheet: SheetPeriod): string[] {
  const bounds = mcsPeriodBounds(sheet);
  if (!bounds) return [];

  const months: string[] = [];
  const date = new Date(bounds.start);
  for (let day = 0; day < 31 && date <= bounds.end; day++) {
    months.push(date.toISOString().slice(0, 7));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return months;
}

function plottedHours(value: unknown): number {
  const hours = Number(value);
  return Number.isFinite(hours) && hours > 0 ? hours : 0;
}

/** Sum plotted OT by SRF and actual work month across workers and MCS sheets. */
export function mcsOvertimeByMonth(entries: OvertimeEntry[]): MonthlyOvertime[] {
  const monthsBySheet = new Map<number, string[]>();
  const totals = new Map<string, MonthlyOvertime>();

  for (const { srfId, sheet, entry } of entries) {
    if (!entry.workerName?.trim()) continue;
    let months = monthsBySheet.get(sheet.id);
    if (!months) {
      months = workMonths(sheet);
      monthsBySheet.set(sheet.id, months);
    }

    for (const [index, month] of months.entries()) {
      const day = index + 1;
      const normal = plottedHours(entry[`day${day}Ot`]);
      // Fixed and Direct store combined Sun/PH hours. Samur stores Sunday
      // in SunPh and public holiday in Ph.
      const sunPh = plottedHours(entry[`day${day}SunPh`]) + plottedHours(entry[`day${day}Ph`]);
      if (!normal && !sunPh) continue;

      const key = `${srfId}:${month}`;
      const total = totals.get(key) ?? { srfId, month, normalOtHours: 0, sunPhOtHours: 0 };
      total.normalOtHours += normal;
      total.sunPhOtHours += sunPh;
      totals.set(key, total);
    }
  }

  return [...totals.values()].map((row) => ({
    ...row,
    normalOtHours: Number(row.normalOtHours.toFixed(2)),
    sunPhOtHours: Number(row.sunPhOtHours.toFixed(2)),
  }));
}
