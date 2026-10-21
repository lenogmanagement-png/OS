import type { McsClaimLine } from "./schema/timesheets";

export const SAMUR_HOUR_SOURCES = [
  { value: "normal", label: "Normal Hours" },
  { value: "ot", label: "Normal OT Hours" },
  // Retain the existing key so saved Sunday mappings and hours stay linked.
  { value: "sun_ph", label: "Sunday OT Hours" },
  { value: "ph", label: "Public Holiday OT Hours" },
  { value: "total", label: "All Hours" },
  { value: "monthly", label: "Monthly (Assign 1 per pax)" },
] as const;
export type SamurHourType = (typeof SAMUR_HOUR_SOURCES)[number]["value"];
export type SamurDay = { normal?: number | string | null; ot?: number | string | null; sunPh?: number | string | null; ph?: number | string | null };
export type SamurPeriod = { month: number; year: number; dateFrom?: string | null; dateTo?: string | null };
export type SamurTotals = Record<Exclude<SamurHourType, "monthly">, number>;
export type SamurRateLine = {
  id: number; label: string; itemCode?: string | null;
  rate?: number | string | null; mcsHourType?: string | null;
};
export type SamurRateItem = { id: number; itemDescription: string; lines: SamurRateLine[] };
export type SamurWorker = {
  workerName: string; position?: string | null; sorItemId?: number | null;
  days: Record<number, SamurDay>;
};

export function isSamurHourType(value: unknown): value is SamurHourType {
  return SAMUR_HOUR_SOURCES.some((source) => source.value === value);
}

/** Monthly sources bill once per worker; other assignments use plotted hours. */
export function samurRateUnit(source: unknown): "Month" | "Hours" {
  return source === "monthly" ? "Month" : "Hours";
}

const round2 = (value: number) => Math.round(value * 100) / 100;
function hours(value: unknown): number {
  if (value == null || value === "") return 0;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error("Samur MCS hours must be finite, non-negative numbers.");
  return round2(number);
}

/** Sum entered hours only; working-day markers are never converted to hours. */
export function samurHours(days: Record<number, SamurDay>, period: SamurPeriod): SamurTotals {
  const count = period.dateFrom && period.dateTo
    ? Math.min(31, Math.round((Date.parse(`${period.dateTo}T00:00:00Z`) - Date.parse(`${period.dateFrom}T00:00:00Z`)) / 86400000) + 1)
    : new Date(Date.UTC(period.year, period.month, 0)).getUTCDate();
  if (!Number.isFinite(count) || count < 1) throw new Error("The Samur MCS period is invalid.");
  const totals = { normal: 0, ot: 0, sun_ph: 0, ph: 0, total: 0 };
  for (let day = 1; day <= count; day++) {
    totals.normal += hours(days[day]?.normal);
    totals.ot += hours(days[day]?.ot);
    totals.sun_ph += hours(days[day]?.sunPh);
    totals.ph += hours(days[day]?.ph);
  }
  totals.normal = round2(totals.normal);
  totals.ot = round2(totals.ot);
  totals.sun_ph = round2(totals.sun_ph);
  totals.ph = round2(totals.ph);
  totals.total = round2(totals.normal + totals.ot + totals.sun_ph + totals.ph);
  return totals;
}

/** Persisted MCS columns are already hours; they must not be converted again. */
export function samurDaysFromEntry(entry: Record<string, unknown>) {
  const days: Record<number, SamurDay> = {};
  for (let day = 1; day <= 31; day++) days[day] = {
    normal: hours(entry[`day${day}Normal`]),
    ot: hours(entry[`day${day}Ot`]),
    sunPh: hours(entry[`day${day}SunPh`]),
    ph: hours(entry[`day${day}Ph`]),
  };
  return days;
}

/** Imports use their explicit holiday classification; no hours appear in both rows. */
export function samurOvertimeHours(value: number | string | null | undefined, publicHoliday: boolean) {
  const amount = hours(value) || null;
  return { sunPh: publicHoliday ? null : amount, ph: publicHoliday ? amount : null };
}

/** Shared browser/server position matching, including explicit selections. */
export function resolveSamurItem(worker: SamurWorker, items: SamurRateItem[]) {
  const selected = items.find((item) => item.id === worker.sorItemId);
  if (selected) return selected;
  const position = (worker.position ?? "").trim().toLowerCase();
  if (!position) return null;
  return items.find((item) => item.itemDescription.trim().toLowerCase() === position)
    ?? items.find((item) => {
      const name = item.itemDescription.trim().toLowerCase();
      return name && (name.includes(position) || position.includes(name));
    }) ?? null;
}

/** Finalisation recomputes the claim from saved hours and registered rates. */
export function buildSamurClaim(workers: SamurWorker[], items: SamurRateItem[], period: SamurPeriod): McsClaimLine[] {
  const named = workers.filter((worker) => worker.workerName.trim());
  if (!named.length) throw new Error("Plot at least one named worker on the Samur MCS before finalising.");
  return named.flatMap((worker) => {
    const item = resolveSamurItem(worker, items);
    if (!item?.lines.length) throw new Error(`Register Samur SOR rates for ${worker.position || worker.workerName} first.`);
    const totals = samurHours(worker.days, period);
    return item.lines.map((line) => {
      const assigned = line.mcsHourType != null && line.mcsHourType !== "";
      if (assigned && !isSamurHourType(line.mcsHourType)) throw new Error(`The MCS hours source for Samur rate “${line.label}” is invalid.`);
      if (assigned && (line.rate == null || line.rate === "")) throw new Error(`Enter ${line.mcsHourType === "monthly" ? "a monthly" : "an hourly"} rate for “${line.label}”.`);
      // An unassigned rate stays registered but has no billable hours. A blank
      // legacy rate also has no effect until somebody assigns an hour source.
      const savedRate = Number(line.rate);
      const unitPrice = assigned ? hours(line.rate) : Number.isFinite(savedRate) && savedRate >= 0 ? round2(savedRate) : 0;
      return {
        workerName: worker.workerName.trim(), parentPosition: item.itemDescription,
        itemCode: line.itemCode ?? null, rateType: line.label,
        qty: 1, uom: "Pax",
        duration: line.mcsHourType === "monthly" ? 1 : isSamurHourType(line.mcsHourType) && line.mcsHourType !== "monthly" ? totals[line.mcsHourType] : 0,
        durationUnit: samurRateUnit(line.mcsHourType), unitPrice,
      };
    });
  });
}
