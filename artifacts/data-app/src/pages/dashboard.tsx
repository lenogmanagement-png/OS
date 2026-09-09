import { useQuery } from "@tanstack/react-query";
import { usePresentationMode } from "@/components/presentation-mode";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
  AreaChart,
  Area,
  Line,
  LineChart,
  ComposedChart,
} from "recharts";
import { useState, useMemo } from "react";
import { useLocation, Link } from "wouter";
import {
  RefreshCw,
  X,
  Calendar,
  FileText,
  Briefcase,
  CheckCircle2,
  Hourglass,
  CreditCard,
  Send,
  Wallet,
  Receipt,
  DollarSign,
  type LucideIcon,
  ChevronDown,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
} from "@/components/ui/dropdown-menu";
import { ContractDashboardReport } from "@/components/contract-dashboard-report";
import {
  buildHoltSeries,
  buildCostRevenueProjection,
  HOLT_SHIFT_MONTHS,
} from "@/lib/forecast";
import {
  CHART_PALETTE_LIGHT,
  STATUS_COLORS as STATUS_TOKENS,
  jobTypeColorFrom,
  orderJobTypes,
  legendCaps,
} from "@/lib/chart-palette";
import logoUrl from "@assets/logo_lenog_1783142058982.jpeg";

// ─── Theme-aware structural colors — these follow the app's own light/dark
// toggle via CSS variables. Accent/chart colors stay fixed across themes,
// which is normal for data visualization (a status shouldn't change hue
// just because the user switched themes). ──────────────────────────────
const BG = "hsl(var(--background))";
const PANEL = "hsl(var(--card))";
const BORDER = "hsl(var(--border))";
const TEXT = "hsl(var(--foreground))";
const MUTED = "hsl(var(--muted-foreground))";
/**
 * The series hues come from `lib/chart-palette.ts` — the same validated run the
 * HRMS and HSE dashboards draw on, and now the one this dashboard's printable
 * report uses too. They were previously a private copy here, which is how the
 * report and this page came to disagree about both the colours and the job-type
 * vocabulary. The slot ORDER is load-bearing (see that module) — do not resort.
 */
/**
 * Slot aliases for the shared categorical run. These are POSITIONS, not colour
 * names — the palette was re-stepped to clear the all-pairs separation check
 * and slot 1 is no longer orange — so they are named after what each slot is
 * used for here rather than after the hue that happens to fill it.
 */
const [TEAL, ORANGE, BLUE, GOLD, PURPLE, RED] = CHART_PALETTE_LIGHT;
const YELLOW = "#e0c34f";
/** Dim grounds behind a KPI figure. Panel backgrounds, not data. */
const TEAL_DIM = "#0f6b5a";
const BLUE_DIM = "#123f63";
const ORANGE_DIM = "#6b3d14";
const DONUT_FALLBACK = CHART_PALETTE_LIGHT;

// ─── Status names are matched case-insensitively so a segment's color is
// tied to what it means, not to where it lands in the array. This is
// deliberate: an earlier version colored donut segments by index, and the
// second-position color (a near-black navy) became invisible the moment
// "Pending Submission" — usually small — became the dominant category in
// real data. Naming the color instead of positioning it prevents that
// failure mode from recurring if category order or count ever changes. ──
const STATUS_COLORS: Record<string, string> = {
  submitted: TEAL,
  completed: TEAL,
  yes: TEAL,
  "pending submission": BLUE,
  pending: BLUE,
  no: BLUE,
  "ongoing job": ORANGE,
  ongoing: ORANGE,
  // Booked but not begun — deliberately muted, so it does not compete with
  // the categories that describe work actually in progress.
  "not started": MUTED,
};
function statusColor(name: string, fallbackIndex: number) {
  return (
    STATUS_COLORS[name.trim().toLowerCase()] ??
    DONUT_FALLBACK[fallbackIndex % DONUT_FALLBACK.length]
  );
}

/** A job type's colour, from the shared map rather than a local one. */
const jobTypeColor = (name: string, unknownIndex = 0) =>
  jobTypeColorFrom(CHART_PALETTE_LIGHT, name, unknownIndex);

const MYR = (n: number | null | undefined, compact = true) => {
  if (n == null) return "—";
  if (compact && Math.abs(n) >= 1_000_000)
    return "RM" + (n / 1_000_000).toFixed(2) + "M";
  if (compact && Math.abs(n) >= 1_000)
    return "RM" + (n / 1_000).toFixed(1) + "K";
  return "RM" + n.toLocaleString("en-MY", { maximumFractionDigits: 0 });
};

function buildQs(params: Record<string, string>) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v && v !== "__all__") qs.set(k, v);
  });
  return qs.toString();
}

function monthLabel(ym: string) {
  const [y, m] = ym.split("-");
  const dt = new Date(Number(y), Number(m) - 1, 1);
  return dt.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
}


type ContractOption = {
  id: number;
  ctrNumber: string | null;
  description: string | null;
  parentContractId: number | null;
  sectionsV2: { name: string; ctrCode: string }[] | null;
};

type CommercialSummary = {
  kpis: {
    srfReceived: number;
    poReceived: number;
    onGoingJob: number;
    completedJob: number;
    pendingToSc: number;
    pendingPayment: number;
    sentForPayment: number;
    paid: number;
    totalPoAmount: number;
    totalInvoiceAmount: number;
    pendingToScAmount: number;
    pendingPaymentAmount: number;
  };
  srfStatusDonut: { name: string; value: number }[];
  cwcStatusDonut: { name: string; value: number }[];
  scStatusDonut: { name: string; value: number }[];
  jobTypeMonthly: Record<string, number | string>[];
  /**
   * Both counts sit on the SRF's start month — see the note on the server.
   * The submission count is "of the POs against jobs starting this month,
   * how many have been claimed", not "how many claims were raised this
   * month".
   */
  poVsClaimMonthly: { month: string; poCount: number; submissionCount: number }[];
  /**
   * `invoiceAmount` is every SRF's invoice figure, submitted or not.
   * `claimAmount` is only what has actually been claimed — the line the PO
   * value should be read against.
   */
  netTransactionMonthly: {
    month: string;
    poValue: number;
    invoiceAmount: number;
    claimAmount: number;
  }[];
  costMarginMonthly: {
    month: string;
    cost: number;
    revenue: number;
    profit: number;
    /** Whole percent, already summed-profit over summed-revenue. */
    margin: number;
  }[];
  latestContractEndDate: string | null;
  departmentAmounts: {
    mtce: { section: string; claimed: number; planned: number }[];
    nonMtce: { section: string; claimed: number; planned: number }[];
  };
  plants: {
    plant: string;
    jobTypeAmount: { jobType: string; amount: number }[];
    monthlyByJobType: Record<string, number | string>[];
    poReceived: number;
  }[];
};

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="rounded-xl border p-4"
      style={{ backgroundColor: PANEL, borderColor: BORDER }}
    >
      <h3 className="text-[13px] font-semibold mb-3" style={{ color: TEXT }}>
        {title}
      </h3>
      {children}
    </div>
  );
}

