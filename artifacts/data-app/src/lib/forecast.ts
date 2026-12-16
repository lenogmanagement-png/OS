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

/** Full months the PO run rate is averaged over. */
export const PO_RATE_MONTHS = 6;

/** z for a two sided 80% range: four times in five the actual lands inside. */
const Z_80 = 1.2816;

/** What the server says the projection may not cross (`/dashboard/s-curve`). */
export type ProjectionBounds = {
  /** Contract value still open to the contracts on the chart, on the chart's
   *  own scale (ACV with top ups, less PO they consumed off the chart). Null
   *  when it cannot be stated: a Sub-CTR filter, or a contract with no ACV. */
  ceiling: number | null;
  /** Latest contract end date (YYYY-MM-DD) among them; null when any has none. */
  latestEnd: string | null;
  /** Contracts on the chart, and how many of them lack an ACV or an end date. */
  contracts?: number;
  contractsWithoutAcv?: number;
  contractsWithoutEnd?: number;
};

export type PoProjection = {
  /** Average monthly PO over the full months used. */
  rate: number;
  /** How many full months the rate was averaged over. */
  rateMonths: number;
  /** Month the projection starts from: the last full month. */
  anchorMonth: string;
  /** Month the projection ends: the latest contract end, or the default horizon. */
  endMonth: string;
  /** True when the end is a contract end date rather than the default horizon. */
  endsAtContractEnd: boolean;
  /** The contract value ceiling on the chart, when known. */
  ceiling: number | null;
  /** First month the central projection reaches the ceiling, if it does. */
  ceilingMonth: string | null;
};

/** "2027-12" → "Dec 27". */
const shortMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString("en-US", { month: "short", year: "2-digit" });
};

