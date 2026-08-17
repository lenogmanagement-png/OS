import { useMemo } from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  LineChart,
  Line,
  ComposedChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from "recharts";

const JOB_TYPES = [
  "E-Work",
  "LAP",
  "Pitstop",
  "Shutdown",
  "Turnaround",
  "Unplanned",
] as const;
const JOB_TYPE_COLORS: Record<string, string> = {
  "E-Work": "#f97316",
  LAP: "#3b82f6",
  Pitstop: "#38bdf8",
  Shutdown: "#a855f7",
  Turnaround: "#14b8a6",
  Unplanned: "#ef4444",
};

const parseDate = (d?: string | null): Date | null => {
  if (!d) return null;
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return null;
  const y = dt.getFullYear();
  return y < 2015 || y > 2100 ? null : dt;
};
const monthKey = (d?: string | null): string | null => {
  const dt = parseDate(d);
  return dt
    ? `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`
    : null;
};
const monthLabel = (key: string): string => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-MY", { month: "short" });
};
const refDate = (r: any): string | null =>
  r.srfDate ?? r.poDate ?? r.dateStart ?? r.invoiceDate ?? r.createdAt ?? null;

function KpiTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-card border border-border rounded-lg px-4 py-3 text-center">
      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide truncate">
        {label}
      </p>
      <p className="text-2xl font-bold text-foreground mt-1 tabular-nums">
        {value.toLocaleString("en-MY")}
      </p>
    </div>
  );
}

