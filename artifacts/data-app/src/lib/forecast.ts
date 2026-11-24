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
// The contract Analysis tab and its PDF report share this calculation.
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

/** Default horizon for the PO and cost/revenue projections. */
export const PROJECTION_MONTHS = 12;

/**
 * Extend the cumulative PO curve at its average monthly booking rate.
 * The stage series includes every calendar month, so quiet months count
 * toward the rate. Current and future bookings are included in the
 * starting balance. Only completed months contribute to the rate.
 */
export function buildProjectedStageRows<
  T extends { month: string; po: number | null; srf: number | null; sc: number | null; payment: number | null },
>(series: T[], today = new Date()) {
  const rows = series.map((row) => ({
    ...row,
    projected: null as number | null,
    projectedErr: null as number | null,
    projectedBand: null as [number, number] | null,
  }));
  // The stage API carries PO forward through the last month once it starts.
  const anchor = rows.at(-1);
  if (anchor?.po == null) return rows;
  const booked = anchor.po;

  const currentMonth = today
    .toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" })
    .slice(0, 7);
  const completed = rows.filter((row) => row.po != null && row.month < currentMonth);
  const monthlyRate = Math.max(0, (completed.at(-1)?.po ?? 0) / (completed.length || 1));
  const [year, month] = anchor.month.split("-").map(Number);
  const projected = Array.from({ length: PROJECTION_MONTHS }, (_, index) => {
    const monthsAhead = index + 1;
    const date = new Date(year, month - 1 + monthsAhead, 1);
    const increase = monthlyRate * monthsAhead;
    const value = booked + increase;
    const error = increase * 0.1;
    return {
      month: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
      po: null,
      srf: null,
      sc: null,
      payment: null,
      projected: value,
      projectedErr: error,
      projectedBand: [value - error, value + error] as [number, number],
    };
  });

  anchor.projected = booked;
  anchor.projectedErr = 0;
  anchor.projectedBand = [booked, booked];
  return [...rows, ...projected];
}

export type CostRevenueProjectionRow = {
  month: string;
  cost: number | null;
  revenue: number | null;
  /** Carried so a cumulative view can total it rather than re-deriving it
   *  as revenue − cost, which the server's own rule does not always equal. */
  profit: number | null;
  margin: number | null;
  costProjection: number | null;
  revenueProjection: number | null;
};

/**
 * Monthly cost and revenue, projected forward at their run rate.
 *
 *     run rate = total actual over the period ÷ number of months in it
 *
 * and every projected month is that figure, flat, for the next
 * PROJECTION_MONTHS months. Accumulated (the panel's cumulative toggle) it
 * gives the usual "projected remaining = run rate × months left" as a
 * straight ramp.
 *
 * Deliberately NOT Holt's linear method, which the cumulative PO forecast
 * above uses. Holt carries a trend term, and on per-month cost and revenue
 * that term latches onto the last couple of months — which are always light
 * here, because cost and invoices are entered well after the work. On real
 * data it read that entry lag as a collapse and drove the cost projection to
 * zero within three months. A run rate makes the flat claim the data actually
 * supports: about this much per month, on the evidence so far.
 *
 * Two things keep the rate honest:
 *
 * - History stops at the last COMPLETED month. A month still in progress is
 *   always short, and rows dated into the future are not history at all;
 *   either one in the denominator drags the rate down. Future-dated months
 *   that carry real amounts are still drawn, they just do not feed the rate.
 * - The months are made CONTIGUOUS first. The series arrives with quiet
 *   months missing, and dividing by only the months that appear would inflate
 *   the rate by pretending the quiet ones never elapsed. A month with no cost
 *   and no revenue is a real zero and is counted as one.
 */