// Forecast vs Actual, directly under Contract Net Transaction on this
// page too — same methodology as the one in contract-analysis-
// dashboard.tsx, just built against this page's own already-aggregated
// netTransactionMonthly data instead of raw records, since this page
// fetches its data pre-summarized from the server.
function NetTransactionForecastPanel({
  data,
  latestContractEndDate,
}: {
  data: {
    month: string;
    poValue: number;
    invoiceAmount: number;
    claimAmount: number;
  }[];
  latestContractEndDate: string | null;
}) {
  const chartData = useMemo(
    () => buildHoltSeries(data, latestContractEndDate),
    [data, latestContractEndDate],
  );

  const hasEnoughHistory = chartData.some((r) => r.holt != null);

  return (
    <Panel title="Contract Forecast vs Actual">
      <p className="text-[10px] mb-1" style={{ color: MUTED }}>
        Holt's estimate is plotted {HOLT_SHIFT_MONTHS} months earlier than it
        is calculated, to line the curves up for reading. The values themselves
        are unchanged.
      </p>
      {chartData.length === 0 ? (
        <p className="text-xs py-16 text-center" style={{ color: MUTED }}>
          No data
        </p>
      ) : !hasEnoughHistory ? (
        <p className="text-xs py-16 text-center" style={{ color: MUTED }}>
          Not enough monthly history yet — Holt's linear method needs at least 2
          months of PO data before it can start estimating.
        </p>
      ) : (
        <ResponsiveContainer width="100%" height={440}>
          <LineChart
            data={chartData}
            margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke={BORDER}
            />
            <XAxis
              dataKey="month"
              tickFormatter={monthLabel}
              tick={{ fontSize: 10, fill: MUTED }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              tickFormatter={(v) => MYR(v)}
              tick={{ fontSize: 10, fill: MUTED }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: PANEL,
                border: `1px solid ${BORDER}`,
                borderRadius: 8,
                fontSize: 11,
              }}
              labelFormatter={monthLabel}
              formatter={(v: number) => MYR(v, false)}
            />
            <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 10, color: MUTED }} />
            <Line
              type="monotone"
              dataKey="actual"
              name="Actual (PO Value)"
              stroke={TEXT}
              strokeWidth={2}
              dot={{ r: 2 }}
              connectNulls={false}
            />
            <Line
              type="monotone"
              dataKey="holt"
              name="Holt's Linear Estimate"
              stroke={TEAL}
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      )}
    </Panel>
  );
}

type SCurvePoint = {
  month: string;
  po: number | null;
  srf: number | null;
  sc: number | null;
  payment: number | null;
  poMonthly: number;
  srfMonthly: number;
  scMonthly: number;
  paymentMonthly: number;
};

type SCurveData = {
  series: SCurvePoint[];
  counts: { po: number; srf: number; sc: number; payment: number };
  totals: { po: number; srf: number; sc: number; payment: number };
  implausibleDates: number;
};

/**
 * S-Curve — cumulative RM against time, for the four stages money passes
 * through between an order and a payment.
 *
 * Read vertically it is a conversion funnel with a time axis: the gap between
 * two curves at any month is value that has cleared the earlier stage and not
 * the later one. Read horizontally the same gap is how long that is taking.
 * Cumulative rather than monthly for exactly that reason — monthly bars answer
 * "how busy was March", this answers "where is the money".
 *
 * Each curve starts where its first value lands rather than at zero, so the
 * four do not sit stacked on the axis for however long the earliest record
 * predates them.
 */