const addMonth = (m: string, n: number) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(y, mo - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/**
 * The PO Received projection on the Cumulative Value tab: a contract bounded
 * run rate.
 *
 * - Starts from the cumulative PO at the end of the LAST FULL MONTH, the last
 *   point that is a complete fact. The month in progress is always short, and
 *   a month booked ahead holds only what was keyed early; starting after
 *   either drew a flat step that read as "PO stopped coming in".
 * - Grows at the average monthly PO of the last PO_RATE_MONTHS full months
 *   (fewer when the contracts are younger). Quiet months count as zero.
 * - Never below what is booked: for the month in progress and any month
 *   booked ahead, that month adds the larger of the rate and its bookings.
 * - The shaded range is an 80% prediction interval measured from the spread
 *   of the same monthly figures. With σ their standard deviation, n how many,
 *   h months ahead:  ± 1.28 × σ × √(h + h²/n). The first term is month to
 *   month noise adding up, the second the doubt in the rate itself, which is
 *   what makes the range widen faster when there is little history. It needs
 *   two full months; with one there is a line and no range.
 * - Stops at the contract value: the line, and the range, bend flat at the
 *   ceiling the server reports (never below PO already booked, which is fact).
 * - Stops at the latest contract end date, or PROJECTION_MONTHS after the
 *   last full month when an end date is unknown, whichever comes first.
 */
export function buildProjectedStageRows<
  T extends {
    month: string;
    po: number | null;
    srf: number | null;
    sc: number | null;
    payment: number | null;
    poMonthly?: number;
  },
>(
  series: T[],
  bounds: ProjectionBounds | null | undefined = null,
  today = new Date(),
) {
  type Row = T & {
    projected: number | null;
    projectedBand: [number, number] | null;
  };
  const rows: Row[] = series.map((row) => ({
    ...row,
    projected: null,
    projectedBand: null,
  }));
  const none = { rows, projection: null as PoProjection | null };

  const currentMonth = today
    .toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" })
    .slice(0, 7);

  // Full months on the PO curve. The series is contiguous and the PO curve is
  // null only before its first booking, so these are consecutive months.
  const full = rows.filter((row) => row.po != null && row.month < currentMonth);
  const anchor = full.at(-1);
  if (!anchor || anchor.po == null) return none;
  // The month's own bookings; derived from the running total when an older
  // server response does not carry them.
  const monthly = (row: T, i: number) =>
    row.poMonthly ?? (row.po ?? 0) - (i > 0 ? rows[i - 1].po ?? 0 : 0);
  const fullMonthly = full.map((row) => monthly(row, rows.indexOf(row)));
  const window = fullMonthly.slice(-PO_RATE_MONTHS);
  const n = window.length;
  const rate = Math.max(0, window.reduce((a, b) => a + b, 0) / n);
  const sd =
    n >= 2
      ? Math.sqrt(window.reduce((a, b) => a + (b - rate) ** 2, 0) / (n - 1))
      : null;

  // Where to stop: the latest contract end, capped at the default horizon.
  const defaultEnd = addMonth(anchor.month, PROJECTION_MONTHS);
  const contractEnd = /^\d{4}-\d{2}/.test(bounds?.latestEnd ?? "")
    ? bounds!.latestEnd!.slice(0, 7)
    : null;
  const endsAtContractEnd = contractEnd != null && contractEnd < defaultEnd;
  const endMonth = endsAtContractEnd ? contractEnd! : defaultEnd;
  // Every contract has already ended: nothing more can be received.
  if (endMonth <= anchor.month) return none;

  const ceiling =
    bounds?.ceiling != null && Number.isFinite(bounds.ceiling) ? bounds.ceiling : null;

  const byMonth = new Map(rows.map((row, i) => [row.month, { row, i }]));
  const extra: Row[] = [];
  let cumulative = anchor.po;
  let booked = anchor.po;
  let ceilingMonth: string | null = null;
  for (let h = 1, month = addMonth(anchor.month, 1); month <= endMonth; h++, month = addMonth(month, 1)) {
    const hit = byMonth.get(month);
    const bookedHere = hit ? monthly(hit.row, hit.i) : 0;
    booked += bookedHere;
    cumulative += Math.max(rate, bookedHere);

    // Booked PO is fact: no limit draws the projection under it.
    const limit = ceiling == null ? Infinity : Math.max(ceiling, booked);
    if (ceiling != null && ceilingMonth == null && cumulative >= limit) ceilingMonth = month;
    const value = Math.min(cumulative, limit);
    const spread = sd == null ? 0 : Z_80 * sd * Math.sqrt(h + (h * h) / n);
    const band: [number, number] = [
      Math.min(Math.max(cumulative - spread, booked), limit),
      Math.min(cumulative + spread, limit),
    ];

    if (hit) {
      hit.row.projected = value;
      hit.row.projectedBand = band;
    } else {
      extra.push({
        month,
        po: null,
        srf: null,
        sc: null,
        payment: null,
        projected: value,
        projectedBand: band,
      } as unknown as Row);
    }
  }

  anchor.projected = anchor.po;
  (anchor as Row).projectedBand = [anchor.po, anchor.po];
  return {
    rows: [...rows, ...extra].sort((a, b) => a.month.localeCompare(b.month)),
    projection: {
      rate,
      rateMonths: n,
      anchorMonth: anchor.month,
      endMonth,
      endsAtContractEnd,
      ceiling,
      ceilingMonth,
    } as PoProjection,
  };
}

/** The projection's key on the chart, e.g.
 *  "Projected PO · RM1.35M/mo (last 5 full months) · 80% range · to contract end". */
export function projectionKeyText(p: PoProjection, money: (v: number) => string) {
  return [
    "Projected PO",
    `${money(p.rate)}/mo (last ${p.rateMonths} full month${p.rateMonths === 1 ? "" : "s"})`,
    p.rateMonths >= 2 ? "80% range" : null,
    p.endsAtContractEnd ? `to contract end ${shortMonth(p.endMonth)}` : `${PROJECTION_MONTHS} months`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Whether the ceiling line belongs on the chart. Drawing it stretches the Y
 * axis to reach it, so a contract value far above anything the projection
 * gets near would squash every curve into the bottom of the plot to show a
 * line nothing touches. Within half again of the highest point it is drawn;
 * beyond that the key states it in words instead.
 */
export function ceilingOnChart(
  rows: { po: number | null; projectedBand: [number, number] | null }[],
  projection: PoProjection | null,
) {
  if (projection?.ceiling == null || projection.ceiling <= 0) return false;
  const top = Math.max(0, ...rows.map((r) => Math.max(r.po ?? 0, r.projectedBand?.[1] ?? 0)));
  return projection.ceiling <= top * 1.5;
}

/** The ceiling's line in the projection key, or why there is none. */
export function ceilingKeyText(
  projection: PoProjection | null,
  bounds: ProjectionBounds | null | undefined,
  shown: boolean,
  money: (v: number) => string,
): string | null {
  if (!projection) return null;
  if (projection.ceiling != null) {
    if (shown)
      return [
        `Contract value ceiling (ACV with top ups) ${money(projection.ceiling)}`,
        projection.ceilingMonth ? `used up ≈ ${shortMonth(projection.ceilingMonth)} at this pace` : null,
      ]
        .filter(Boolean)
        .join(" · ");
    return `Contract value ceiling ${money(projection.ceiling)}, not reached by ${shortMonth(projection.endMonth)}`;
  }
  if (bounds?.contractsWithoutAcv)
    return `No contract value ceiling: ${bounds.contractsWithoutAcv} contract${bounds.contractsWithoutAcv === 1 ? " has" : "s have"} no ACV`;
  if (bounds?.contracts) return "No contract value ceiling: ACV covers whole contracts, not one Sub-CTR";
  return null;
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