export function buildCostRevenueProjection(
  monthly: {
    month: string;
    cost: number;
    revenue: number;
    profit: number;
    margin: number;
  }[],
  /** How many months to project. A year by default. */
  horizonMonths: number = PROJECTION_MONTHS,
  /** Overridable so the behaviour is testable; defaults to today. */
  today = new Date(),
): CostRevenueProjectionRow[] {
  const sorted = [...monthly]
    .filter((d) => /^\d{4}-\d{2}$/.test(d.month))
    .sort((a, b) => a.month.localeCompare(b.month));
  if (sorted.length === 0) return [];

  const byMonth = new Map(sorted.map((d) => [d.month, d]));
  const addMonths = (m: string, n: number) => {
    const [y, mo] = m.split("-").map(Number);
    const d = new Date(y, mo - 1 + n, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  const diffMonths = (a: string, b: string) => {
    const [ay, am] = a.split("-").map(Number);
    const [by, bm] = b.split("-").map(Number);
    return (by - ay) * 12 + (bm - am);
  };

  const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const lastComplete = addMonths(currentMonth, -1);

  const firstActive = sorted.find((d) => d.cost > 0 || d.revenue > 0)?.month;
  if (!firstActive) return [];
  const lastActive = [...sorted]
    .reverse()
    .find((d) => (d.cost > 0 || d.revenue > 0) && d.month <= lastComplete)?.month;
  if (!lastActive) return [];

  const rows: CostRevenueProjectionRow[] = [];
  const history: { cost: number; revenue: number }[] = [];
  for (let i = 0; i <= diffMonths(firstActive, lastActive); i++) {
    const month = addMonths(firstActive, i);
    const d = byMonth.get(month);
    const cost = d?.cost ?? 0;
    const revenue = d?.revenue ?? 0;
    history.push({ cost, revenue });
    rows.push({
      month,
      cost,
      revenue,
      profit: d?.profit ?? 0,
      margin: d?.margin ?? 0,
      costProjection: null,
      revenueProjection: null,
    });
  }

  // Real bookings dated past the last completed month: shown, not fitted.
  //
  // Only ones that actually carry an amount. A future month that exists in
  // the data with nothing on it yet is not a month that earned nothing — it
  // is a month that has not happened — and drawing it as a zero bar states
  // the opposite. Left out, so the projection speaks for that stretch.
  for (const d of sorted) {
    if (d.month > lastActive && (d.cost > 0 || d.revenue > 0)) {
      rows.push({
        month: d.month,
        cost: d.cost,
        revenue: d.revenue,
        profit: d.profit,
        margin: d.margin,
        costProjection: null,
        revenueProjection: null,
      });
    }
  }

  const horizon = Math.max(0, Math.floor(horizonMonths));
  if (horizon <= 0) return rows;

  if (history.length === 0) return rows;
  const runRate = (pick: (v: { cost: number; revenue: number }) => number) =>
    Math.max(
      0,
      Math.round(history.reduce((sum, v) => sum + pick(v), 0) / history.length),
    );
  const costRate = runRate((v) => v.cost);
  const revenueRate = runRate((v) => v.revenue);

  // Anchor on the last fitted month so the dashed line leaves the bar it
  // continues rather than floating above the axis.
  const anchor = rows.find((r) => r.month === lastActive)!;
  anchor.costProjection = Math.round(anchor.cost ?? 0);
  anchor.revenueProjection = Math.round(anchor.revenue ?? 0);

  for (let h = 1; h <= horizon; h++) {
    const month = addMonths(lastActive, h);
    const existing = rows.find((row) => row.month === month);
    if (existing) {
      existing.costProjection = costRate;
      existing.revenueProjection = revenueRate;
    } else {
      rows.push({
        month,
        cost: null,
        revenue: null,
        profit: null,
        margin: null,
        costProjection: costRate,
        revenueProjection: revenueRate,
      });
    }
  }
  rows.sort((a, b) => a.month.localeCompare(b.month));
  return rows;
}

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
    if (predictions[i] != null) {
      // The estimate starts ON the actual, not from zero.
      //
      // Holt has no prediction for the first months — it needs two real
      // points to seed a level and a trend — so accumulating its output from
      // zero opened the curve below the actual by exactly the value of those
      // unpredicted months, and carried that gap to the right-hand edge. It
      // read as a forecast that had been under the actual all along, when it
      // was only ever missing a starting balance.
      //
      // Anchoring on the running actual at the first predicted month makes
      // the two curves meet there and diverge only by what the method
      // actually got wrong from that point on. Every later month still adds
      // the untouched output of holtForecast.
      cumHolt = cumHolt == null ? cumActual : cumHolt + predictions[i]!;
    }

    rows.push({
      month,
      actual: isHistorical ? Math.round(cumActual) : null,
      holt: cumHolt == null ? null : Math.round(cumHolt),
    });
  }
  return rows;
}