function SCurvePanel({ data }: { data: SCurveData | undefined }) {
  const series = data?.series ?? [];
  const empty =
    series.length === 0 ||
    (data != null &&
      data.counts.po +
        data.counts.srf +
        data.counts.sc +
        data.counts.payment ===
        0);

  const LINES = [
    {
      key: "po",
      name: "PO Received",
      color: BLUE,
      note: "SRF start date · PO value, or the invoice once raised",
    },
    {
      key: "srf",
      name: "SRF Submitted",
      color: TEAL,
      note: "Closure date · same amount",
    },
    {
      key: "sc",
      name: "SC Submitted",
      color: GOLD,
      note: "SC submission date · invoice amount",
    },
    {
      key: "payment",
      name: "Payment Received",
      color: PURPLE,
      note: "Expected payment date · invoice amount, received only",
    },
  ] as const;

  return (
    <Panel title="S-Curve — Cumulative Value by Stage">
      <p className="text-[10px] mb-2" style={{ color: MUTED }}>
        Cumulative RM against time. The vertical gap between two curves is
        value that has cleared the earlier stage but not the later one; the
        horizontal gap is how long that is taking.
        {data && data.implausibleDates > 0 && (
          <>
            {" "}
            {data.implausibleDates} date
            {data.implausibleDates === 1 ? " was" : "s were"} outside a
            plausible year and left off the axis.
          </>
        )}
      </p>
      {empty ? (
        <p className="text-xs py-16 text-center" style={{ color: MUTED }}>
          No data
        </p>
      ) : (
        <>
          <ResponsiveContainer width="100%" height={440}>
            <LineChart
              data={series}
              margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={BORDER}
              />
              <XAxis
                dataKey="month"
                tickFormatter={monthLabel}
                tick={{ fontSize: 10, fill: MUTED }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                tickFormatter={(v) => MYR(v)}
                tick={{ fontSize: 10, fill: MUTED }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: PANEL,
                  border: `1px solid ${BORDER}`,
                  borderRadius: 8,
                  fontSize: 11,
                }}
                labelFormatter={monthLabel}
                formatter={(v: number) => MYR(v, false)}
              />
              <Legend
                formatter={legendCaps}
                wrapperStyle={{ fontSize: 10, color: MUTED }}
              />
              {LINES.map((l) => (
                <Line
                  key={l.key}
                  type="monotone"
                  dataKey={l.key}
                  name={l.name}
                  stroke={l.color}
                  strokeWidth={2}
                  dot={false}
                  // A curve is null until its first value; joining across that
                  // would draw it back to the start of the axis.
                  connectNulls={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>

          {/* What each curve ended at, and how many SRFs built it — a curve
              that stops early is usually a stage nothing has reached yet
              rather than a gap in the chart. */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mt-3">
            {LINES.map((l) => (
              <div
                key={l.key}
                className="rounded-lg border px-2.5 py-2"
                style={{ borderColor: BORDER }}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="inline-block w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: l.color }}
                  />
                  <span
                    className="text-[10px] font-semibold uppercase tracking-wider truncate"
                    style={{ color: MUTED }}
                  >
                    {l.name}
                  </span>
                </div>
                <div
                  className="text-[15px] font-semibold mt-0.5"
                  style={{ color: TEXT }}
                >
                  {MYR(data?.totals[l.key] ?? 0)}
                </div>
                <div className="text-[10px]" style={{ color: MUTED }}>
                  {data?.counts[l.key] ?? 0} SRFs · {l.note}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </Panel>
  );
}

/**
 * Cost vs Revenue vs Margin — directly under Contract Forecast vs Actual.
 *
 * The two charts above it plot what was ordered and what was billed; this one
 * plots what it cost to earn that, which is the question neither of them
 * answers. Same monthly buckets as both, so the three read as one column.
 *
 * Cost is the SRF's entered cost plus its misc-cost percentage — the same
 * `computeProfit` the KPI tiles on this page use, so the bars here always sum
 * to the totals above. Margin rides its own right-hand axis in whole percent;
 * bars and a line rather than three bars, because margin is a rate and the
 * other two are amounts, and stacking a rate beside amounts invites reading it
 * off the wrong axis.
 */
function CostMarginPanel({
  data,
  onSlice,
}: {
  data: {
    month: string;
    cost: number;
    revenue: number;
    profit: number;
    margin: number;
  }[];
  /** Given a month, where clicking its bar leads. Omitted = inert. */
  onSlice?: (month: string) => void;
}) {
  const [cumulative, setCumulative] = useState(false);

  // A year ahead, regardless of contract end dates — this panel is a company
  // run-rate view, not a per-contract burn-down.
  const monthly = useMemo(() => buildCostRevenueProjection(data), [data]);

  /**
   * The same series as a running total.
   *
   * Margin is recomputed from the accumulated profit over the accumulated
   * revenue, never averaged across the monthly figures — a mean of monthly
   * percentages weights a quiet month the same as a busy one and is not the
   * contract's margin to date.
   *
   * The projected lines continue the actual running total: they pick up at
   * whatever the cumulative stood at in the last real month and add each
   * projected month on top, so the dashed line carries on from the solid
   * bars rather than restarting from zero.
   */
  const withActivity = useMemo(() => {
    if (!cumulative) return monthly;
    let cCost = 0;
    let cRev = 0;
    let cProfit = 0;
    let pCost: number | null = null;
    let pRev: number | null = null;
    return monthly.map((r) => {
      const isActual = r.cost != null;
      if (isActual) {
        cCost += r.cost ?? 0;
        cRev += r.revenue ?? 0;
        cProfit += r.profit ?? 0;
      }
      let costProjection: number | null = null;
      let revenueProjection: number | null = null;
      if (r.costProjection != null) {
        if (pCost == null) {
          // Anchor month — the projection starts level with the actuals.
          pCost = cCost;
          pRev = cRev;
        } else {
          pCost += r.costProjection;
          pRev = (pRev ?? 0) + (r.revenueProjection ?? 0);
        }
        costProjection = Math.round(pCost);
        revenueProjection = Math.round(pRev ?? 0);
      }
      return {
        ...r,
        cost: isActual ? Math.round(cCost) : null,
        revenue: isActual ? Math.round(cRev) : null,
        profit: isActual ? Math.round(cProfit) : null,
        margin: isActual && cRev > 0 ? +((cProfit / cRev) * 100).toFixed(1) : null,
        costProjection,
        revenueProjection,
      };
    });
  }, [monthly, cumulative]);

  const hasProjection = withActivity.some((d) => d.cost == null);

  return (
    <Panel title="Cost vs Revenue vs Margin">
      <p className="text-[10px] mb-1" style={{ color: MUTED }}>
        Total cost (entered cost plus its misc-cost percentage) against
        invoiced revenue, and the margin the two produce. A month with revenue
        but no cost keyed yet shows 100% — the cost has not been entered, not
        that the work was free.
        {hasProjection
          ? " Dashed lines project cost and revenue forward at their run rate — total so far divided by the number of months in that period, carried flat. An estimate, not booked work. The month in progress and any future-dated rows are excluded from the rate, since a short month drags it down."
          : ""}
        {cumulative
          ? " Showing running totals; margin is accumulated profit over accumulated revenue, not an average of the monthly percentages."
          : ""}
      </p>
      <div className="flex justify-end mb-1">
        <button
          type="button"
          onClick={() => setCumulative((v) => !v)}
          className="rounded-md border px-2 py-1 text-[10px] font-medium transition-colors"
          style={{
            borderColor: BORDER,
            color: cumulative ? TEXT : MUTED,
            backgroundColor: cumulative ? BORDER : "transparent",
          }}
          aria-pressed={cumulative}
        >
          {cumulative ? "Showing cumulative" : "Show cumulative"}
        </button>
      </div>
      {withActivity.length === 0 ? (
        <p className="text-xs py-16 text-center" style={{ color: MUTED }}>
          No cost or revenue recorded for this selection.
        </p>
      ) : (
        <ResponsiveContainer width="100%" height={340}>
          <ComposedChart
            data={withActivity}
            margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke={BORDER}
            />
            <XAxis
              dataKey="month"
              tickFormatter={monthLabel}
              tick={{ fontSize: 10, fill: MUTED }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              yAxisId="money"
              tickFormatter={(v) => MYR(v)}
              tick={{ fontSize: 10, fill: MUTED }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              yAxisId="pct"
              orientation="right"
              tickFormatter={(v) => `${v}%`}
              tick={{ fontSize: 10, fill: MUTED }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: PANEL,
                border: `1px solid ${BORDER}`,
                borderRadius: 8,
                fontSize: 11,
              }}
              labelFormatter={monthLabel}
              formatter={(v: number, n: string) =>
                n === "Margin" ? `${v}%` : MYR(v, false)
              }
            />
            <Legend
              formatter={legendCaps}
              wrapperStyle={{ fontSize: 10, color: MUTED }}
            />
            {/* Only the actual bars lead anywhere. A projected month has no
                rows behind it to open — it is an estimate, not a set of
                SRFs — so those points stay inert. */}
            <Bar
              yAxisId="money"
              dataKey="cost"
              name="Total Cost"
              fill={ORANGE}
              maxBarSize={26}
              className={onSlice ? "cursor-pointer" : undefined}
              onClick={(e: any) => {
                const row = e?.payload;
                if (onSlice && row?.month && row.cost != null) onSlice(row.month);
              }}
            />
            <Bar
              yAxisId="money"
              dataKey="revenue"
              name="Revenue"
              fill={BLUE}
              maxBarSize={26}
              className={onSlice ? "cursor-pointer" : undefined}
              onClick={(e: any) => {
                const row = e?.payload;
                if (onSlice && row?.month && row.revenue != null) onSlice(row.month);
              }}
            />
            <Line
              yAxisId="pct"
              type="monotone"
              dataKey="margin"
              name="Margin"
              stroke={TEAL}
              strokeWidth={2}
              dot={{ r: 2 }}
            />
            {/* Projections share the colour of the bar each one continues, and
                are dashed so they never read as booked months. connectNulls is
                off: the series is null across history, so it starts at the last
                real month rather than drawing a line back to the origin. */}
            <Line
              yAxisId="money"
              type="monotone"
              dataKey="costProjection"
              name="Total Cost (Projected)"
              stroke={ORANGE}
              strokeWidth={2}
              strokeDasharray="5 3"
              dot={false}
              connectNulls={false}
            />
            <Line
              yAxisId="money"
              type="monotone"
              dataKey="revenueProjection"
              name="Revenue (Projected)"
              stroke={BLUE}
              strokeWidth={2}
              strokeDasharray="5 3"
              dot={false}
              connectNulls={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      )}
    </Panel>
  );
}

function KpiTile({
  label,
  value,
  icon: Icon,
  color,
  accentValue = false,
  href,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  color: string;
  // Only a couple of cards (Pending to SC in the reference design) get a
  // colored number — the rest stay neutral so the icon carries the color
  // signal and the row doesn't turn into a wall of mixed hues.
  accentValue?: boolean;
  /**
   * Drill-down target. Given one, the tile becomes a link to the table of
   * the SRFs it counted; the amount cards below have no equivalent list, so
   * they stay plain and this is optional rather than required.
   */
  href?: string;
}) {
  const body = (
    <>
      <div
        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
        style={{ backgroundColor: color + "26" }}
      >
        <Icon className="w-4 h-4" style={{ color }} />
      </div>
      <div className="flex flex-col gap-0.5 min-w-0 text-left">
        <span
          className="text-[9px] font-semibold uppercase tracking-wider truncate"
          style={{ color: MUTED }}
        >
          {label}
        </span>
        <span
          className="text-xl font-bold tabular-nums truncate"
          style={{ color: accentValue ? color : TEXT }}
        >
          {value}
        </span>
      </div>
    </>
  );

  const shell =
    "rounded-xl border px-3 py-3 flex items-center gap-2.5 min-w-0";
  if (!href) {
    return (
      <div
        className={shell}
        style={{ backgroundColor: PANEL, borderColor: BORDER }}
      >
        {body}
      </div>
    );
  }
  return (
    <Link
      href={href}
      className={`${shell} w-full transition-colors hover:border-primary/60 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50`}
      style={{ backgroundColor: PANEL, borderColor: BORDER }}
      title={`Show the ${label.toLowerCase()} records`}
    >
      {body}
    </Link>
  );
}

function AmountCard({
  label,
  value,
  icon: Icon,
  variant,
  href,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  variant: "teal" | "blue" | "orange";
  /**
   * Drill-down target, same as KpiTile's. The two pending amounts are each
   * the sum over one KPI bucket, so they open that bucket's SRFs and the
   * money on the card is the money in the table. The two totals beside them
   * span every SRF and have no such list, so href stays optional.
   */
  href?: string;
}) {
  const bg = { teal: TEAL_DIM, blue: BLUE_DIM, orange: ORANGE_DIM }[variant];
  const labelColor = {
    teal: "#a8e6da",
    blue: "#a9cdec",
    orange: "#f3caa0",
  }[variant];
  const body = (
    <>
      <div className="flex flex-col gap-1 min-w-0 text-left">
        <span
          className="text-[9px] font-semibold uppercase tracking-wider truncate"
          style={{ color: labelColor }}
        >
          {label}
        </span>
        <span className="text-lg font-bold text-white truncate">{value}</span>
      </div>
      <Icon
        className="w-5 h-5 shrink-0 opacity-70"
        style={{ color: labelColor }}
      />
    </>
  );
  const shell =
    "rounded-xl px-4 py-3 flex items-center justify-between gap-3";
  if (!href) {
    return (
      <div className={shell} style={{ backgroundColor: bg }}>
        {body}
      </div>
    );
  }
  return (
    <Link
      href={href}
      className={`${shell} w-full transition-[filter,box-shadow] hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50`}
      style={{ backgroundColor: bg }}
      title={`Show the ${label.replace(/\s*\(RM\)$/, "").toLowerCase()} records`}
    >
      {body}
    </Link>
  );
}

function StatusDonut({
  data,
  size = 160,
  onSlice,
}: {
  data: { name: string; value: number }[];
  size?: number;
  /** Given a segment's name, where clicking it should go. Omitted = inert. */
  onSlice?: (name: string) => void;
}) {
  const total = data.reduce((s, dd) => s + dd.value, 0);
  if (total === 0)
    return (
      <p className="text-xs py-8 text-center" style={{ color: MUTED }}>
        No data
      </p>
    );
  return (
    <div className="flex items-center gap-3">
      <ResponsiveContainer width={size} height={size}>
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={size * 0.28}
            outerRadius={size * 0.5}
            paddingAngle={2}
            stroke="none"
            className={onSlice ? "cursor-pointer" : undefined}
            onClick={(entry: any) => {
              const name = entry?.name ?? entry?.payload?.name;
              if (onSlice && name) onSlice(String(name));
            }}
          >
            {data.map((dd, i) => (
              <Cell key={i} fill={statusColor(dd.name, i)} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              backgroundColor: PANEL,
              border: `1px solid ${BORDER}`,
              borderRadius: 8,
              fontSize: 11,
              color: TEXT,
            }}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="flex flex-col gap-1.5 text-[11px] min-w-0 flex-1">
        {data.map((dd, i) => (
          <div
            key={dd.name}
            className={`flex items-center gap-1.5 ${onSlice ? "cursor-pointer rounded px-1 -mx-1 hover:bg-white/5" : ""}`}
            onClick={onSlice ? () => onSlice(dd.name) : undefined}
            role={onSlice ? "button" : undefined}
            tabIndex={onSlice ? 0 : undefined}
            onKeyDown={
              onSlice
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSlice(dd.name);
                    }
                  }
                : undefined
            }
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: statusColor(dd.name, i) }}
            />
            <span className="truncate flex-1" style={{ color: MUTED }}>
              {dd.name}
            </span>
            <span className="font-bold tabular-nums" style={{ color: TEXT }}>
              {dd.value}{" "}
              <span style={{ color: MUTED }}>
                ({total > 0 ? Math.round((dd.value / total) * 100) : 0}%)
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function GroupedTaskList<T extends { id: number; contractTitle: string }>({
  items,
  onRowClick,
  renderRow,
}: {
  items: T[];
  onRowClick: (item: T) => void;
  renderRow: (item: T) => React.ReactNode;
}) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = item.contractTitle || "Unassigned";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  return (
    <div className="space-y-4 max-h-[420px] overflow-y-auto pr-1">
      {Array.from(groups.entries()).map(([title, groupItems]) => (
        <div key={title}>
          <p
            className="text-[10px] font-semibold uppercase tracking-wide mb-1.5 truncate"
            style={{ color: MUTED }}
          >
            {title} <span className="opacity-70">({groupItems.length})</span>
          </p>
          <div className="space-y-1.5">
            {groupItems.map((item) => (
              <div
                key={item.id}
                onClick={() => onRowClick(item)}
                className="flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer transition-colors text-[11px] hover:opacity-80"
                style={{ backgroundColor: "hsl(var(--muted))" }}
              >
                {renderRow(item)}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Checkbox dropdown, for the filters that take more than one value.
 *
 * Radix's Select is single-value by design, so Contract and Sub Contract use
 * this instead. The trigger keeps the Select's dimensions and colours so the
 * filter bar still reads as one row of controls rather than two kinds.
 *
 * Empty selection means "all" — the same thing the old `__all__` sentinel
 * meant, without needing a sentinel inside the list.
 */
function MultiSelectFilter({
  label,
  placeholder,
  options,
  selected,
  onChange,
  disabled,
  width = 200,
}: {
  label: string;
  placeholder: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  width?: number;
}) {
  const toggle = (value: string) =>
    onChange(
      selected.includes(value)
        ? selected.filter((v) => v !== value)
        : [...selected, value],
    );

  const summary =
    selected.length === 0
      ? placeholder
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? selected[0])
        : `${selected.length} selected`;

  return (
    <div className="flex flex-col gap-1">
      <label className="text-[10px] font-medium" style={{ color: MUTED }}>
        {label}
      </label>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            className="h-8 text-xs rounded-md border px-3 text-left flex items-center justify-between gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              width,
              backgroundColor: PANEL,
              borderColor: BORDER,
              color: selected.length === 0 ? MUTED : TEXT,
            }}
          >
            <span className="truncate">{summary}</span>
            <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-50" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-[260px] p-2 max-h-[320px] overflow-y-auto"
        >
          {options.length === 0 ? (
            <p className="text-[11px] text-muted-foreground px-1 py-1.5">
              Nothing to pick.
            </p>
          ) : (
            <>
              {options.map((o) => (
                <label
                  key={o.value}
                  className="flex items-center gap-2 px-1 py-1 text-xs cursor-pointer rounded hover:bg-muted"
                >
                  <Checkbox
                    checked={selected.includes(o.value)}
                    onCheckedChange={() => toggle(o.value)}
                  />
                  <span className="truncate">{o.label}</span>
                </label>
              ))}
              {selected.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="mt-1.5 w-full text-[11px] text-muted-foreground hover:text-foreground text-left px-1"
                >
                  Clear — {placeholder.toLowerCase()}
                </button>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

// The whole commercial dashboard, reusable outside the standalone page.
//
// `lockedContractId` pins it to one contract family — the server's
// contractId filter already means "this parent row plus every SRF under
// it", so the same endpoints return contract-scoped figures without any
// new API surface. The contract picker is hidden in that mode (the page
// around it already says which contract you're in) while Sub Contract and
// the date range stay live and useful.
//
// `embedded` drops the page chrome — background, max width, title bar —
// for when it renders inside another page's tab.
export function CommercialDashboard({
  lockedContractId,
  embedded = false,
}: {
  lockedContractId?: number;
  embedded?: boolean;
}) {
  const [, navigate] = useLocation();
  const contractPinned = lockedContractId != null;
  // Both filters take several values. Empty means "all" — the sentinel the
  // single-value pickers used is gone, since an empty list says it already.
  const [pickedContractIds, setContractIds] = useState<string[]>([]);
  const [sectionNames, setSectionNames] = useState<string[]>([]);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  // The printable report. Only offered on the standalone page — the contract
  // workspace embeds this dashboard under its own Generate Report button, and
  // two buttons producing the same document is worse than one.
  const [reportOpen, setReportOpen] = useState(false);

  // Derived, never stored. Navigating between contracts re-renders this
  // component rather than remounting it — wouter keeps the same element for
  // /contracts/:id — and useState ignores a changed initial value, so a
  // pinned id held in state would stay stuck on whichever contract was
  // opened first and quietly show its figures on every other contract.
  // The wire format both filters travel in: a comma-separated list the
  // dashboard endpoints parse back apart (see `parseList` in
  // routes/dashboard.ts). One value is a list of one, so a pinned contract
  // and an old saved link both keep working.
  const contractId = contractPinned
    ? String(lockedContractId)
    : pickedContractIds.join(",");
  const sectionName = sectionNames.join(",");

  // A section picked under the previous contract is meaningless under the
  // new one, since sections are registered per parent.
  const [lastPinned, setLastPinned] = useState(lockedContractId);
  if (lastPinned !== lockedContractId) {
    setLastPinned(lockedContractId);
    setSectionNames([]);
  }

  const contracts = useQuery<ContractOption[]>({
    queryKey: ["dashboard", "contracts"],
    queryFn: async () => (await fetch("/api/dashboard/contracts")).json(),
    staleTime: 60_000,
  });

  const filters = useMemo(
    () => ({ contractId, sectionName, fromDate, toDate }),
    [contractId, sectionName, fromDate, toDate],
  );
  const qs = useMemo(() => buildQs(filters), [filters]);

  /**
   * Where a KPI card leads. The dashboard's active filters ride along, so the
   * drill-down lists precisely the rows the card counted rather than the
   * whole register.
   */
  const drilldownHref = useMemo(
    () => (bucket: string) =>
      `/dashboard/srfs/${bucket}${qs ? `?${qs}` : ""}`,
    [qs],
  );

  /**
   * Where a CHART slice leads.
   *
   * Same drill-down as the KPI cards, narrowed by the dimensions the clicked
   * bar, segment or point stands for. Charts that answer no card use the
   * "srfReceived" bucket, whose predicate matches everything, so the slice
   * alone decides which rows come back. The dashboard's own filters still
   * ride along, exactly as they do for a card.
   */
  const chartHref = useMemo(
    () =>
      (slice: Record<string, string | number | boolean | null | undefined>, bucket = "srfReceived") => {
        const p = new URLSearchParams(qs);
        for (const [k, v] of Object.entries(slice)) {
          if (v == null || v === "") continue;
          p.set(k, String(v));
        }
        const search = p.toString();
        return `/dashboard/srfs/${bucket}${search ? `?${search}` : ""}`;
      },
    [qs],
  );

  // Recharts hands click payloads back in several shapes depending on the
  // element; this pulls the row out of whichever one arrived. Navigating
  // through the router rather than an <a> because the chart elements are SVG.
  const goToSlice = useMemo(
    () =>
      (slice: Record<string, string | number | boolean | null | undefined>, bucket?: string) => {
        navigate(chartHref(slice, bucket));
      },
    [chartHref, navigate],
  );

  const { presenting } = usePresentationMode();

  const summary = useQuery<CommercialSummary>({
    queryKey: ["dashboard", "commercial-summary", filters],
    queryFn: async () => {
      const res = await fetch(`/api/dashboard/commercial-summary?${qs}`);
      if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
          const body = await res.json();
          if (body?.error) message = body.error;
        } catch {
          // response wasn't JSON — keep the generic status message
        }
        throw new Error(message);
      }
      return res.json();
    },
  });

  const sCurve = useQuery<SCurveData>({
    queryKey: ["dashboard", "s-curve", filters],
    queryFn: async () => (await fetch(`/api/dashboard/s-curve?${qs}`)).json(),
  });

  const pendingClaims = useQuery<
    {
      id: number;
      srfReference: string | null;
      description: string | null;
      daysOverdue: number;
      urgency: string;
      invoiceAmount: number;
      contractTitle: string;
    }[]
  >({
    queryKey: ["dashboard", "pending-claims", filters],
    queryFn: async () =>
      (await fetch(`/api/dashboard/pending-claims?${qs}`)).json(),
  });

  const agingInvoices = useQuery<
    {
      id: number;
      srfReference: string | null;
      invoiceNo: string | null;
      description: string | null;
      daysAging: number;
      bucket: "30" | "60" | "90" | "100+";
      invoiceAmount: number;
      contractTitle: string;
    }[]
  >({
    queryKey: ["dashboard", "aging-invoices", filters],
    queryFn: async () =>
      (await fetch(`/api/dashboard/aging-invoices?${qs}`)).json(),
  });

  // A pinned contract isn't a "filter" the user applied, so it neither
  // lights up the filter summary nor gets wiped by Clear.
  const hasFilters =
    (!contractPinned && pickedContractIds.length > 0) ||
    sectionNames.length > 0 ||
    !!fromDate ||
    !!toDate;

  function clearFilters() {
    setContractIds([]);
    setSectionNames([]);
    setFromDate("");
    setToDate("");
  }
  const contractOptions = (contracts.data ?? []).filter(
    (c) => !c.parentContractId,
  );
  /**
   * The one contract in scope, when exactly one is. Several selected has no
   * single description to put in a page title, so the header falls back to
   * naming the dashboard rather than picking one of them arbitrarily.
   */
  const selectedContractIds = contractPinned
    ? [String(lockedContractId)]
    : pickedContractIds;
  const activeContract =
    selectedContractIds.length === 1
      ? contracts.data?.find((c) => c.id === Number(selectedContractIds[0]))
      : undefined;
  // Sections live on the parent contract itself, not as separate rows —
  // an SRF just references one by name. So the picker reads straight from
  // the selected parents' own registered lists, pooled and de-duplicated by
  // name: two contracts can both register a "Mechanical", and picking it
  // should mean both of theirs.
  const sectionOptions = useMemo(() => {
    const picked = new Set(selectedContractIds.map(Number));
    const seen = new Map<string, { name: string; ctrCode: string }>();
    for (const c of contracts.data ?? []) {
      if (picked.size > 0 && !picked.has(c.id)) continue;
      for (const sec of c.sectionsV2 ?? []) {
        if (sec?.name && !seen.has(sec.name)) seen.set(sec.name, sec);
      }
    }
    return Array.from(seen.values());
  }, [contracts.data, selectedContractIds.join(",")]);
  const d = summary.data;
  const today = new Date().toLocaleDateString("en-GB");

  const jobTypeKeys = useMemo(() => {
    if (!d?.jobTypeMonthly) return [];
    const keys = new Set<string>();
    d.jobTypeMonthly.forEach((row) =>
      Object.keys(row).forEach((k) => {
        if (k !== "month") keys.add(k);
      }),
    );
    return Array.from(keys);
  }, [d]);

  return (
    <div
      className={embedded ? undefined : "min-h-full dot-grid-bg"}
      style={embedded ? undefined : { backgroundColor: BG }}
    >
      <div
        className={
          embedded ? "space-y-4" : "max-w-[1900px] mx-auto p-5 space-y-4"
        }
      >
        {/* Header bar — the embedding page supplies its own. */}
        {!embedded && (
          <div
            className="rounded-xl border flex items-center justify-between px-5 py-3 gap-4 flex-wrap"
            style={{ backgroundColor: PANEL, borderColor: BORDER }}
          >
            <h1
              className="text-lg font-bold tracking-wide"
              style={{ color: TEXT }}
            >
              {activeContract
                ? activeContract.description || activeContract.ctrNumber || ""
                : "COMMERCIAL SUMMARY DASHBOARD"}
            </h1>
            <img src={logoUrl} alt="Lenog" className="h-6 object-contain" />
          </div>
        )}

        {/* Filters */}
        <div className="flex items-center gap-2 flex-wrap justify-between">
          <p className="text-[11px]" style={{ color: MUTED }}>
            {hasFilters
              ? `Filtered by${
                  !contractPinned && pickedContractIds.length > 0
                    ? ` Contract: ${
                        activeContract
                          ? activeContract.description ||
                            activeContract.ctrNumber
                          : `${pickedContractIds.length} contracts`
                      }`
                    : ""
                }${
                  sectionNames.length > 0
                    ? ` · Sub Contract: ${
                        sectionNames.length <= 2
                          ? sectionNames.join(", ")
                          : `${sectionNames.length} selected`
                      }`
                    : ""
                }${fromDate || toDate ? ` · ${fromDate || "…"} to ${toDate || "…"}` : ""}`
              : contractPinned
                ? "This contract and every SRF under it"
                : "All contracts"}
          </p>
          <div className="flex items-end gap-2 flex-wrap">
            {!contractPinned && (
              <MultiSelectFilter
                label="Contract"
                placeholder="All Contracts"
                options={contractOptions.map((c) => ({
                  value: String(c.id),
                  label: c.description || c.ctrNumber || `ID ${c.id}`,
                }))}
                selected={pickedContractIds}
                onChange={(next) => {
                  setContractIds(next);
                  // Sections belong to the specific parent they are
                  // registered under, so any that no longer sit under a
                  // selected contract are dropped rather than left applying
                  // silently. Clearing the contract filter leaves them alone:
                  // "all contracts" pools every section, so they are all
                  // still valid.
                  if (next.length > 0) {
                    const picked = new Set(next.map(Number));
                    const stillValid = new Set<string>();
                    for (const c of contracts.data ?? []) {
                      if (!picked.has(c.id)) continue;
                      for (const sec of c.sectionsV2 ?? [])
                        if (sec?.name) stillValid.add(sec.name);
                    }
                    setSectionNames((prev) =>
                      prev.filter((n) => stillValid.has(n)),
                    );
                  }
                }}
              />
            )}
            <MultiSelectFilter
              label="Sub-CTR"
              placeholder="All Sub-CTRs"
              options={sectionOptions.map((sec) => ({
                value: sec.name,
                label: `${sec.name} (${sec.ctrCode})`,
              }))}
              selected={sectionNames}
              onChange={setSectionNames}
              disabled={sectionOptions.length === 0}
            />
            <div className="flex flex-col gap-1">
              <label
                className="text-[10px] font-medium"
                style={{ color: MUTED }}
              >
                Date From
              </label>
              <Input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-8 text-xs w-[165px]"
                style={{
                  backgroundColor: PANEL,
                  borderColor: BORDER,
                  color: TEXT,
                }}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label
                className="text-[10px] font-medium"
                style={{ color: MUTED }}
              >
                Date To
              </label>
              <Input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-8 text-xs w-[165px]"
                style={{
                  backgroundColor: PANEL,
                  borderColor: BORDER,
                  color: TEXT,
                }}
              />
            </div>
            {hasFilters && (
              <button
                onClick={clearFilters}
                className="flex items-center gap-1 text-[10px] border rounded-md px-2 py-1.5 transition-colors"
                style={{
                  borderColor: BORDER,
                  color: MUTED,
                  backgroundColor: PANEL,
                }}
              >
                <X className="w-3 h-3" /> Clear
              </button>
            )}
            {!embedded && (
              <button
                onClick={() => setReportOpen(true)}
                className="flex items-center gap-1.5 text-[10px] border rounded-md px-2.5 py-1.5 transition-colors"
                style={{
                  borderColor: BORDER,
                  color: TEXT,
                  backgroundColor: PANEL,
                }}
                title="Open the printable commercial summary for the current filters"
              >
                <FileText className="w-3 h-3" /> Generate Report
              </button>
            )}
            <div
              className="flex items-center gap-1.5 text-[11px] border rounded-md px-2.5 py-1.5"
              style={{
                borderColor: BORDER,
                color: MUTED,
                backgroundColor: PANEL,
              }}
            >
              <Calendar className="w-3 h-3" /> {today}
            </div>
          </div>
        </div>

        {summary.isError ? (
          <div className="py-16 text-center space-y-2">
            <p
              className="text-sm font-semibold"
              style={{ color: STATUS_TOKENS.critical.light }}
            >
              Couldn't load the dashboard
            </p>
            <p className="text-xs" style={{ color: MUTED }}>
              {summary.error instanceof Error
                ? summary.error.message
                : "Unknown error"}
            </p>
            <button
              onClick={() => summary.refetch()}
              className="text-xs underline mt-2"
              style={{ color: TEAL }}
            >
              Try again
            </button>
          </div>
        ) : !d ? (
          <div className="py-20 text-center" style={{ color: MUTED }}>
            <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" /> Loading…
          </div>
        ) : (
          <>
            {/* KPI row */}
            {/* Eight tiles over two rows, 5 + 3. Flex rather than grid: a
                grid would leave the short second row hanging off to the
                left, while wrapped flex items can be centred. The basis
                figures are one row's width minus the gaps it contains. */}
            <div className="flex flex-wrap justify-center gap-2.5 [&>*]:basis-[calc(50%-5px)] sm:[&>*]:basis-[calc(33.333%-7px)] lg:[&>*]:basis-[calc(20%-8px)]">
              <KpiTile
                href={drilldownHref("srfReceived")}
                label="SRF Received"
                value={String(d.kpis.srfReceived)}
                icon={FileText}
                color={TEAL}
              />
              <KpiTile
                href={drilldownHref("poReceived")}
                label="PO Received"
                value={String(d.kpis.poReceived)}
                icon={Briefcase}
                color={BLUE}
              />
              <KpiTile
                href={drilldownHref("onGoingJob")}
                label="On-Going Job"
                value={String(d.kpis.onGoingJob)}
                icon={Briefcase}
                color={PURPLE}
              />
              <KpiTile
                href={drilldownHref("completedJob")}
                label="Completed Job"
                value={String(d.kpis.completedJob)}
                icon={CheckCircle2}
                color={TEAL}
              />
              <KpiTile
                href={drilldownHref("pendingToSc")}
                label="Pending to SC"
                value={String(d.kpis.pendingToSc)}
                icon={Hourglass}
                color={ORANGE}
                accentValue
              />
              <KpiTile
                href={drilldownHref("pendingPayment")}
                label="Pending Payment"
                value={String(d.kpis.pendingPayment)}
                icon={Hourglass}
                color={GOLD}
                accentValue
              />
              <KpiTile
                href={drilldownHref("sentForPayment")}
                label="Sent for Payment"
                value={String(d.kpis.sentForPayment)}
                icon={Send}
                color={BLUE}
              />
              <KpiTile
                href={drilldownHref("paid")}
                label="Paid"
                value={String(d.kpis.paid)}
                icon={Wallet}
                color={TEAL}
              />
            </div>

            {/* Amount cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <AmountCard
                label="Total PO Amount (RM)"
                value={MYR(d.kpis.totalPoAmount, false)}
                icon={DollarSign}
                variant="teal"
              />
              <AmountCard
                label="Total Invoice Amount (RM)"
                value={MYR(d.kpis.totalInvoiceAmount, false)}
                icon={Receipt}
                variant="blue"
              />
              {/* The same two buckets as the cards above them, so each opens
                  the identical list of SRFs — the count there is the one on
                  the KPI tile, and its invoiced amounts sum to this card. */}
              <AmountCard
                label="Pending to SC (RM)"
                value={MYR(d.kpis.pendingToScAmount, false)}
                icon={Hourglass}
                variant="orange"
                href={drilldownHref("pendingToSc")}
              />
              <AmountCard
                label="Pending Payment (RM)"
                value={MYR(d.kpis.pendingPaymentAmount, false)}
                icon={CreditCard}
                variant="blue"
                href={drilldownHref("pendingPayment")}
              />
            </div>

            {/* Status donuts */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Panel title="SRF Status">
                {/* Segment names come from the server; mapped to the slice
                    keys rather than sent as free text so a renamed label
                    cannot silently stop filtering. */}
                <StatusDonut
                  data={d.srfStatusDonut}
                  onSlice={(name) =>
                    goToSlice({
                      srfStatus:
                        name === "Submitted"
                          ? "submitted"
                          : name === "Ongoing Job"
                            ? "ongoing"
                            : name === "Not Started"
                              ? "notStarted"
                              : "pendingSubmission",
                    })
                  }
                />
              </Panel>
              <Panel title="CWC Submission Status">
                <StatusDonut
                  data={d.cwcStatusDonut}
                  onSlice={(name) =>
                    goToSlice({ cwc: name === "Yes" ? "yes" : "pending" })
                  }
                />
              </Panel>
              <Panel title="SC Submission Status">
                <StatusDonut
                  data={d.scStatusDonut}
                  onSlice={(name) =>
                    goToSlice({
                      sc: name === "Completed" ? "completed" : "pending",
                    })
                  }
                />
              </Panel>
            </div>

            {/* Job type by month + PO vs Claim */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <Panel title="SRF Based on Job Type">
                {d.jobTypeMonthly.length > 0 ? (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart
                      data={d.jobTypeMonthly}
                      margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke={BORDER}
                      />
                      <XAxis
                        dataKey="month"
                        tickFormatter={monthLabel}
                        tick={{ fontSize: 10, fill: MUTED }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 10, fill: MUTED }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: PANEL,
                          border: `1px solid ${BORDER}`,
                          borderRadius: 8,
                          fontSize: 11,
                        }}
                        labelFormatter={monthLabel}
                      />
                      <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 10, color: MUTED }} />
                      {jobTypeKeys.map((k, i) => (
                        <Bar
                          key={k}
                          dataKey={k}
                          stackId="a"
                          fill={jobTypeColor(k, i)}
                          radius={
                            i === jobTypeKeys.length - 1
                              ? [3, 3, 0, 0]
                              : undefined
                          }
                          className="cursor-pointer"
                          onClick={(e: any) =>
                            goToSlice({
                              month: e?.payload?.month,
                              monthBy: "start",
                              jobType: k,
                            })
                          }
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p
                    className="text-xs py-16 text-center"
                    style={{ color: MUTED }}
                  >
                    No data
                  </p>
                )}
              </Panel>

              <Panel title="PO Received vs Claim Submission">
                {d.poVsClaimMonthly.length > 0 ? (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart
                      data={d.poVsClaimMonthly}
                      margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke={BORDER}
                      />
                      <XAxis
                        dataKey="month"
                        tickFormatter={monthLabel}
                        tick={{ fontSize: 10, fill: MUTED }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 10, fill: MUTED }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: PANEL,
                          border: `1px solid ${BORDER}`,
                          borderRadius: 8,
                          fontSize: 11,
                        }}
                        labelFormatter={monthLabel}
                      />
                      <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 10, color: MUTED }} />
                      <Bar
                        dataKey="poCount"
                        name="PO Count"
                        fill={TEAL}
                        radius={[3, 3, 0, 0]}
                        className="cursor-pointer"
                        onClick={(e: any) =>
                          // The bar counts POs on the SRF's start month, so
                          // the drill-down needs both halves of that rule:
                          // the "poReceived" bucket for PO number + value,
                          // and the start month for the bar itself.
                          goToSlice(
                            { month: e?.payload?.month, monthBy: "start" },
                            "poReceived",
                          )
                        }
                      />
                      <Bar
                        dataKey="submissionCount"
                        name="Submission Count"
                        fill={BLUE}
                        radius={[3, 3, 0, 0]}
                        className="cursor-pointer"
                        onClick={(e: any) =>
                          goToSlice(
                            {
                              month: e?.payload?.month,
                              monthBy: "start",
                              submitted: true,
                            },
                            "poReceived",
                          )
                        }
                      />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p
                    className="text-xs py-16 text-center"
                    style={{ color: MUTED }}
                  >
                    No data
                  </p>
                )}
              </Panel>
            </div>

            {/* Net transaction */}
            <Panel title="Contract Net Transaction">
              {d.netTransactionMonthly.length > 0 ? (
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart
                    data={d.netTransactionMonthly}
                    margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
                    className="cursor-pointer"
                    onClick={(e: any) => {
                      const month = e?.activePayload?.[0]?.payload?.month;
                      if (month) goToSlice({ month, monthBy: "start" });
                    }}
                  >
                    <defs>
                      <linearGradient id="poGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={TEAL} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={TEAL} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={BORDER}
                    />
                    <XAxis
                      dataKey="month"
                      tickFormatter={monthLabel}
                      tick={{ fontSize: 10, fill: MUTED }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => MYR(v)}
                      tick={{ fontSize: 10, fill: MUTED }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: PANEL,
                        border: `1px solid ${BORDER}`,
                        borderRadius: 8,
                        fontSize: 11,
                      }}
                      labelFormatter={monthLabel}
                      formatter={(v: number) => MYR(v, false)}
                    />
                    <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 10, color: MUTED }} />
                    <Area
                      type="monotone"
                      dataKey="poValue"
                      name="PO Value"
                      stroke={TEAL}
                      fill="url(#poGrad)"
                      strokeWidth={2}
                    />
                    <Line
                      type="monotone"
                      dataKey="invoiceAmount"
                      name="Invoice Amount"
                      stroke={TEXT}
                      strokeWidth={2}
                      dot={{ r: 2 }}
                    />
                    {/* What has actually been claimed back, against the PO
                        value above it — the gap between these two is the
                        variance. Dashed so it reads as a subset of the
                        Invoice Amount line rather than a rival total. */}
                    <Line
                      type="monotone"
                      dataKey="claimAmount"
                      name="Claim Amount (Submitted)"
                      stroke={BLUE}
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      dot={{ r: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <p
                  className="text-xs py-16 text-center"
                  style={{ color: MUTED }}
                >
                  No data
                </p>
              )}
            </Panel>

            <NetTransactionForecastPanel
              data={d.netTransactionMonthly}
              latestContractEndDate={d.latestContractEndDate}
            />

            <SCurvePanel data={sCurve.data} />

            {/* Company-wide only. Pinned to a single contract this panel is
                answering the question Internal Analysis already answers for
                that contract, and answering it from the commercial side —
                two "Cost vs Revenue vs Margin" charts on the same contract
                that are built differently is worse than one. Inside a CTR the
                inward-facing view is the Internal Analysis tab. */}
            {/* …and never while presenting to a client: this panel is cost,
                profit and margin, which is the whole of what that mode
                hides. */}
            {!contractPinned && !presenting && (
              <CostMarginPanel
                data={d.costMarginMonthly ?? []}
                onSlice={(month) => goToSlice({ month, monthBy: "start" })}
              />
            )}

            {/* Job type by plant */}
            {d.plants.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {d.plants.map((p) => (
                  <Panel
                    key={p.plant}
                    title={`${p.plant} — Job Type Analysis (${p.poReceived} PO received)`}
                  >
                    <div className="grid grid-cols-2 gap-3">
                      <ResponsiveContainer width="100%" height={160}>
                        <PieChart>
                          <Pie
                            data={p.jobTypeAmount}
                            dataKey="amount"
                            nameKey="jobType"
                            cx="50%"
                            cy="50%"
                            innerRadius={40}
                            outerRadius={60}
                            paddingAngle={2}
                            stroke="none"
                            className="cursor-pointer"
                            onClick={(entry: any) => {
                              const jobType =
                                entry?.jobType ?? entry?.payload?.jobType;
                              if (jobType)
                                goToSlice({ plant: p.plant, jobType });
                            }}
                          >
                            {p.jobTypeAmount.map((row, i) => (
                              <Cell
                                key={i}
                                fill={jobTypeColor(row.jobType, i)}
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{
                              backgroundColor: PANEL,
                              border: `1px solid ${BORDER}`,
                              borderRadius: 8,
                              fontSize: 11,
                            }}
                            formatter={(v: number) => MYR(v, false)}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="flex flex-col justify-center gap-1 text-[10px]">
                        {p.jobTypeAmount.map((row) => (
                          <div
                            key={row.jobType}
                            className="flex items-center gap-1.5 cursor-pointer rounded px-1 -mx-1 hover:bg-white/5"
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              goToSlice({
                                plant: p.plant,
                                jobType: row.jobType,
                              })
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                goToSlice({
                                  plant: p.plant,
                                  jobType: row.jobType,
                                });
                              }
                            }}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{
                                backgroundColor: jobTypeColor(row.jobType),
                              }}
                            />
                            <span
                              className="truncate flex-1"
                              style={{ color: MUTED }}
                            >
                              {row.jobType}
                            </span>
                            <span
                              className="font-bold tabular-nums"
                              style={{ color: TEXT }}
                            >
                              {MYR(row.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </Panel>
                ))}
              </div>
            )}

            {/* Pending claims — grouped by contract, contract description as the group title */}
            <Panel
              title={`Pending Claims (${pendingClaims.data?.length ?? 0})`}
            >
              {pendingClaims.data && pendingClaims.data.length > 0 ? (
                <GroupedTaskList
                  items={pendingClaims.data}
                  onRowClick={(item) => navigate(`/contracts/${item.id}`)}
                  renderRow={(item) => (
                    <>
                      <span
                        className="font-mono font-semibold"
                        style={{ color: TEAL }}
                      >
                        {item.srfReference ?? "—"}
                      </span>
                      <span
                        className="truncate flex-1 mx-3"
                        style={{ color: MUTED }}
                      >
                        {item.description ?? "—"}
                      </span>
                      <span
                        className="font-bold"
                        style={{
                          color:
                            item.urgency === "critical"
                              ? STATUS_TOKENS.critical.light
                              : STATUS_TOKENS.warning.light,
                        }}
                      >
                        {item.daysOverdue}d overdue
                      </span>
                    </>
                  )}
                />
              ) : (
                <p
                  className="text-xs py-6 text-center"
                  style={{ color: MUTED }}
                >
                  No pending claims right now.
                </p>
              )}
            </Panel>

            {/* Aging invoices without Service Confirmation — grouped by contract */}
            <Panel
              title={`Aging Invoices Without SC (${agingInvoices.data?.length ?? 0})`}
            >
              {agingInvoices.data && agingInvoices.data.length > 0 ? (
                <GroupedTaskList
                  items={agingInvoices.data}
                  onRowClick={(item) => navigate(`/contracts/${item.id}`)}
                  renderRow={(item) => (
                    <>
                      <span
                        className="font-mono font-semibold"
                        style={{ color: TEAL }}
                      >
                        {item.invoiceNo || item.srfReference || "—"}
                      </span>
                      <span
                        className="truncate flex-1 mx-3"
                        style={{ color: MUTED }}
                      >
                        {item.description ?? "—"}
                      </span>
                      <span
                        className="font-bold px-2 py-0.5 rounded-full text-[10px] shrink-0"
                        style={{
                          color: "#fff",
                          // Ageing is ordered severity, so it runs down the
                          // reserved status ramp rather than borrowing series
                          // hues that mean identity elsewhere on this page.
                          backgroundColor:
                            item.bucket === "100+"
                              ? STATUS_TOKENS.critical.light
                              : item.bucket === "90"
                                ? "#e0703a"
                                : item.bucket === "60"
                                  ? STATUS_TOKENS.warning.light
                                  : YELLOW,
                        }}
                      >
                        {item.bucket === "100+"
                          ? "100+ days"
                          : `${item.bucket}+ days`}
                      </span>
                    </>
                  )}
                />
              ) : (
                <p
                  className="text-xs py-6 text-center"
                  style={{ color: MUTED }}
                >
                  No aging invoices without a Service Confirmation right now.
                </p>
              )}
            </Panel>
          </>
        )}
      </div>

      {/* The printable commercial summary, reported against exactly the
          filters the page is showing — same component and same endpoint the
          contract workspace's Generate Report uses, so the two documents are
          one design at two scopes. */}
      {!embedded && (
        <ContractDashboardReport
          filters={filters}
          title={
            activeContract
              ? activeContract.description ||
                activeContract.ctrNumber ||
                undefined
              : pickedContractIds.length > 1
                ? `${pickedContractIds.length} Contracts`
                : "All Contracts"
          }
          subtitle={
            [
              activeContract?.ctrNumber,
              sectionNames.length > 0 ? sectionNames.join(", ") : null,
            ]
              .filter(Boolean)
              .join("  ·  ") || undefined
          }
          open={reportOpen}
          onOpenChange={setReportOpen}
        />
      )}
    </div>
  );
}

export default function Dashboard() {
  return <CommercialDashboard />;
}