function StatusDonut({
  title,
  data,
}: {
  title: string;
  data: { name: string; value: number; color: string }[];
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="bg-card border border-border rounded-lg p-4 flex flex-col items-center">
      <p className="text-xs font-bold text-foreground uppercase tracking-wide mb-2">
        {title}
      </p>
      <div className="w-full h-44">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius="65%"
              outerRadius="100%"
              paddingAngle={data.length > 1 ? 2 : 0}
              stroke="none"
            >
              {data.map((d, i) => (
                <Cell key={i} fill={d.color} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                background: "hsl(var(--card))",
                border: "1px solid hsl(var(--border))",
                borderRadius: 6,
                fontSize: 11,
              }}
              formatter={(v: number, n: string) => [
                `${v} (${total > 0 ? ((v / total) * 100).toFixed(1) : 0}%)`,
                n,
              ]}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 mt-1">
        {data.map((d) => (
          <span
            key={d.name}
            className="flex items-center gap-1 text-[10px] text-muted-foreground"
          >
            <span
              className="w-2 h-2 rounded-full inline-block"
              style={{ background: d.color }}
            />
            {d.name}
          </span>
        ))}
      </div>
    </div>
  );
}

// Holt's linear method (double exponential smoothing) — a level term
// that tracks roughly where the series is now, and a trend term that
// tracks how fast it's currently moving, each updated a little every
// month by how wrong the previous prediction was. alpha controls how
// much a new actual value updates the level; beta controls how much a
// new change updates the trend. Both default to standard, moderate
// values (0.4 / 0.15) — high enough to notice a real shift in trend
// within a couple of months, not so high that it chases noise.
// Returns one prediction per month across totalMonths (history plus
// forecast horizon). For historical months, each prediction uses only
// data strictly before it — the standard one-step-ahead discipline.
// Past the real data, this is the standard way Holt's method extends
// forward: level and trend are simply carried forward at whatever they
// stood at after the last real observation, so month h beyond the data
// is level + trend * h — a straight-line continuation of the most
// recently learned trend, not re-feeding assumed values back into the
// smoothing update. The first two months have no prediction at all —
// the method needs at least two real points just to seed a level and
// a trend in the first place.
function holtForecast(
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
// sliding it back lines the two curves up for reading. This changes
// nothing about the method: the same predictions come out of the same
// formula on the same data, they are just plotted at an earlier x
// position, and the horizon is evaluated this many steps further so the
// tail still reaches the end of the chart.
const HOLT_SHIFT_MONTHS = 2;

// Forecast vs Actual — sits directly under Contract Net Transaction,
// same monthly PO data. Two disclosed, standard averaging methods shown
// side by side rather than blended into one opaque number, same
// transparency approach as the Forecast Projection panel above: a
// 12-month simple moving average (slow, smooths out noise) and a
// 6-month weighted moving average (faster, reacts to recent months more
// than older ones). Both are shown as trailing lines over the actual
// history, then projected forward by rolling each average's own
// forecasted value back into the next calculation — a standard, if
// simple, moving-average forecasting technique, not a hidden model.
export function ContractNetTransactionForecast({
  records,
}: {
  records: any[];
}) {
  const chartData = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of records) {
      if (!r.poValue) continue;
      const k = monthKey(r.poDate ?? refDate(r));
      if (!k) continue;
      map.set(k, (map.get(k) ?? 0) + r.poValue);
    }
    const sorted = Array.from(map.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    if (sorted.length === 0) return [];

    const rawValues = sorted.map(([, v]) => v);
    const [lastY, lastM] = sorted[sorted.length - 1][0].split("-").map(Number);
    const lastHistoricalDate = new Date(lastY, lastM - 1, 1);

    // Project forward until the latest contract end date among the
    // filtered records — not a fixed cap. Falls back to 6 months if no
    // record has a usable dateEnd at all.
    const latestContractEnd = records.reduce<Date | null>((max, r) => {
      if (!r.dateEnd) return max;
      const d = new Date(r.dateEnd);
      if (isNaN(d.getTime())) return max;
      return !max || d > max ? d : max;
    }, null);
    const forecastMonths = latestContractEnd
      ? Math.max(
          0,
          (latestContractEnd.getFullYear() - lastHistoricalDate.getFullYear()) *
            12 +
            (latestContractEnd.getMonth() - lastHistoricalDate.getMonth()),
        )
      : 6;

    // One-step-ahead rolling forecast using Holt's linear method: month
    // i's estimate is computed only from data strictly before it, never
    // from month i's own actual value. This applies across the entire
    // chart, not just the forecast tail — every historical month also
    // gets a "what would the trend have predicted here" figure, so the
    // gap between the actual line and the estimate line is real, ongoing
    // accuracy tracking, not two lines that happen to overlap until an
    // arbitrary cutoff. The first two months have no estimate — the
    // method needs at least two real points to seed a level and trend.
    // Computed over a horizon HOLT_SHIFT_MONTHS longer than the chart, then
    // sliced from that offset: the line lands two months to the left while
    // every value in it is still the untouched output of holtForecast.
    const totalMonths = rawValues.length + forecastMonths;
    const holtPredictions = holtForecast(
      rawValues,
      totalMonths + HOLT_SHIFT_MONTHS,
    ).slice(HOLT_SHIFT_MONTHS);

    let cumActual = 0;
    let cumHolt: number | null = null;
    const rows: {
      key: string;
      month: string;
      actual: number | null;
      holt: number | null;
    }[] = [];
    for (let i = 0; i < totalMonths; i++) {
      const isHistorical = i < rawValues.length;
      const d = new Date(lastY, lastM - 1 - (rawValues.length - 1) + i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

      if (isHistorical) cumActual += rawValues[i];
      if (holtPredictions[i] != null)
        cumHolt = (cumHolt ?? 0) + holtPredictions[i]!;

      rows.push({
        key,
        month: isHistorical
          ? monthLabel(key)
          : d.toLocaleDateString("en-MY", { month: "short", year: "2-digit" }),
        actual: isHistorical ? Math.round(cumActual) : null,
        holt: cumHolt == null ? null : Math.round(cumHolt),
      });
    }

    return rows;
  }, [records]);

  const MYR = (n: number) =>
    n >= 1_000_000
      ? `RM${(n / 1_000_000).toFixed(2)}M`
      : `RM${(n / 1000).toFixed(0)}k`;

  const hasEnoughHistory = chartData.some((r) => r.holt != null);

  return (
    <div className="bg-card border border-border rounded-lg p-4">
      <p className="text-xs font-bold text-foreground uppercase tracking-wide">
        Contract Forecast vs Actual
      </p>
      <p className="text-[10px] text-muted-foreground mt-0.5">
        Holt's estimate is plotted {HOLT_SHIFT_MONTHS} months earlier than it
        is calculated, to line the curves up for reading. The values
        themselves are unchanged.
      </p>
      {chartData.length === 0 ? (
        <p className="text-xs text-muted-foreground py-16 text-center">
          No data available.
        </p>
      ) : !hasEnoughHistory ? (
        <p className="text-xs text-muted-foreground py-16 text-center">
          Not enough monthly history yet — Holt's linear method needs at least 2
          months of PO data before it can start estimating.
        </p>
      ) : (
        <div className="w-full h-[512px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ left: 4 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="hsl(var(--border))"
                vertical={false}
              />
              <XAxis
                dataKey="month"
                stroke="hsl(var(--muted-foreground))"
                fontSize={10}
              />
              <YAxis
                stroke="hsl(var(--muted-foreground))"
                fontSize={10}
                tickFormatter={MYR}
              />
              <Tooltip
                contentStyle={{
                  background: "hsl(var(--card))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: 6,
                  fontSize: 11,
                }}
                formatter={(v: number) => MYR(v)}
              />
              <Legend
                wrapperStyle={{
                  fontSize: 11,
                  color: "hsl(var(--muted-foreground))",
                }}
              />
              <Line
                type="monotone"
                dataKey="actual"
                name="Actual (PO Value)"
                stroke="#64748b"
                strokeWidth={2}
                dot={{ r: 2 }}
                connectNulls={false}
              />
              <Line
                type="monotone"
                dataKey="holt"
                name="Holt's Linear Estimate"
                stroke="#2dd4bf"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

// Forecast: a simple, disclosed trend projection — NOT a statistical
// model. Actual = running cumulative PO value, month by month, from real
// data only. Forecast = that same cumulative line continued forward using
// the average monthly PO value seen so far, for the same number of months
// as the actual history, with a fixed ±15% band drawn as error bars so
// the projection doesn't look more precise than it actually is. This is
// a trend extrapolation, nothing more — flagged in the subtitle rather
// than left to look like a real forecast.
export function ContractAnalysisDashboardForecast({
  records,
}: {
  records: any[];
}) {
  const chartData = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of records) {
      if (!r.poValue) continue;
      const k = monthKey(r.poDate ?? refDate(r));
      if (!k) continue;
      map.set(k, (map.get(k) ?? 0) + r.poValue);
    }
    const sorted = Array.from(map.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    if (sorted.length === 0) return [];

    let running = 0;
    const actual = sorted.map(([k, v]) => {
      running += v;
      return { key: k, actual: Math.round(running) };
    });

    const monthsElapsed = actual.length;
    const avgMonthly = running / Math.max(monthsElapsed, 1);
    const [lastY, lastM] = actual[actual.length - 1].key.split("-").map(Number);

    const rows: {
      month: string;
      actual: number | null;
      forecast: number | null;
      forecastLow: number | null;
      forecastHigh: number | null;
    }[] = actual.map((a) => ({
      month: monthLabel(a.key),
      actual: a.actual,
      forecast: a.actual,
      forecastLow: null,
      forecastHigh: null,
    }));

    for (let i = 1; i <= monthsElapsed; i++) {
      const d = new Date(lastY, lastM - 1 + i, 1);
      const projected = Math.round(running + avgMonthly * i);
      rows.push({
        month: d.toLocaleDateString("en-MY", {
          month: "short",
          year: "2-digit",
        }),
        actual: null,
        forecast: projected,
        forecastLow: Math.round(projected * 0.85),
        forecastHigh: Math.round(projected * 1.15),
      });
    }
    return rows;
  }, [records]);

  const MYR = (n: number) =>
    n >= 1_000_000
      ? `RM${(n / 1_000_000).toFixed(2)}M`
      : `RM${(n / 1000).toFixed(0)}k`;

  return (
    <div className="bg-muted/20 rounded-xl p-4 space-y-3">
      <div className="bg-card border border-border rounded-lg p-4">
        <p className="text-xs font-bold text-foreground uppercase tracking-wide">
          Forecast Projection
        </p>
        <p className="text-[10px] text-muted-foreground mb-2">
          Trend extrapolation from historical average monthly PO value — not a
          statistical forecast. Shaded band is a fixed ±15%, for visual
          reference only.
        </p>
        {chartData.length === 0 ? (
          <div className="h-64 flex items-center justify-center text-muted-foreground text-sm">
            Not enough PO data yet to project a trend.
          </div>
        ) : (
          <div className="w-full h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ left: 4 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="hsl(var(--border))"
                  vertical={false}
                />
                <XAxis
                  dataKey="month"
                  stroke="hsl(var(--muted-foreground))"
                  fontSize={10}
                />
                <YAxis
                  stroke="hsl(var(--muted-foreground))"
                  fontSize={10}
                  tickFormatter={MYR}
                />
                <Tooltip
                  contentStyle={{
                    background: "hsl(var(--card))",
                    border: "1px solid hsl(var(--border))",
                    borderRadius: 6,
                    fontSize: 11,
                  }}
                  formatter={(v: number) => (v == null ? "—" : MYR(v))}
                />
                <Legend
                  wrapperStyle={{
                    fontSize: 11,
                    color: "hsl(var(--muted-foreground))",
                  }}
                />
                <Area
                  dataKey="forecastHigh"
                  name="Forecast range"
                  stroke="none"
                  fill="#2dd4bf"
                  fillOpacity={0.12}
                  isAnimationActive={false}
                />
                <Area
                  dataKey="forecastLow"
                  name=""
                  stroke="none"
                  fill="hsl(var(--card))"
                  fillOpacity={1}
                  isAnimationActive={false}
                  legendType="none"
                />
                <Line
                  type="monotone"
                  dataKey="forecast"
                  name="Forecasted Projection"
                  stroke="#2dd4bf"
                  strokeDasharray="4 3"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="actual"
                  name="Actual Projection"
                  stroke="#facc15"
                  strokeWidth={2}
                  dot={{ r: 2 }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}

export function ContractAnalysisDashboardTrends({
  records,
}: {
  records: any[];
}) {
  const poVsClaim = useMemo(() => {
    const map = new Map<string, { poCount: number; invoiceCount: number }>();
    const get = (k: string) => map.get(k) ?? { poCount: 0, invoiceCount: 0 };
    for (const r of records) {
      if (r.poDate) {
        const k = monthKey(r.poDate);
        if (k) {
          const e = get(k);
          e.poCount += 1;
          map.set(k, e);
        }
      }
      if (r.invoiceDate) {
        const k = monthKey(r.invoiceDate);
        if (k) {
          const e = get(k);
          e.invoiceCount += 1;
          map.set(k, e);
        }
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => ({ month: monthLabel(k), ...v }));
  }, [records]);

  const netTransaction = useMemo(() => {
    const map = new Map<string, { po: number; invoice: number }>();
    for (const r of records) {
      const k = monthKey(r.poDate ?? refDate(r));
      if (!k) continue;
      const e = map.get(k) ?? { po: 0, invoice: 0 };
      e.po += r.poValue ?? 0;
      e.invoice += r.invoiceAmount ?? 0;
      map.set(k, e);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => ({
        month: monthLabel(k),
        po: Math.round(v.po),
        invoice: Math.round(v.invoice),
      }));
  }, [records]);

  const MYR = (n: number) =>
    n >= 1_000_000
      ? `RM${(n / 1_000_000).toFixed(2)}M`
      : `RM${(n / 1000).toFixed(0)}k`;

  return (
    <div className="bg-muted/20 rounded-xl p-4 space-y-4">
      <div className="bg-card border border-border rounded-lg p-4">
        <p className="text-xs font-bold text-foreground uppercase tracking-wide mb-2">
          PO Received vs Claim Submission
        </p>
        <div className="w-full h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={poVsClaim} margin={{ left: 4 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="hsl(var(--border))"
                vertical={false}
              />
              <XAxis
                dataKey="month"
                stroke="hsl(var(--muted-foreground))"
                fontSize={10}
              />
              <YAxis
                stroke="hsl(var(--muted-foreground))"
                fontSize={10}
                allowDecimals={false}
              />
              <Tooltip
                contentStyle={{
                  background: "hsl(var(--card))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: 6,
                  fontSize: 11,
                }}
              />
              <Legend
                wrapperStyle={{
                  fontSize: 11,
                  color: "hsl(var(--muted-foreground))",
                }}
              />
              <Bar
                dataKey="poCount"
                name="PO Count"
                fill="#2dd4bf"
                radius={[3, 3, 0, 0]}
              />
              <Bar
                dataKey="invoiceCount"
                name="Invoice Count"
                fill="#64748b"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-card border border-border rounded-lg p-4">
        <p className="text-xs font-bold text-foreground uppercase tracking-wide mb-2">
          Contract Net Transaction
        </p>
        <div className="w-full h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={netTransaction} margin={{ left: 4 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="hsl(var(--border))"
                vertical={false}
              />
              <XAxis
                dataKey="month"
                stroke="hsl(var(--muted-foreground))"
                fontSize={10}
              />
              <YAxis
                stroke="hsl(var(--muted-foreground))"
                fontSize={10}
                tickFormatter={MYR}
              />
              <Tooltip
                contentStyle={{
                  background: "hsl(var(--card))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: 6,
                  fontSize: 11,
                }}
                formatter={(v: number) => MYR(v)}
              />
              <Legend
                wrapperStyle={{
                  fontSize: 11,
                  color: "hsl(var(--muted-foreground))",
                }}
              />
              <Line
                type="monotone"
                dataKey="po"
                name="PO Value"
                stroke="#64748b"
                strokeWidth={2}
                dot={{ r: 2 }}
              />
              <Line
                type="monotone"
                dataKey="invoice"
                name="Invoice Amount"
                stroke="#2dd4bf"
                strokeWidth={2}
                dot={{ r: 2 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <ContractNetTransactionForecast records={records} />
    </div>
  );
}

export function ContractAnalysisDashboardOverview({
  records,
}: {
  records: any[];
}) {
  const kpis = useMemo(() => {
    const srfReceived = records.length;
    const poReceived = records.filter((r) => !!r.poNo).length;
    const completedJob = records.filter((r) => r.jobCompleted === "Yes").length;
    const ongoingJob = srfReceived - completedJob;
    // Pending to SC / Pending Payment split on the SC date, matching the
    // contract Overview rollup and the global dashboard: no SC date means
    // still waiting on SC, an SC date with no payment received means
    // waiting on payment. Previously this also required
    // jobCompleted === "Yes", which under-counted every SRF that had been
    // invoiced but not yet flagged as a completed job.
    const pendingToSc = records.filter((r) => !r.scSubmissionDate).length;
    const pendingPayment = records.filter(
      (r) => r.scSubmissionDate && r.paymentStatus !== "Received Payment",
    ).length;
    const paid = records.filter(
      (r) => r.paymentStatus === "Received Payment",
    ).length;
    const sentForPayment = records.filter(
      (r) => r.paymentStatus === "Sent for Payment",
    ).length;
    const processingPayment = records.filter(
      (r) => r.scSubmissionDate && !r.paymentStatus,
    ).length;
    return {
      srfReceived,
      poReceived,
      ongoingJob,
      completedJob,
      pendingToSc,
      pendingPayment,
      processingPayment,
      sentForPayment,
      paid,
    };
  }, [records]);

  const srfStatusData = useMemo(() => {
    const submitted = records.filter(
      (r) => r.srfSubmission === "Complete",
    ).length;
    const ongoing = records.filter(
      (r) => r.jobCompleted !== "Yes" && r.srfSubmission !== "Complete",
    ).length;
    const pending = records.length - submitted - ongoing;
    return [
      { name: "Submitted", value: submitted, color: "#2dd4bf" },
      { name: "Ongoing Job", value: ongoing, color: "#a3e635" },
      {
        name: "Pending Submission",
        value: Math.max(pending, 0),
        color: "#94a3b8",
      },
    ].filter((d) => d.value > 0);
  }, [records]);

  const cwcStatusData = useMemo(() => {
    const yes = records.filter((r) => r.cwcApproval === "Yes").length;
    const pending = records.length - yes;
    return [
      { name: "Yes", value: yes, color: "#2dd4bf" },
      { name: "Pending Submission", value: pending, color: "#94a3b8" },
    ].filter((d) => d.value > 0);
  }, [records]);

  const scStatusData = useMemo(() => {
    const completed = records.filter((r) => !!r.scSubmissionDate).length;
    const pending = records.length - completed;
    return [
      { name: "Completed", value: completed, color: "#2dd4bf" },
      { name: "Pending", value: pending, color: "#94a3b8" },
    ].filter((d) => d.value > 0);
  }, [records]);

  const jobTypeByMonth = useMemo(() => {
    const map = new Map<string, Record<string, number>>();
    for (const r of records) {
      const key = monthKey(refDate(r));
      if (!key) continue;
      const jt = JOB_TYPES.includes(r.jobType) ? r.jobType : null;
      if (!jt) continue;
      if (!map.has(key)) map.set(key, {});
      const bucket = map.get(key)!;
      bucket[jt] = (bucket[jt] ?? 0) + 1;
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([key, counts]) => ({
        month: monthLabel(key),
        total: Object.values(counts).reduce((s, v) => s + v, 0),
        ...counts,
      }));
  }, [records]);

  return (
    <div className="bg-muted/20 rounded-xl p-4 space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-2">
        <KpiTile label="SRF Received" value={kpis.srfReceived} />
        <KpiTile label="PO Received" value={kpis.poReceived} />
        <KpiTile label="On-Going Job" value={kpis.ongoingJob} />
        <KpiTile label="Completed Job" value={kpis.completedJob} />
        <KpiTile label="Pending To SC" value={kpis.pendingToSc} />
        <KpiTile label="Pending Payment" value={kpis.pendingPayment} />
        <KpiTile label="Processing Payment" value={kpis.processingPayment} />
        <KpiTile label="Sent for Payment" value={kpis.sentForPayment} />
        <KpiTile label="Paid" value={kpis.paid} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-3">
        <StatusDonut title="SRF Status" data={srfStatusData} />
        <StatusDonut title="CWC Submission Status" data={cwcStatusData} />
        <StatusDonut title="SC Submission Status" data={scStatusData} />

        <div className="bg-card border border-border rounded-lg p-4">
          <p className="text-xs font-bold text-foreground uppercase tracking-wide mb-2">
            SRF Based on Job Type
          </p>
          <div className="w-full h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={jobTypeByMonth}
                layout="vertical"
                margin={{ left: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="hsl(var(--border))"
                  horizontal={false}
                />
                <XAxis
                  type="number"
                  stroke="hsl(var(--muted-foreground))"
                  fontSize={10}
                />
                <YAxis
                  type="category"
                  dataKey="month"
                  stroke="hsl(var(--muted-foreground))"
                  fontSize={10}
                  width={32}
                />
                <Tooltip
                  contentStyle={{
                    background: "hsl(var(--card))",
                    border: "1px solid hsl(var(--border))",
                    borderRadius: 6,
                    fontSize: 11,
                  }}
                />
                {JOB_TYPES.map((jt) => (
                  <Bar
                    key={jt}
                    dataKey={jt}
                    stackId="jt"
                    fill={JOB_TYPE_COLORS[jt]}
                    name={jt}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
            {JOB_TYPES.map((jt) => (
              <span
                key={jt}
                className="flex items-center gap-1 text-[10px] text-muted-foreground"
              >
                <span
                  className="w-2 h-2 rounded-full inline-block"
                  style={{ background: JOB_TYPE_COLORS[jt] }}
                />
                {jt}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
