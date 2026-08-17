// Holt's linear method (double exponential smoothing) — a level term that
// tracks roughly where the series is now, and a trend term that tracks how
// fast it's currently moving, each updated a little every month by how wrong
// the previous prediction was. alpha controls how much a new actual value
// updates the level; beta controls how much a new change updates the trend.
// Both default to standard, moderate values (0.4 / 0.15) — high enough to
// notice a real shift in trend within a couple of months, not so high that
// they chase noise.
//
// Returns one prediction per month across totalMonths (history plus forecast
// horizon). For historical months, each prediction uses only data strictly
// before it — the standard one-step-ahead discipline. Past the real data,
// level and trend are carried forward at whatever they stood at after the
// last real observation, so month h beyond the data is level + trend * h: a
// straight-line continuation of the most recently learned trend, not
// re-feeding assumed values back into the smoothing update. The first two
// months have no prediction at all — the method needs at least two real
// points just to seed a level and a trend.
//
// This lives here because the same series is drawn on the main dashboard, on
// each contract's Analysis tab, and in the generated PDF report. Three copies
// kept in sync by comment was one edit away from disagreeing with itself.
export function holtForecast(
  realValues: number[],
  totalMonths: number,
  alpha = 0.4,
  beta = 0.15,
): (number | null)[] {
  if (realValues.length < 2) return new Array(totalMonths).fill(null);
  const preds: (number | null)[] = [null, null];
  let level = realValues[0];
  let trend = realValues[1] - realValues[0];
  for (let i = 2; i < realValues.length; i++) {
    preds.push(level + trend);
    const newLevel = alpha * realValues[i] + (1 - alpha) * (level + trend);
    const newTrend = beta * (newLevel - level) + (1 - beta) * trend;
    level = newLevel;
    trend = newTrend;
  }
  for (let h = 1; h <= totalMonths - realValues.length; h++) {
    preds.push(level + trend * h);
  }
  return preds;
}

// How far left the Holt line is drawn from where it is calculated. A
// one-step-ahead estimate necessarily lags the actual it is chasing, so
// sliding it back lines the two curves up for reading. This changes nothing
// about the method: the same predictions come out of the same formula on the
// same data, they are just plotted at an earlier x position, and the horizon
// is evaluated this many steps further so the tail still reaches the end of
// the chart.
export const HOLT_SHIFT_MONTHS = 2;

export type ForecastRow = {
  month: string;
  actual: number | null;
  holt: number | null;
};

/**
 * Cumulative actual PO value against the cumulative Holt estimate, month by
 * month, projected forward to `latestContractEndDate` (six months if there
 * isn't one). `monthly` must be keyed "YYYY-MM".
 */
export function buildHoltSeries(
  monthly: { month: string; poValue: number }[],
  latestContractEndDate: string | null,
): ForecastRow[] {
  if (monthly.length === 0) return [];
  const sorted = [...monthly].sort((a, b) => a.month.localeCompare(b.month));
  const rawValues = sorted.map((r) => r.poValue);
  const [lastY, lastM] = sorted[sorted.length - 1].month.split("-").map(Number);
  const lastHistoricalDate = new Date(lastY, lastM - 1, 1);

  const latestEnd = latestContractEndDate
    ? new Date(latestContractEndDate)
    : null;
  const forecastMonths =
    latestEnd && !isNaN(latestEnd.getTime())
      ? Math.max(
          0,
          (latestEnd.getFullYear() - lastHistoricalDate.getFullYear()) * 12 +
            (latestEnd.getMonth() - lastHistoricalDate.getMonth()),
        )
      : 6;

  // Longer horizon, then sliced from the offset: the line lands
  // HOLT_SHIFT_MONTHS to the left while every value in it is still the
  // untouched output of holtForecast.
  const totalMonths = rawValues.length + forecastMonths;
  const predictions = holtForecast(
    rawValues,
    totalMonths + HOLT_SHIFT_MONTHS,
  ).slice(HOLT_SHIFT_MONTHS);

  let cumActual = 0;
  let cumHolt: number | null = null;
  const rows: ForecastRow[] = [];
  for (let i = 0; i < totalMonths; i++) {
    const isHistorical = i < rawValues.length;
    const d = new Date(lastY, lastM - 1 - (rawValues.length - 1) + i, 1);
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

    if (isHistorical) cumActual += rawValues[i];
    if (predictions[i] != null) cumHolt = (cumHolt ?? 0) + predictions[i]!;

    rows.push({
      month,
      actual: isHistorical ? Math.round(cumActual) : null,
      holt: cumHolt == null ? null : Math.round(cumHolt),
    });
  }
  return rows;
}
