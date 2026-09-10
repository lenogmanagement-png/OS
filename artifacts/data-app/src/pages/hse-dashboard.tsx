import { useMemo, useState, type ReactNode } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  HardHat,
  Activity,
  Clock,
  Eye,
  ClipboardCheck,
  AlertTriangle,
  AlertCircle,
  Shield,
  TrendingUp,
  Package,
  UserCheck,
  MapPin,
  Users,
  Heart,
  Timer,
  BarChart2,
  Flame,
  Droplets,
  Zap,
  Ban,
  FileText,
  Thermometer,
  Lock,
  CheckCircle,
  Target,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  ComposedChart,
  PieChart,
  Pie,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  Legend,
  ResponsiveContainer,
  Cell,
  Label,
  LabelList,
  Treemap,
} from "recharts";
import {
  useChartPalette,
  useAccents,
  tooltipStyle,
  gridStyle,
  axisTick,
  legendCaps,
  useIsDark,
  type AccentKey,
} from "@/lib/chart-palette";
import { cn } from "@/lib/utils";
import { MultiSelectFilter } from "@/components/multi-select-filter";
import { HsePlanningCalendar } from "@/components/hse-planning-calendar";
import {
  SectionHeader,
  Chip,
  FilterBar,
  KpiTile,
  KpiRow,
  ChartCard,
  ReportCard,
  DataTable,
  ReportTabsList,
  ReportTab,
  IndicatorTile,
  MeterRow,
  StatusBadge,
  RiskMatrix,
  TargetTile,
  legendGrid,
} from "@/components/report-ui";
import { DashboardPdfButton } from "@/components/dashboard-pdf-button";
import { HseSafetyIndex } from "@/components/hse-safety-index";
import {
  getHseDashboard,
  listHseLocations,
  listHseProjects,
  type HseProject,
} from "@/lib/hse-ms-api";

const NUM = (n: number | string | null | undefined) =>
  n == null ? "—" : Math.round(Number(n)).toLocaleString("en-MY");

const MYR = (n: number) => `RM ${Math.round(n).toLocaleString("en-MY")}`;

/** The two chart heights the source report uses. */
const CH = 200;
const CH_LG = 255;

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** Band colours for the risk register, ordered least to most severe. */
const RISK_ACCENT: Record<string, AccentKey> = {
  Low: "green",
  Medium: "amber",
  High: "orange",
  Critical: "red",
};

/** Icons for the indicator grid, keyed to the server's category keys. */
const CATEGORY_ICON: Record<string, ReactNode> = {
  fac: <Heart className="w-4 h-4" />,
  mtc: <Activity className="w-4 h-4" />,
  lti: <Timer className="w-4 h-4" />,
  fatality: <AlertCircle className="w-4 h-4" />,
  nearMiss: <Eye className="w-4 h-4" />,
  fire: <Flame className="w-4 h-4" />,
  spill: <Droplets className="w-4 h-4" />,
  assetDamage: <Zap className="w-4 h-4" />,
  zeto: <Ban className="w-4 h-4" />,
  nonConformance: <FileText className="w-4 h-4" />,
  occupational: <Thermometer className="w-4 h-4" />,
  infringement: <Lock className="w-4 h-4" />,
};

/**
 * A category as a chart should print it.
 *
 * Several of these series come straight off enum columns — `full_time`,
 * `unsafe_act`, `near_miss`, and the bare `contract` and `freelance` that
 * have no underscore to give them away — and a stored value is not a label.
 * Rather than a lookup table per enum, which would have to be found and
 * extended every time a new value appears, this is the same first-letter rule
 * the legends apply, so a slice and the row naming it in the table view can
 * never disagree about what the category is called.
 *
 * A name someone wrote for people — a site, a free-text inspection type —
 * only ever gains a capital it almost always already had.
 */
function prettyLabel(value: string): string {
  return legendCaps(value);
}

function EmptyPlot({ children }: { children: ReactNode }) {
  return (
    <div className="h-full flex items-center justify-center text-center px-6">
      <p className="text-xs text-muted-foreground">{children}</p>
    </div>
  );
}

/**
 * The figure the ring is a breakdown of, written in the hole.
 *
 * A donut's hole is the one place a total can go without competing with the
 * slices, and without it the ring says only how the parts compare — never
 * how many there are.
 */
function DonutCenter({ viewBox, total, caption }: any) {
  const { cx, cy } = viewBox ?? {};
  if (cx == null || cy == null) return null;
  return (
    <g style={{ pointerEvents: "none" }}>
      <text
        x={cx}
        y={cy - 3}
        textAnchor="middle"
        dominantBaseline="central"
        style={{ fontSize: 17, fontWeight: 700, fill: "hsl(var(--foreground))" }}
      >
        {NUM(total)}
      </text>
      {caption && (
        <text
          x={cx}
          y={cy + 12}
          textAnchor="middle"
          dominantBaseline="central"
          style={{ fontSize: 8.5, fill: "hsl(var(--muted-foreground))" }}
        >
          {caption}
        </text>
      )}
    </g>
  );
}

/**
 * Donut, as the source report draws it: a hole wide enough that the ring reads
 * as a proportion rather than a pie, and a legend below — the slices carry
 * colour only, so the legend is what names them.
 */
function Donut({
  data,
  colors,
  format,
  showShare,
  centerCaption,
}: {
  data: { name: string; value: number }[];
  colors: readonly string[];
  format?: (v: number) => string;
  /**
   * Print each slice's share of the whole, and the count behind it, under its
   * legend entry. The ring shows proportion but never says how much, and a
   * donut of three similar slices is exactly where that matters — so the
   * numbers go where the slice is already named rather than crowding the
   * ring with labels.
   */
  showShare?: boolean;
  /**
   * Write the total in the hole. Summed from the slices rather than passed
   * in, so the middle can never disagree with the ring around it.
   */
  centerCaption?: string;
}) {
  const total = data.reduce((sum, d) => sum + (d.value ?? 0), 0);
  const shares = showShare && total > 0
    ? Object.fromEntries(
        data.map((d) => {
          const pct = (d.value / total) * 100;
          // Rounding a sliver to "0%" would read as nothing recorded, which
          // is a different fact from "recorded, but barely".
          const share = pct > 0 && pct < 1 ? "<1%" : `${Math.round(pct)}%`;
          // The share sizes the slice, the count is what it is sized from —
          // a percentage with no denominator in sight invites reading three
          // observations as a trend.
          return [d.name, `${share} · ${NUM(d.value)}`];
        }),
      )
    : undefined;
  return (
    <ResponsiveContainer>
      <PieChart>
        <Pie
          data={data}
          cx="50%"
          cy="44%"
          innerRadius="52%"
          outerRadius="78%"
          dataKey="value"
          paddingAngle={3}
        >
          {data.map((_, i) => (
            <Cell key={i} fill={colors[i % colors.length]} />
          ))}
          {centerCaption && (
            <Label
              position="center"
              content={<DonutCenter total={total} caption={centerCaption} />}
            />
          )}
        </Pie>
        <RTooltip
          contentStyle={tooltipStyle}
          formatter={(v: number) => (format ? format(v) : v)}
        />
        <Legend {...legendGrid(data.length, { round: true, shares, center: true })} />
      </PieChart>
    </ResponsiveContainer>
  );
}

/**
 * One horizontal bar cut into its parts — the same composition a donut shows,
 * read along a line instead of around a ring.
 *
 * Takes and gives exactly what `Donut` does, so a card can be switched
 * between the two without touching anything else. Recharts needs a stacked
 * bar's series as columns of a single row, which is what `row` below builds.
 */
function StackedShareBar({
  data,
  colors,
  format,
  showShare,
}: {
  data: { name: string; value: number }[];
  colors: readonly string[];
  format?: (v: number) => string;
  /** Print each part's share, and the count behind it, under its legend entry. */
  showShare?: boolean;
}) {
  const total = data.reduce((sum, d) => sum + (d.value ?? 0), 0);
  const shares = showShare && total > 0
    ? Object.fromEntries(
        data.map((d) => {
          const pct = (d.value / total) * 100;
          const share = pct > 0 && pct < 1 ? "<1%" : `${Math.round(pct)}%`;
          return [d.name, `${share} · ${NUM(d.value)}`];
        }),
      )
    : undefined;
  // Every series on one row, keyed by name — a stacked bar with a single
  // category is how Recharts draws a composition bar.
  const row = [Object.fromEntries(data.map((d) => [d.name, d.value]))];
  const last = data.length - 1;
  return (
    <ResponsiveContainer>
      <BarChart
        data={row}
        layout="vertical"
        margin={{ top: 4, right: 2, left: 2, bottom: 0 }}
      >
        <XAxis type="number" hide />
        <YAxis type="category" hide />
        <RTooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: "hsl(var(--muted))", opacity: 0.3 }}
          formatter={(v: number) => (format ? format(v) : v)}
        />
        <Legend {...legendGrid(data.length, { round: true, shares, spread: true })} />
        {data.map((d, i) => (
          <Bar
            key={d.name}
            dataKey={d.name}
            stackId="share"
            fill={colors[i % colors.length]}
            // Only the outer ends are rounded, so the segments read as one
            // bar rather than a row of separate pills.
            radius={
              data.length === 1
                ? 5
                : i === 0
                  ? [5, 0, 0, 5]
                  : i === last
                    ? [0, 5, 5, 0]
                    : 0
            }
            maxBarSize={34}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

type LocationSubRow = { name: string; sub: string | null; value: number };

/**
 * Fold site × sub-location rows into one entry per site, biggest first.
 *
 * A record that named only the site is not missing a sub-location, it has
 * none — so it gets a tile of its own rather than being dropped or folded
 * into whichever sub-location happens to come first.
 */
function groupLocationBoxes(rows: LocationSubRow[] | undefined) {
  const bySite = new Map<string, { name: string; total: number; children: { name: string; value: number }[] }>();
  for (const r of rows ?? []) {
    if ((r.value ?? 0) <= 0) continue;
    const site = bySite.get(r.name) ?? { name: r.name, total: 0, children: [] };
    site.total += r.value;
    site.children.push({ name: r.sub ?? "No sub-location", value: r.value });
    bySite.set(r.name, site);
  }
  const sites = [...bySite.values()].sort((a, b) => b.total - a.total);
  for (const site of sites) site.children.sort((a, b) => b.value - a.value);
  return {
    sites,
    // One ramp across the whole card, not one per site: a tile of 14 should
    // look the same wherever it sits.
    max: Math.max(0, ...sites.flatMap((x) => x.children.map((c) => c.value))),
  };
}

/**
 * A panel per site, its sub-locations as a treemap inside.
 *
 * Not one nested Recharts treemap: Recharts reserves no padding inside a
 * parent node, so a nested layout draws the children straight over the site's
 * own name. The panel gives the name a strip of its own, and its width is the
 * site's share of the total — the same thing an outer tile would have said.
 */
function LocationTreemap({
  boxes,
  soft,
  strong,
  unit,
}: {
  boxes: ReturnType<typeof groupLocationBoxes>;
  soft: string;
  strong: string;
  /** What one unit is, for the tooltip — "Observations", "Inspections". */
  unit: string;
}) {
  return (
    <div className="flex h-full gap-1.5">
      {boxes.sites.map((site) => (
        <div
          key={site.name}
          style={{ flexGrow: site.total, flexBasis: 0 }}
          className="min-w-0 flex flex-col rounded-md border border-card-border overflow-hidden"
        >
          <div className="flex items-baseline justify-between gap-1.5 px-1.5 py-1 bg-muted/40 border-b border-card-border">
            <span className="truncate text-[10px] font-semibold" title={site.name}>
              {site.name}
            </span>
            <span className="text-[10px] tabular-nums text-muted-foreground shrink-0">
              {NUM(site.total)}
            </span>
          </div>
          <div className="flex-1 min-h-0">
            <ResponsiveContainer>
              <Treemap
                data={site.children}
                dataKey="value"
                // Recharts animates a treemap by growing every tile from the
                // origin, which on a re-filter reads as the chart breaking
                // rather than updating.
                isAnimationActive={false}
                content={<TreemapTile max={boxes.max} soft={soft} strong={strong} />}
              >
                <RTooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: number) => [NUM(v), unit]}
                />
              </Treemap>
            </ResponsiveContainer>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The share of observations at which a single recurring gap stops being noise
 * and becomes the thing to fix. One in five is the line the HSE team drew.
 */
const RECURRING_ALERT_PCT = 20;

/** Straight sRGB mix of two #rrggbb colours, `t` from 0 (a) to 1 (b). */
function mixHex(a: string, b: string, t: number): string {
  const parse = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  const ch = (x: number, y: number) =>
    Math.round(x + (y - x) * t).toString(16).padStart(2, "0");
  return `#${ch(ar, br)}${ch(ag, bg)}${ch(ab, bb)}`;
}

/** Black or white, whichever is legible on `hex`. */
function readableOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  // Rec. 709 luma is close enough for picking one of two text colours, and
  // avoids carrying a full contrast implementation for one decision.
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luma > 0.55 ? "#0f172a" : "#f8fafc";
}

/**
 * One tile of the location treemap: area is the count, and so is the fill.
 *
 * The two channels are deliberately redundant. Area alone is hard to compare
 * once tiles stop being rectangles of similar shape, and a long thin tile and
 * a squat one of the same size do not read as equal — the colour ramp gives
 * the same ranking a second, order-preserving form.
 *
 * The label is dropped rather than shrunk when a tile is too small for it:
 * clipped text in a 20px box is noise, and the tooltip has the full figure.
 */
function TreemapTile(props: any) {
  const { x, y, width, height, name, value, soft, strong, max } = props;
  if (width <= 0 || height <= 0) return null;
  const t = max > 0 ? value / max : 0;
  // Floored so the smallest location is still a tile rather than the
  // background — a tint that faint reads as an empty cell.
  const fill = mixHex(soft, strong, 0.18 + 0.82 * t);
  const text = readableOn(fill);
  const showName = width > 56 && height > 28;
  const showValue = showName || (width > 30 && height > 17);
  // ~5.6px per character at 9.5px in the app's stack; enough to decide
  // whether a name fits, not to lay it out.
  const chars = Math.floor((width - 10) / 5.6);
  const label = String(name ?? "");
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={3}
        style={{ fill, stroke: "hsl(var(--card))", strokeWidth: 2 }}
      />
      {showName && (
        <text
          x={x + 6}
          y={y + 15}
          fill={text}
          fontSize={9.5}
          fontWeight={600}
          style={{ pointerEvents: "none" }}
        >
          {label.length > chars ? `${label.slice(0, Math.max(1, chars - 1))}…` : label}
        </text>
      )}
      {showValue && (
        <text
          x={x + 6}
          y={y + (showName ? 27 : 13)}
          fill={text}
          fontSize={showName ? 10 : 9}
          fontWeight={700}
          opacity={0.9}
          style={{ pointerEvents: "none" }}
        >
          {NUM(value)}
        </text>
      )}
    </g>
  );
}

/**
 * Ranked bars for "what keeps coming back", scaled as a share of every
 * observation in scope.
 *
 * Colour is the alarm: full red once a single entry accounts for more than
 * RECURRING_ALERT_PCT of observations, ramping down to a soft red below it,
 * so the row that needs acting on is found without reading a number. The ramp
 * runs pale-to-deep in light mode and dim-to-bright in dark, which is the
 * same message in each theme rather than the same hex.
 *
 * The axis runs to whichever is larger, the threshold or the top entry, so
 * the 20% line is always on the chart — a set of gaps that are all small
 * should look small, not be stretched to fill the card.
 */
function TopShareBars({
  rows,
  total,
  empty,
}: {
  rows: { name: string; value: number }[];
  /** Every observation in scope, including those with nothing recorded. */
  total: number;
  empty: string;
}) {
  const dark = useIsDark();
  const soft = dark ? "#7f1d1d" : "#fecaca";
  const strong = dark ? "#f87171" : "#b91c1c";

  if (rows.length === 0 || total <= 0) {
    return (
      <p className="text-xs text-muted-foreground py-10 text-center">{empty}</p>
    );
  }

  const pctOf = (v: number) => (v / total) * 100;
  const axisMax = Math.max(RECURRING_ALERT_PCT, ...rows.map((r) => pctOf(r.value)));

  return (
    <div className="flex flex-col gap-[7px]">
      {rows.map((r) => {
        const pct = pctOf(r.value);
        const over = pct > RECURRING_ALERT_PCT;
        const color = mixHex(soft, strong, Math.min(pct / RECURRING_ALERT_PCT, 1));
        return (
          <div key={r.name} className="flex items-center gap-2">
            <span
              className="text-[10px] w-[168px] shrink-0 truncate"
              title={r.name}
            >
              {r.name}
            </span>
            <span className="relative flex-1 h-3 rounded bg-muted overflow-hidden">
              <span
                className="block h-full rounded transition-[width] duration-700"
                style={{ width: `${(pct / axisMax) * 100}%`, background: color }}
              />
              {/* The threshold, drawn on the track rather than stated in a
                  caption — the bars are read against it, so it belongs where
                  they are. */}
              <span
                className="absolute inset-y-0 w-px bg-foreground/25"
                style={{ left: `${(RECURRING_ALERT_PCT / axisMax) * 100}%` }}
                aria-hidden
              />
            </span>
            <span
              className={cn(
                "text-[10px] tabular-nums shrink-0 text-right min-w-[62px]",
                over ? "font-semibold" : "text-muted-foreground",
              )}
              style={over ? { color: strong } : undefined}
            >
              {NUM(r.value)} · {pct < 1 && pct > 0 ? "<1" : Math.round(pct)}%
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Filled trend, matching the report's soft-gradient areas. */
function GradientArea({
  data,
  xKey,
  yKey,
  name,
  color,
  id,
  format,
}: {
  data: any[];
  xKey: string;
  yKey: string;
  name: string;
  color: string;
  id: string;
  format?: (v: number) => string;
}) {
  return (
    <ResponsiveContainer>
      <AreaChart data={data} margin={{ top: 8, right: 10, left: -12, bottom: 4 }}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={color} stopOpacity={0.28} />
            <stop offset="95%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid {...gridStyle} vertical={false} />
        <XAxis dataKey={xKey} tick={{ ...axisTick, fontSize: 9 }} />
        <YAxis
          tick={axisTick}
          tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
        />
        <RTooltip
          contentStyle={tooltipStyle}
          formatter={(v: number) => [format ? format(v) : v, name]}
        />
        <Area
          type="monotone"
          dataKey={yKey}
          name={name}
          stroke={color}
          fill={`url(#${id})`}
          strokeWidth={2}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export default function HseDashboardPage() {
  const palette = useChartPalette();
  const accents = useAccents();
  const isDark = useIsDark();

  // Each filter holds a list. Empty means "all", which is what the single
  // "all" sentinel used to mean — so an untouched dashboard is unchanged.
  const [years, setYears] = useState<string[]>([]);
  const [locationIds, setLocationIds] = useState<string[]>([]);
  const [projectIds, setProjectIds] = useState<string[]>([]);
  // True only while the PDF export needs every tab in the DOM at once —
  // see DashboardPdfButton and `.dashboard-print-prep` in index.css.
  const [pdfPreparing, setPdfPreparing] = useState(false);
  const filtersActive =
    years.length > 0 || locationIds.length > 0 || projectIds.length > 0;

  const resetFilters = () => {
    setYears([]);
    setLocationIds([]);
    setProjectIds([]);
  };

  const { data: locations = [] } = useQuery({
    queryKey: ["hse-locations"],
    queryFn: listHseLocations,
  });

  // Projects belong to a site, so the list only makes sense once one is
  // picked — matching the source report, where the project dropdown is
  // disabled until a location is chosen.
  // listHseProjects takes one site, so the project list is the union across
  // whichever sites are picked — a project still belongs to exactly one of
  // them, and offering only the first site's projects would hide the rest.
  const { data: projectLists = [] } = useQuery({
    queryKey: ["hse-projects", locationIds],
    queryFn: () =>
      Promise.all(locationIds.map((id) => listHseProjects(Number(id)))),
    enabled: locationIds.length > 0,
  });
  const projects = useMemo(() => {
    const seen = new Set<number>();
    const out: HseProject[] = [];
    for (const list of projectLists)
      for (const p of list ?? []) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        out.push(p);
      }
    return out;
  }, [projectLists]);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["hse-dashboard", years, locationIds, projectIds],
    queryFn: () =>
      getHseDashboard({
        year: years,
        locationId: locationIds,
        projectId: projectIds,
      }),
    placeholderData: keepPreviousData,
  });

  const manhourMonths = useMemo(() => {
    if (!data) return [];
    return data.manhours.byMonth.map((r) => ({
      label: `${MONTH_NAMES[r.month - 1] ?? r.month} ${String(r.year).slice(2)}`,
      manhours: Number(r.manhours),
    }));
  }, [data]);

  /**
   * The calendar month just gone, and what it recorded.
   *
   * Matched on the year/month pair the server already sends rather than on a
   * formatted label, so it cannot be thrown by a locale or a two-digit year.
   * The month is named on the tile either way — a dash under "Aug 2026" says
   * nothing was recorded for that month in the current scope, which is a
   * different statement from a tile that does not say which month it means.
   */
  const lastMonthManhours = useMemo(() => {
    const cursor = new Date();
    cursor.setDate(1);
    cursor.setMonth(cursor.getMonth() - 1);
    const year = cursor.getFullYear();
    const month = cursor.getMonth() + 1;
    const row = (data?.manhours.byMonth ?? []).find(
      (r) => r.year === year && r.month === month,
    );
    return {
      label: `${MONTH_NAMES[month - 1]} ${year}`,
      value: row ? Number(row.manhours) : null,
    };
  }, [data]);

  /**
   * The same months, one key per site, so the distribution can stack.
   *
   * Sites are ordered by their total across the whole period rather than
   * alphabetically, which puts the biggest contributor at the bottom of every
   * bar and keeps the stack readable as the months change. A site with no
   * hours in a given month gets 0 rather than being left undefined — Recharts
   * draws a gap for undefined, and a gap in a stack reads as missing data
   * rather than as none.
   */
  const manhourMonthsByLocation = useMemo(() => {
    if (!data) return { rows: [] as any[], sites: [] as string[] };
    const totals = new Map<string, number>();
    for (const r of data.manhours.byMonthLocation) {
      totals.set(r.location, (totals.get(r.location) ?? 0) + Number(r.manhours));
    }
    const sites = [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);

    const rows = new Map<string, any>();
    for (const r of data.manhours.byMonthLocation) {
      const key = `${r.year}-${String(r.month).padStart(2, "0")}`;
      let row = rows.get(key);
      if (!row) {
        row = {
          key,
          label: `${MONTH_NAMES[r.month - 1] ?? r.month} ${String(r.year).slice(2)}`,
        };
        for (const site of sites) row[site] = 0;
        rows.set(key, row);
      }
      row[r.location] = Number(r.manhours);
    }
    return {
      rows: [...rows.values()].sort((a, b) => a.key.localeCompare(b.key)),
      sites,
    };
  }, [data]);

  /** The same sites, one key per workforce type, for the stacked location bars. */
  const manhourLocationsByWorkforce = useMemo(() => {
    if (!data) return { rows: [] as any[], types: [] as string[] };
    const totals = new Map<string, number>();
    for (const r of data.manhours.byLocationWorkforce) {
      const label = prettyLabel(r.workforce);
      totals.set(label, (totals.get(label) ?? 0) + Number(r.manhours));
    }
    const types = [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);

    const rows = new Map<string, any>();
    for (const r of data.manhours.byLocationWorkforce) {
      let row = rows.get(r.name);
      if (!row) {
        row = { name: r.name, total: 0 };
        for (const t of types) row[t] = 0;
        rows.set(r.name, row);
      }
      const label = prettyLabel(r.workforce);
      row[label] += Number(r.manhours);
      row.total += Number(r.manhours);
    }
    // Biggest site at the top, matching the single-series chart this replaces.
    return {
      rows: [...rows.values()].sort((a, b) => b.total - a.total),
      types,
    };
  }, [data]);

  /**
   * Incidents as one line per year over a shared Jan–Dec axis, so a month can
   * be read against the same month last year. Every month is present even when
   * nothing happened in it: a year with three incidents is a line along the
   * bottom, not three disconnected points.
   */
  const incidentYearLines = useMemo(() => {
    if (!data)
      return {
        rows: [] as any[],
        years: [] as string[],
        totals: {} as Record<string, number>,
      };
    const years = [...new Set(data.incidents.byYearMonth.map((r) => r.year))]
      .sort((a, b) => a - b)
      .map(String);
    const rows = MONTH_NAMES.map((label, i) => {
      const row: any = { month: label };
      for (const y of years) row[y] = 0;
      for (const r of data.incidents.byYearMonth) {
        if (r.month === i + 1) row[String(r.year)] = r.value;
      }
      return row;
    });
    // Whether each year recorded anything at all, which is what decides the
    // colour of its line: red for a year with cases, green for a clean one.
    const totals = Object.fromEntries(
      years.map((y) => [y, rows.reduce((sum, r) => sum + (r[y] ?? 0), 0)]),
    ) as Record<string, number>;
    return { rows, years, totals };
  }, [data]);

  /** Running total across the same months, for the build-up curve. */
  const manhourCumulative = useMemo(() => {
    let running = 0;
    return manhourMonths.map((r) => {
      running += r.manhours;
      return { label: r.label, manhours: running };
    });
  }, [manhourMonths]);

  /** UAUC quarters pivoted into one row per quarter, one key per class. */
  /**
   * The location treemap's tiles, largest first — Recharts lays a treemap out
   * in the order it is given, so sorting here is what keeps the biggest tile
   * in the top-left corner where it is looked for.
   */
  const locationBoxes = useMemo(
    () => groupLocationBoxes(data?.uauc.byLocationSub),
    [data],
  );

  /**
   * Closed against still open. Derived from the same totals the KPI tiles
   * above it read, so the bar and the "Open Cases" tile cannot disagree.
   */
  const auditCaseStatus = useMemo(
    () => [
      { name: "Closed", value: data?.audit.totals?.closed_cases ?? 0 },
      { name: "Open", value: data?.audit.totals?.open_cases ?? 0 },
    ],
    [data],
  );

  /**
   * The four closure series on one time axis. Months come from the data, so a
   * month in which nothing at all happened is absent rather than drawn as a
   * run of zeroes — but a month present for one series shows 0 for the others,
   * which is a real reading and not a gap in the line.
   */
  const auditClosureFlow = useMemo(() => {
    const byMonth = new Map<string, any>();
    for (const r of data?.audit.closureFlow ?? []) {
      const row = byMonth.get(r.month) ?? {
        month: r.month,
        sort: r.sort_key,
        casesOpened: 0,
        casesClosed: 0,
        actionsOpened: 0,
        actionsClosed: 0,
      };
      row[r.series] = r.value;
      byMonth.set(r.month, row);
    }
    return [...byMonth.values()].sort((a, b) => String(a.sort).localeCompare(String(b.sort)));
  }, [data]);

  const auditLocationBoxes = useMemo(
    () => groupLocationBoxes(data?.audit.byLocationSub),
    [data],
  );

  /** Pale-to-deep in light mode, dim-to-bright in dark: intensity either way. */
  const locationRamp = isDark
    ? { soft: "#134e4a", strong: "#2dd4bf" }
    : { soft: "#99f6e4", strong: "#0f766e" };

  /**
   * Closed against still open. `open` is derived rather than queried — the
   * status column is only ever "open" or "closed", so anything not closed is
   * open, and deriving it means the donut and the Closed KPI tile above it
   * can never disagree.
   */
  const uaucStatus = useMemo(() => {
    const total = data?.uauc.totals?.total ?? 0;
    const closed = data?.uauc.totals?.closed ?? 0;
    return [
      { name: "Closed", value: closed },
      { name: "Open", value: Math.max(0, total - closed) },
    ];
  }, [data]);

  /**
   * The observation trend, read monthly. Same shape as `uaucQuarters` — the
   * server sends one row per month × classification and the page pivots it
   * into one column per class.
   */
  const uaucMonths = useMemo(() => {
    if (!data) return { rows: [] as any[], classes: [] as string[] };
    const classes = [...new Set(data.uauc.byMonthClass.map((r) => prettyLabel(r.name)))];
    const byMonth = new Map<string, any>();
    for (const r of data.uauc.byMonthClass) {
      const row = byMonth.get(r.month) ?? { month: r.month };
      row[prettyLabel(r.name)] = r.value;
      byMonth.set(r.month, row);
    }
    return { rows: [...byMonth.values()], classes };
  }, [data]);

  /** Leading activity by month, three real series on one stack. */
  const leadingMonths = useMemo(() => {
    if (!data) return [];
    const rows = new Map<string, any>();
    const put = (
      list: { month: string; sort_key?: string; value: number }[],
      key: string,
    ) => {
      for (const r of list) {
        const row = rows.get(r.month) ?? {
          month: r.month,
          sort: r.sort_key ?? "",
          uauc: 0, toolbox: 0, boc: 0, inspections: 0,
        };
        row[key] = r.value;
        // A month first seen from a series that carries no key still gets one
        // from the next series that does.
        if (!row.sort && r.sort_key) row.sort = r.sort_key;
        rows.set(r.month, row);
      }
    };
    put(data.uauc.byMonth, "uauc");
    put(data.toolbox.byMonth ?? [], "toolbox");
    put(data.boc.byMonth ?? [], "boc");
    put(data.audit.byMonth, "inspections");
    // Four series merged by insertion come out in whatever order the first
    // one happened to establish — a month only BOC recorded lands after
    // everything UAUC had, however early it is. Each source is sorted on the
    // server, so the fix is to sort the merge by the month the server sends
    // rather than by the "Mon YY" label, which no comparison can order.
    return [...rows.values()].sort((a, b) =>
      String(a.sort).localeCompare(String(b.sort)),
    );
  }, [data]);

  /** Years present in the data, so the filter never offers an empty year. */
  const yearOptions = useMemo(() => {
    const set = new Set<number>();
    data?.manhours.byYear.forEach((r) => set.add(r.year));
    data?.incidents.byYear.forEach((r) => set.add(r.year));
    return [...set].sort((a, b) => b - a);
  }, [data]);

  if (isLoading || !data) {
    return (
      <div className="p-6 max-w-[1700px] mx-auto">
        <p className="text-sm text-muted-foreground">Loading dashboard…</p>
      </div>
    );
  }

  const h = data.headline;
  /**
   * A series with its category names made printable. Applied to the handful
   * that come straight off enum columns; everything else already carries
   * names someone wrote, and prettyLabel leaves those alone anyway.
   */
  const labelled = <T extends { name: string }>(rows: T[]) =>
    rows.map((r) => ({ ...r, name: prettyLabel(r.name) }));

  const cat = (key: string) =>
    data.incidents.categories.find((c) => c.key === key)?.value ?? 0;
  const catLabel = (key: string) =>
    data.incidents.categories.find((c) => c.key === key)?.label ?? key;

  /**
   * Activity completion, all from real closure counts. The source report
   * showed six planned-versus-done bars against targets nothing stores; these
   * are the four ratios the tables actually support.
   */
  const activityMeters = [
    { label: "Inspections closed", done: data.audit.totals?.closed_cases ?? 0, total: data.audit.totals?.total ?? 0 },
    { label: "UAUC closed", done: data.uauc.totals?.closed ?? 0, total: data.uauc.totals?.total ?? 0 },
    { label: "Action items closed", done: (data.actions?.total ?? 0) - (data.actions?.open ?? 0), total: data.actions?.total ?? 0 },
    { label: "Incidents closed", done: h.totalIncidents - h.openIncidents, total: h.totalIncidents },
  ];

  /**
   * What the Safety Index table is counting, in words. The filter bar is
   * dropped from the PDF (there is nothing to filter on paper), so without
   * this a printed table of "2 LTIs" would not say for which year or site.
   */
  // Names every selected value rather than a count, so the printed caption
  // says what was actually included instead of "3 locations".
  const namesOf = (
    ids: string[],
    rows: { id: number; name: string }[],
    fallback: string,
  ) =>
    ids
      .map((id) => rows.find((r) => String(r.id) === id)?.name ?? fallback)
      .join(", ");

  const indexScope = [
    years.length === 0 ? "all years" : years.join(", "),
    locationIds.length === 0
      ? "all locations"
      : namesOf(locationIds, locations, "one location"),
    projectIds.length === 0
      ? null
      : namesOf(projectIds, projects, "one project"),
  ]
    .filter(Boolean)
    .join(" · ");

  const safeDaysCaption =
    data.safety.basis === "last-recordable"
      ? `Since ${data.safety.since}`
      : data.safety.basis === "first-record"
        ? "No recordable case on record"
        : "No records yet";

  return (
    <div
      className={`p-6 space-y-5 max-w-[1700px] mx-auto hse-dashboard-print-area${
        pdfPreparing ? " dashboard-print-prep" : ""
      }`}
    >
      <div className="flex items-center gap-2.5 flex-wrap">
        <HardHat className="w-5 h-5 text-primary" />
        <h1 className="font-display text-[22px] font-bold uppercase tracking-[0.16em] leading-none">
          HSE MS Dashboard
        </h1>
        <Badge variant="outline" className="text-[10px]">
          Live data
        </Badge>
        {isFetching && (
          <span className="text-[10px] text-muted-foreground">Updating…</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <span className="text-[11px] font-semibold text-primary bg-primary/10 border border-primary/20 rounded-md px-3 py-1.5">
            {new Date().toLocaleDateString("en-MY", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </span>
          <DashboardPdfButton
            kind="hse-dashboard"
            fileName={`HSE MS Dashboard ${new Date().toISOString().slice(0, 10)}`}
            onPrepare={setPdfPreparing}
          />
        </div>
      </div>

      {/* Left out of the export: a year/location/project dropdown is how the
          reader narrows the dashboard on screen, and on paper it is a control
          nobody can operate. The scope each figure was filtered to still
          reaches the export through the Safety Index's own scope caption.
          See `.dashboard-export-hide` in index.css. */}
      <div className="dashboard-export-hide">
        <FilterBar active={filtersActive} onReset={resetFilters}>
          <MultiSelectFilter
            label="Year"
            selected={years}
            onChange={setYears}
            options={yearOptions.map((y) => ({
              value: String(y),
              label: String(y),
            }))}
          />
          <MultiSelectFilter
            label="Location"
            selected={locationIds}
            onChange={(next: string[]) => {
              setLocationIds(next);
              // A project belongs to one site, so a project whose site is no
              // longer picked is dropped rather than left applying silently.
              // Clearing the location filter leaves them alone: "all
              // locations" pools every project, so all of them stay valid.
              if (next.length > 0) {
                const kept = new Set(next);
                setProjectIds((prev) =>
                  prev.filter((id) => {
                    const p = projects.find((x) => String(x.id) === id);
                    return p ? kept.has(String(p.locationId)) : false;
                  }),
                );
              }
            }}
            options={locations.map((l) => ({
              value: String(l.id),
              label: l.name,
            }))}
          />
          <MultiSelectFilter
            label="Project"
            selected={projectIds}
            onChange={setProjectIds}
            options={projects.map((p) => ({
              value: String(p.id),
              label: p.name,
            }))}
          />
        </FilterBar>

        {/* Goes with the bar above rather than surviving it — a note about
            which filter did nothing is unreadable beside no filters at all. */}
        {data.filters?.active && data.filters.unfiltered.length > 0 && (
          <p className="text-[11px] text-muted-foreground mt-2">
            Not applied: {data.filters.unfiltered.join(", ")}.
          </p>
        )}
      </div>

      <Tabs defaultValue="overview">
        <ReportTabsList>
          <ReportTab value="overview" icon={<Activity className="w-3.5 h-3.5" />}>
            Overview
          </ReportTab>
          <ReportTab value="indicators" icon={<Shield className="w-3.5 h-3.5" />}>
            General Indicator
          </ReportTab>
          <ReportTab value="manhour" icon={<Clock className="w-3.5 h-3.5" />}>
            Safe Manhour
          </ReportTab>
          <ReportTab value="uauc" icon={<Eye className="w-3.5 h-3.5" />}>
            UAUC
          </ReportTab>
          <ReportTab value="audit" icon={<ClipboardCheck className="w-3.5 h-3.5" />}>
            Audit &amp; Inspection
          </ReportTab>
          <ReportTab value="incidents" icon={<AlertTriangle className="w-3.5 h-3.5" />}>
            Incidents
          </ReportTab>
          <ReportTab value="kpi" icon={<TrendingUp className="w-3.5 h-3.5" />}>
            Leading &amp; Lagging
          </ReportTab>
          <ReportTab value="risk" icon={<Target className="w-3.5 h-3.5" />}>
            Risk
          </ReportTab>
          <ReportTab value="ppe" icon={<Package className="w-3.5 h-3.5" />}>
            PPE
          </ReportTab>
          <ReportTab value="entry" icon={<UserCheck className="w-3.5 h-3.5" />}>
            Plant Entry
          </ReportTab>
        </ReportTabsList>

        {/* ── Overview ────────────────────────────────────────────────── */}
        <TabsContent value="overview"
          forceMount={pdfPreparing || undefined} className="mt-5">
          <SectionHeader>Dashboard Overview</SectionHeader>

          {/*
            Two columns: headline tiles, chips and trend charts read across the
            page, with the Safety Index and the activity closure meters beside
            them on the right as a standing reference. Below xl the two stack,
            the reference column last — it is the slower-moving half.

            The two trends sit below both, outside the grid — what was done
            against what happened, side by side. Neither belongs in a 320px
            column: twelve months of stacked activity, and a legend of years,
            both need half the page rather than a quarter of it.
          */}
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-3.5">
            <div>
              <KpiRow cols={4}>
              <KpiTile
                label="Safe Days"
                value={data.safety.safeDays ?? "—"}
                sub={safeDaysCaption}
                accent="green"
                icon={<Shield className="w-3.5 h-3.5" />}
              />
              <KpiTile
                label="Total Safe Hours"
                value={NUM(h.cumulativeManhours)}
                sub={
                  h.cumulativeSince
                    ? `Cumulative since ${h.cumulativeSince}`
                    : "Cumulative, all sites"
                }
                accent="teal"
                icon={<Clock className="w-3.5 h-3.5" />}
              />
              <KpiTile
                label="Active Locations"
                value={h.activeLocations}
                sub="Sites with manhours logged"
                accent="blue"
                icon={<MapPin className="w-3.5 h-3.5" />}
              />
              <KpiTile
                label="UAUC Submissions"
                value={NUM(h.uauc)}
                sub="Observations logged"
                accent="purple"
                icon={<ClipboardCheck className="w-3.5 h-3.5" />}
              />
            </KpiRow>

            {/* Centred, not flush left: the row sits under a four-up KPI grid
                whose tiles set the rhythm above it, and five chips of unequal
                width hanging off the left edge read as a ragged afterthought
                rather than a band of their own. */}
            <div className="flex gap-2.5 flex-wrap justify-center mt-4">
              <Chip label="Open incidents" value={h.openIncidents} accent="orange" />
              <Chip label="Open action items" value={data.actions?.open ?? 0} accent="amber" />
              <Chip label="Overdue actions" value={data.actions?.overdue ?? 0} accent="red" />
              <Chip label="Toolbox meetings" value={data.toolbox?.total ?? 0} accent="teal" />
              <Chip label="BOC observations" value={data.boc?.total ?? 0} accent="blue" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 mt-3.5">
              <ChartCard
                title="Manhour Trend"
                height={CH}
                table={
                  <DataTable
                    cols={["Month", "Manhours"]}
                    rows={manhourMonths.map((r) => [r.label, NUM(r.manhours)])}
                  />
                }
              >
                {manhourMonths.length === 0 ? (
                  <EmptyPlot>
                    No manhours recorded yet — this fills in from the Safe Manhours
                    page.
                  </EmptyPlot>
                ) : (
                  <GradientArea
                    id="ov-mh"
                    data={manhourMonths}
                    xKey="label"
                    yKey="manhours"
                    name="Manhours"
                    color={palette[0]}
                    format={(v) => `${NUM(v)} hrs`}
                  />
                )}
              </ChartCard>

              <HsePlanningCalendar height={CH} />

              <ChartCard
                title="UAUC Classification"
                height={CH}
                table={
                  <DataTable
                    cols={["Classification", "Count"]}
                    rows={data.uauc.byClassification.map((r) => [prettyLabel(r.name), r.value])}
                  />
                }
              >
                {data.uauc.byClassification.length === 0 ? (
                  <EmptyPlot>No UAUC observations recorded yet.</EmptyPlot>
                ) : (
                  <Donut
                    data={labelled(data.uauc.byClassification)}
                    colors={palette}
                    showShare
                    centerCaption="Observations"
                  />
                )}
              </ChartCard>
              </div>
            </div>

            {/*
              The right-hand column is the standing reference: the slower-moving
              Safety Index, and under it the four closure meters at the same
              320px width.

              The closure card takes whatever height is left rather than its
              own content height, so the column ends level with the chart row
              beside it instead of stopping short of it. Its meters spread
              into that height rather than bunching at the top, which is what
              keeps a taller card from reading as a half-empty one.
            */}
            <div className="flex flex-col gap-3.5 min-h-0">
              <ReportCard title="HSE Safety Index Indicator" className="shrink-0">
                <HseSafetyIndex
                  index={data.incidents.safetyIndex}
                  scope={indexScope}
                />
              </ReportCard>

              <ReportCard
                title="HSE Activity Closure"
                className="flex-1 min-h-0 flex flex-col"
                bodyClassName="flex-1 min-h-0 flex flex-col justify-between gap-2.5 pb-0.5"
              >
                {activityMeters.map((m) => (
                  <MeterRow key={m.label} label={m.label} done={m.done} total={m.total} />
                ))}
              </ReportCard>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Leading KPI Trend"
              subtitle="What was done to prevent harm, by month."
              height={CH}
              table={
                <DataTable
                  cols={["Month", "Toolbox", "BOC", "Inspections"]}
                  rows={leadingMonths.map((r) => [
                    r.month, r.toolbox ?? 0, r.boc ?? 0, r.inspections ?? 0,
                  ])}
                />
              }
            >
              {leadingMonths.length === 0 ? (
                <EmptyPlot>No dated leading-indicator activity yet.</EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart data={leadingMonths} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Legend {...legendGrid(3, { center: true })} />
                    {/* No UAUC series here. The Overview already gives UAUC a
                        card of its own, and at this scale it is large enough
                        to flatten the three activities stacked beside it —
                        the Leading & Lagging tab keeps the full four. */}
                    <Bar dataKey="toolbox" name="Toolbox" stackId="a" fill={palette[2]} maxBarSize={28} />
                    <Bar dataKey="boc" name="BOC" stackId="a" fill={palette[4]} maxBarSize={28} />
                    <Bar dataKey="inspections" name="Inspections" stackId="a" fill={palette[3]} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Recorded Incidents by Month"
              height={CH}
              table={
                <DataTable
                  cols={["Month", ...incidentYearLines.years]}
                  rows={incidentYearLines.rows.map((r) => [
                    r.month,
                    ...incidentYearLines.years.map((y) => r[y] ?? 0),
                  ])}
                />
              }
            >
              {incidentYearLines.years.length === 0 ? (
                <EmptyPlot>
                  No dated incidents yet — the trend needs an incident date on
                  each record.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <LineChart
                    data={incidentYearLines.rows}
                    margin={{ top: 14, right: 16, left: -18, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} />
                    <Legend {...legendGrid(incidentYearLines.years.length, { center: true })} />
                    {incidentYearLines.years.map((y) => {
                      // Red the moment a year has a case, green while it has
                      // none — the same test at two grains: the line for the
                      // year, each dot for its month.
                      const clean = (incidentYearLines.totals[y] ?? 0) === 0;
                      const stroke = clean ? accents.green : accents.red;
                      return (
                        <Line
                          key={y}
                          type="monotone"
                          dataKey={y}
                          name={y}
                          stroke={stroke}
                          strokeWidth={2}
                          dot={(props: any) => (
                            <circle
                              key={`${y}-${props.index}`}
                              cx={props.cx}
                              cy={props.cy}
                              r={2.5}
                              fill={
                                (props.payload?.[y] ?? 0) > 0
                                  ? accents.red
                                  : accents.green
                              }
                              stroke="none"
                            />
                          )}
                          activeDot={{ r: 4, stroke }}
                        />
                      );
                    })}
                  </LineChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── HSE General Indicator ───────────────────────────────────── */}
        <TabsContent value="indicators"
          forceMount={pdfPreparing || undefined} className="mt-5">
          <SectionHeader>HSE General Indicator</SectionHeader>

          <p className="font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground mb-2.5">
            Safety and Incident Cases
          </p>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {["fac", "mtc", "lti", "fatality"].map((key) => (
              <IndicatorTile
                key={key}
                label={catLabel(key)}
                value={cat(key)}
                icon={CATEGORY_ICON[key]}
                alertAccent={key === "fac" || key === "mtc" ? "amber" : "red"}
              />
            ))}
            <IndicatorTile
              label="Total Recordable Case Freq."
              value={h.trcf ?? "—"}
              trigger={h.trcf ?? 0}
              icon={<BarChart2 className="w-4 h-4" />}
            />
            <IndicatorTile
              label="Recordable Cases"
              value={h.recordableCases}
              icon={<AlertTriangle className="w-4 h-4" />}
            />
          </div>

          <p className="font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground mt-5 mb-2.5">
            Process and Asset Incidents
          </p>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
            {["fire", "spill", "assetDamage"].map((key) => (
              <IndicatorTile
                key={key}
                label={catLabel(key)}
                value={cat(key)}
                icon={CATEGORY_ICON[key]}
                alertAccent={key === "assetDamage" ? "amber" : "red"}
              />
            ))}
            <IndicatorTile
              label="Stop Work Exercised"
              value={data.uauc.totals?.stop_work ?? 0}
              icon={<Ban className="w-4 h-4" />}
              alertAccent="amber"
            />
          </div>

          <p className="font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground mt-5 mb-2.5">
            Compliance and Behavioural
          </p>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
            {["zeto", "nonConformance", "occupational", "infringement", "nearMiss"].map(
              (key) => (
                <IndicatorTile
                  key={key}
                  label={catLabel(key)}
                  value={cat(key)}
                  icon={CATEGORY_ICON[key]}
                  alertAccent={key === "nearMiss" || key === "infringement" ? "amber" : "red"}
                />
              ),
            )}
          </div>

          <div className="mt-5">
            <ReportCard
              title={`Recorded Cases${years.length > 0 ? ` — ${years.join(", ")}` : ""}`}
              bodyClassName="overflow-auto max-h-[460px] -mx-4 px-4"
            >
              <DataTable
                cols={["Reference", "Date", "Location", "Type", "Severity", "Status", "Investigator"]}
                rows={data.incidents.register.map((r) => [
                  r.reference_no ?? `#${r.id}`,
                  r.incident_date,
                  r.location_label,
                  r.incident_type,
                  <StatusBadge key="sev" status={r.severity} />,
                  <StatusBadge key="st" status={r.status} />,
                  r.investigator ?? "—",
                ])}
                empty="No incidents recorded for this selection."
              />
            </ReportCard>
          </div>
        </TabsContent>

        {/* ── Safe Manhour ────────────────────────────────────────────── */}
        <TabsContent value="manhour"
          forceMount={pdfPreparing || undefined} className="mt-5">
          <SectionHeader>Safe Manhour</SectionHeader>

          <KpiRow cols={4}>
            <KpiTile
              label="Cumulative Manhours"
              value={NUM(h.cumulativeManhours)}
              sub="All sites, all years"
              accent="green"
              icon={<TrendingUp className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Last Month Manhours"
              value={lastMonthManhours.value === null ? "—" : NUM(lastMonthManhours.value)}
              sub={lastMonthManhours.label}
              accent="teal"
              icon={<Clock className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Active Locations"
              value={h.activeLocations}
              sub="With manhours in period"
              accent="blue"
              icon={<MapPin className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Workforce Types"
              value={data.manhours.byWorkforce.length}
              sub="Contributing to the total"
              accent="purple"
              icon={<Users className="w-3.5 h-3.5" />}
            />
          </KpiRow>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 mt-3.5">
            <ChartCard
              title="Monthly Manhour Distribution by Location"
              height={CH_LG}
              className="lg:col-span-2"
              table={
                <DataTable
                  cols={["Month", ...manhourMonthsByLocation.sites, "Total"]}
                  rows={manhourMonthsByLocation.rows.map((r) => [
                    r.label,
                    ...manhourMonthsByLocation.sites.map((sName) => NUM(r[sName] ?? 0)),
                    NUM(
                      manhourMonthsByLocation.sites.reduce(
                        (t, sName) => t + (r[sName] ?? 0),
                        0,
                      ),
                    ),
                  ])}
                />
              }
            >
              {manhourMonthsByLocation.rows.length === 0 ? (
                <EmptyPlot>No manhours recorded for this selection.</EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart data={manhourMonthsByLocation.rows} margin={{ top: 14, right: 8, left: -8, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="label" tick={{ ...axisTick, fontSize: 9 }} interval={Math.max(0, Math.floor(manhourMonthsByLocation.rows.length / 12))} />
                    <YAxis tick={axisTick} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                    <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => `${NUM(v)} hrs`} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Legend {...legendGrid(manhourMonthsByLocation.sites.length, { center: true })} />
                    {manhourMonthsByLocation.sites.map((sName, i) => (
                      <Bar
                        key={sName}
                        dataKey={sName}
                        name={sName}
                        stackId="mh"
                        fill={palette[i % palette.length]}
                        maxBarSize={34}
                        // Only the topmost segment gets the rounded cap, and
                        // which one that is changes per bar — so none of them
                        // do, and the stack reads as one column.
                        radius={0}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Manhours by Workforce Type"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Workforce", "Manhours"]}
                  rows={data.manhours.byWorkforce.map((r) => [prettyLabel(r.name), NUM(r.manhours)])}
                />
              }
            >
              {data.manhours.byWorkforce.length === 0 ? (
                <EmptyPlot>No manhours recorded for this selection.</EmptyPlot>
              ) : (
                <Donut
                  data={data.manhours.byWorkforce.map((r) => ({
                    name: prettyLabel(r.name),
                    value: Number(r.manhours),
                  }))}
                  colors={palette}
                  format={(v) => `${NUM(v)} hrs`}
                />
              )}
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Cumulative Manhour Build-up"
              height={CH}
              table={
                <DataTable
                  cols={["Month", "Cumulative"]}
                  rows={manhourCumulative.map((r) => [r.label, NUM(r.manhours)])}
                />
              }
            >
              {manhourCumulative.length === 0 ? (
                <EmptyPlot>No manhours recorded for this selection.</EmptyPlot>
              ) : (
                <GradientArea
                  id="mh-cumul"
                  data={manhourCumulative}
                  xKey="label"
                  yKey="manhours"
                  name="Cumulative"
                  color={accents.green}
                  format={(v) => `${NUM(v)} hrs`}
                />
              )}
            </ChartCard>

            <ChartCard
              title="Manhours by Location and Manpower Type"
              height={CH}
              table={
                <DataTable
                  cols={["Location", ...manhourLocationsByWorkforce.types, "Total"]}
                  rows={manhourLocationsByWorkforce.rows.map((r) => [
                    r.name,
                    ...manhourLocationsByWorkforce.types.map((t) => NUM(r[t] ?? 0)),
                    NUM(r.total),
                  ])}
                />
              }
            >
              {manhourLocationsByWorkforce.rows.length === 0 ? (
                <EmptyPlot>No manhours recorded for this selection.</EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart
                    data={manhourLocationsByWorkforce.rows}
                    layout="vertical"
                    margin={{ top: 4, right: 34, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} horizontal={false} />
                    <XAxis type="number" tick={axisTick} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                    <YAxis type="category" dataKey="name" tick={{ ...axisTick, fontSize: 9 }} width={90} />
                    <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => `${NUM(v)} hrs`} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Legend {...legendGrid(manhourLocationsByWorkforce.types.length, { center: true })} />
                    {manhourLocationsByWorkforce.types.map((t, i) => (
                      <Bar
                        key={t}
                        dataKey={t}
                        name={t}
                        stackId="loc"
                        fill={palette[i % palette.length]}
                        maxBarSize={18}
                        radius={0}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── UAUC ────────────────────────────────────────────────────── */}
        <TabsContent value="uauc"
          forceMount={pdfPreparing || undefined} className="mt-5">
          <SectionHeader>UAUC Summary</SectionHeader>

          <KpiRow cols={4}>
            <KpiTile
              label="Total Submissions"
              value={NUM(data.uauc.totals?.total)}
              sub="All observations logged"
              accent="teal"
              icon={<ClipboardCheck className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Closed"
              value={NUM(data.uauc.totals?.closed)}
              sub={
                data.uauc.totals?.total
                  ? `${Math.round((data.uauc.totals.closed / data.uauc.totals.total) * 100)}% of total`
                  : "None raised"
              }
              accent="green"
              icon={<CheckCircle className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Stop Work"
              value={NUM(data.uauc.totals?.stop_work)}
              sub="Authority exercised"
              accent="red"
              icon={<Ban className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Classifications"
              value={data.uauc.byClassification.length}
              sub="Distinct categories used"
              accent="purple"
              icon={<Eye className="w-3.5 h-3.5" />}
            />
          </KpiRow>

          {/* One quarter to the pair, three to the treemap: a composition bar
              needs only enough width to read its legend, while a treemap is
              all area — every pixel it gains goes into telling its smaller
              tiles apart. */}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)] gap-3.5 mt-3.5 items-stretch">
            {/*
              Two readings of the same observations — what they were, and
              whether they were dealt with. Neither needs a card of its own
              height: stacked in one column they come to the height of the
              location chart beside them, half each. `height="fill"` is what
              splits them evenly — the grid decides, so the pair stays level
              with its neighbour if CH ever changes.
            */}
            <div className="grid grid-rows-2 gap-3.5 min-h-0">
              <ChartCard
                title="Classification Breakdown"
                height="fill"
                table={
                  <DataTable
                    cols={["Classification", "Count"]}
                    rows={data.uauc.byClassification.map((r) => [prettyLabel(r.name), r.value])}
                  />
                }
              >
                {data.uauc.byClassification.length === 0 ? (
                  <EmptyPlot>No UAUC observations recorded yet.</EmptyPlot>
                ) : (
                  <StackedShareBar
                    data={labelled(data.uauc.byClassification)}
                    colors={palette}
                    showShare
                  />
                )}
              </ChartCard>

              <ChartCard
                title="Observation Status"
                height="fill"
                table={
                  <DataTable
                    cols={["Status", "Observations"]}
                    rows={uaucStatus.map((r) => [r.name, r.value])}
                  />
                }
              >
                {(data.uauc.totals?.total ?? 0) === 0 ? (
                  <EmptyPlot>No UAUC observations recorded yet.</EmptyPlot>
                ) : (
                  <StackedShareBar
                    data={uaucStatus}
                    colors={[accents.green, accents.amber]}
                    showShare
                  />
                )}
              </ChartCard>
            </div>

            <ChartCard
              title="Volume by Location"
              subtitle="One box per site, its sub-locations inside."
              height={CH}
              table={
                <DataTable
                  cols={["Location", "Sub location", "Count"]}
                  rows={locationBoxes.sites.flatMap((site) =>
                    site.children.map((c) => [site.name, c.name, c.value]),
                  )}
                />
              }
            >
              {locationBoxes.sites.length === 0 ? (
                <EmptyPlot>No UAUC observations recorded yet.</EmptyPlot>
              ) : (
                <LocationTreemap
                  boxes={locationBoxes}
                  soft={locationRamp.soft}
                  strong={locationRamp.strong}
                  unit="Observations"
                />
              )}
            </ChartCard>
          </div>

          {/*
            What keeps coming back, and when. The two ranked lists stack on
            the left, each only as tall as the entries it actually has —
            nothing pads them out to match a neighbour — and the trend takes
            the full height of the pair beside them.
          */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <div className="flex flex-col gap-3.5">
              <ReportCard title="Top Recurring Gaps">
                <TopShareBars
                  rows={data.uauc.topGaps ?? []}
                  total={data.uauc.totals?.total ?? 0}
                  empty="No gaps recorded yet — the chart fills in from the Gaps field on each UAUC report."
                />
              </ReportCard>

              <ReportCard title="Top Case Specifics">
                <TopShareBars
                  rows={data.uauc.topCaseSpecifics ?? []}
                  total={data.uauc.totals?.total ?? 0}
                  empty="No case specifics recorded yet — the chart fills in from the Case Specific field on each UAUC report."
                />
              </ReportCard>
            </div>

            <ChartCard
              title="Observation Trend — Monthly"
              height="fill"
              className="min-h-[276px]"
              table={
                <DataTable
                  cols={["Month", ...uaucMonths.classes]}
                  rows={uaucMonths.rows.map((r) => [
                    r.month,
                    ...uaucMonths.classes.map((c) => r[c] ?? 0),
                  ])}
                />
              }
            >
              {uaucMonths.rows.length === 0 ? (
                <EmptyPlot>
                  No dated UAUC observations yet — the trend needs an observation
                  date on each record.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <AreaChart data={uaucMonths.rows} margin={{ top: 8, right: 10, left: -18, bottom: 4 }}>
                    <defs>
                      {uaucMonths.classes.map((c, i) => (
                        <linearGradient key={c} id={`uq-${i}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={palette[i % palette.length]} stopOpacity={0.22} />
                          <stop offset="95%" stopColor={palette[i % palette.length]} stopOpacity={0} />
                        </linearGradient>
                      ))}
                    </defs>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} />
                    <Legend {...legendGrid(uaucMonths.classes.length, { center: true })} />
                    {uaucMonths.classes.map((c, i) => (
                      <Area
                        key={c}
                        type="monotone"
                        dataKey={c}
                        name={c}
                        stroke={palette[i % palette.length]}
                        fill={`url(#uq-${i})`}
                        strokeWidth={2}
                      />
                    ))}
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── Audit ───────────────────────────────────────────────────── */}
        <TabsContent value="audit"
          forceMount={pdfPreparing || undefined} className="mt-5">
          <SectionHeader>Audit and Inspection</SectionHeader>

          <KpiRow cols={5}>
            <KpiTile
              label="Total Inspections"
              value={NUM(data.audit.totals?.total)}
              sub="Period total"
              accent="teal"
              icon={<ClipboardCheck className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Cases Closed"
              value={NUM(data.audit.totals?.closed_cases)}
              sub={h.auditClosure != null ? `${h.auditClosure}% closure rate` : "Nothing to close"}
              accent="green"
              icon={<CheckCircle className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Findings"
              value={NUM(data.audit.totals?.findings)}
              sub="Recorded on inspections"
              accent="amber"
              icon={<AlertCircle className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Open Cases"
              value={NUM(data.audit.totals?.open_cases)}
              sub="Awaiting closure"
              accent="orange"
              icon={<Timer className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Failed"
              value={NUM(data.audit.totals?.failed)}
              sub={`${NUM(data.audit.totals?.passed)} passed`}
              accent="red"
              icon={<BarChart2 className="w-3.5 h-3.5" />}
            />
          </KpiRow>

          {/*
            The same shape as the UAUC tab: two compositions stacked in a
            narrow column, the location breakdown given the width, because a
            composition bar needs only enough room to read its legend while a
            treemap is all area.
          */}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)] gap-3.5 mt-3.5 items-stretch">
            <div className="grid grid-rows-2 gap-3.5 min-h-0">
              <ChartCard
                title="Case Status"
                height="fill"
                table={
                  <DataTable
                    cols={["Status", "Cases"]}
                    rows={auditCaseStatus.map((r) => [r.name, r.value])}
                  />
                }
              >
                {auditCaseStatus.every((r) => r.value === 0) ? (
                  <EmptyPlot>
                    No cases raised — a case exists only where an inspection
                    failed.
                  </EmptyPlot>
                ) : (
                  <StackedShareBar
                    data={auditCaseStatus}
                    colors={[accents.green, accents.red]}
                    showShare
                  />
                )}
              </ChartCard>

              <ChartCard
                title="Type of Inspection"
                height="fill"
                table={
                  <DataTable
                    cols={["Inspection type", "Count"]}
                    rows={(data.audit.byInspectionType ?? []).map((r) => [r.name, r.value])}
                  />
                }
              >
                {(data.audit.byInspectionType ?? []).length === 0 ? (
                  <EmptyPlot>No inspections recorded for this selection.</EmptyPlot>
                ) : (
                  <StackedShareBar
                    data={data.audit.byInspectionType}
                    colors={palette}
                    showShare
                  />
                )}
              </ChartCard>
            </div>

            <ChartCard
              title="Inspections by Location"
              subtitle="One box per site, its sub-locations inside."
              height={CH}
              table={
                <DataTable
                  cols={["Location", "Sub location", "Count"]}
                  rows={auditLocationBoxes.sites.flatMap((site) =>
                    site.children.map((c) => [site.name, c.name, c.value]),
                  )}
                />
              }
            >
              {auditLocationBoxes.sites.length === 0 ? (
                <EmptyPlot>No inspections recorded for this selection.</EmptyPlot>
              ) : (
                <LocationTreemap
                  boxes={auditLocationBoxes}
                  soft={locationRamp.soft}
                  strong={locationRamp.strong}
                  unit="Inspections"
                />
              )}
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            {/*
              Raised against settled, over time. Colour says which thing it is
              — a case or an action item — and the dash says which half of its
              life it is: opened dashed, closed solid. Two channels rather than
              four colours, so a pair can be read against each other at a
              glance and a line pulling away from its partner is the backlog
              growing.
            */}
            <ChartCard
              title="Closure Progress"
              subtitle="Raised against settled, by month."
              height={CH}
              table={
                <DataTable
                  cols={["Month", "Cases opened", "Cases closed", "Actions opened", "Actions closed"]}
                  rows={auditClosureFlow.map((r) => [
                    r.month, r.casesOpened, r.casesClosed, r.actionsOpened, r.actionsClosed,
                  ])}
                />
              }
            >
              {auditClosureFlow.length === 0 ? (
                <EmptyPlot>
                  Nothing raised or closed yet — this fills in from failed
                  inspections and open action items.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <LineChart data={auditClosureFlow} margin={{ top: 14, right: 16, left: -18, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} />
                    <Legend {...legendGrid(4, { center: true })} />
                    {(
                      [
                        ["casesOpened", "Cases opened", palette[0], "4 3"],
                        ["casesClosed", "Cases closed", palette[0], undefined],
                        ["actionsOpened", "Actions opened", palette[3], "4 3"],
                        ["actionsClosed", "Actions closed", palette[3], undefined],
                      ] as const
                    ).map(([key, label, color, dash]) => (
                      <Line
                        key={key}
                        type="monotone"
                        dataKey={key}
                        name={label}
                        stroke={color}
                        strokeDasharray={dash}
                        strokeWidth={2}
                        dot={{ r: 2.5 }}
                        activeDot={{ r: 4 }}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Inspections by Month"
              height={CH}
              table={
                <DataTable
                  cols={["Month", "Total", "Failed"]}
                  rows={data.audit.byMonth.map((r) => [r.month, r.value, r.failed])}
                />
              }
            >
              {data.audit.byMonth.length === 0 ? (
                <EmptyPlot>No inspections recorded for this selection.</EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  {/* Same soft-gradient areas as the UAUC observation trend.
                      Not stacked: Failed is a subset of Inspections, so the
                      two are laid over each other and the gap between them is
                      what passed. */}
                  <AreaChart data={data.audit.byMonth} margin={{ top: 8, right: 10, left: -18, bottom: 4 }}>
                    <defs>
                      {(
                        [
                          ["value", palette[0]],
                          ["failed", accents.red],
                        ] as const
                      ).map(([key, color]) => (
                        <linearGradient key={key} id={`au-${key}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={color} stopOpacity={0.22} />
                          <stop offset="95%" stopColor={color} stopOpacity={0} />
                        </linearGradient>
                      ))}
                    </defs>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} />
                    <Legend {...legendGrid(2, { center: true })} />
                    <Area
                      type="monotone"
                      dataKey="value"
                      name="Inspections"
                      stroke={palette[0]}
                      fill="url(#au-value)"
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="failed"
                      name="Failed"
                      stroke={accents.red}
                      fill="url(#au-failed)"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── Incidents ───────────────────────────────────────────────── */}
        <TabsContent value="incidents"
          forceMount={pdfPreparing || undefined} className="mt-5">
          <SectionHeader>Incident Reporting</SectionHeader>

          <KpiRow cols={4}>
            <KpiTile
              label="Total Incidents"
              value={h.totalIncidents}
              sub="Recorded in period"
              accent="amber"
              icon={<AlertTriangle className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Open"
              value={h.openIncidents}
              sub="Not yet closed"
              accent="orange"
              icon={<Timer className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Recordable"
              value={h.recordableCases}
              sub="FAC + MTC + LTI"
              accent={h.recordableCases > 0 ? "red" : "green"}
              icon={<Heart className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Safe Days"
              value={data.safety.safeDays ?? "—"}
              sub={safeDaysCaption}
              accent="green"
              icon={<Shield className="w-3.5 h-3.5" />}
            />
          </KpiRow>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Incident Type Breakdown"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Category", "Count"]}
                  rows={data.incidents.categories.map((c) => [c.label, c.value])}
                />
              }
            >
              {data.incidents.categories.every((c) => c.value === 0) ? (
                <EmptyPlot>No incidents recorded for this selection.</EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart
                    data={data.incidents.categories.filter((c) => c.value > 0)}
                    layout="vertical"
                    margin={{ top: 4, right: 30, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} horizontal={false} />
                    <XAxis type="number" tick={axisTick} allowDecimals={false} />
                    <YAxis type="category" dataKey="label" tick={{ ...axisTick, fontSize: 9 }} width={94} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Bar dataKey="value" name="Incidents" radius={[0, 4, 4, 0]} maxBarSize={16}>
                      {data.incidents.categories
                        .filter((c) => c.value > 0)
                        .map((c, i) => (
                          <Cell key={i} fill={c.recordable ? palette[5] : palette[2]} />
                        ))}
                      <LabelList dataKey="value" position="right" style={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Incident Timeline — Monthly"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Month", "Incidents"]}
                  rows={data.incidents.byMonth.map((r) => [r.month, r.value])}
                />
              }
            >
              {data.incidents.byMonth.length === 0 ? (
                <EmptyPlot>No incidents recorded for this selection.</EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <LineChart data={data.incidents.byMonth} margin={{ top: 14, right: 16, left: -18, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} />
                    <Line
                      type="monotone"
                      dataKey="value"
                      name="Incidents"
                      stroke={palette[1]}
                      strokeWidth={2}
                      dot={{ r: 3, fill: palette[1] }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Incidents by Location"
              height={CH}
              table={
                <DataTable
                  cols={["Location", "Count"]}
                  rows={data.incidents.byLocation.map((r) => [r.name, r.value])}
                />
              }
            >
              {data.incidents.byLocation.length === 0 ? (
                <EmptyPlot>No incidents recorded for this selection.</EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart data={data.incidents.byLocation} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="name" tick={{ ...axisTick, fontSize: 9 }} interval={0} angle={-20} textAnchor="end" height={58} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Bar dataKey="value" fill={palette[1]} radius={[4, 4, 0, 0]} maxBarSize={34} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Incidents by Severity"
              height={CH}
              table={
                <DataTable
                  cols={["Severity", "Count"]}
                  rows={data.incidents.bySeverity.map((r) => [prettyLabel(r.name), r.value])}
                />
              }
            >
              {data.incidents.bySeverity.length === 0 ? (
                <EmptyPlot>No incidents recorded for this selection.</EmptyPlot>
              ) : (
                <Donut data={labelled(data.incidents.bySeverity)} colors={palette} />
              )}
            </ChartCard>
          </div>

          <div className="mt-3.5">
            <ReportCard
              title="Incident Register"
              bodyClassName="overflow-auto max-h-[420px] -mx-4 px-4"
            >
              <DataTable
                cols={["Reference", "Date", "Location", "Type", "Severity", "Status", "Investigator"]}
                rows={data.incidents.register.map((r) => [
                  r.reference_no ?? `#${r.id}`,
                  r.incident_date,
                  r.location_label,
                  r.incident_type,
                  <StatusBadge key="sev" status={r.severity} />,
                  <StatusBadge key="st" status={r.status} />,
                  r.investigator ?? "—",
                ])}
                empty="No incidents recorded for this selection."
              />
            </ReportCard>
          </div>

          <p className="text-[10px] text-muted-foreground mt-3">
            Categories are matched from the free-text incident type on each
            record. Anything that doesn't match a known category is counted as
            "Uncategorised" rather than dropped — a miscategorised incident is a
            data problem to fix, a silently discarded one is not visible at all.
          </p>
        </TabsContent>

        {/* ── Leading & lagging ───────────────────────────────────────── */}
        <TabsContent value="kpi"
          forceMount={pdfPreparing || undefined} className="mt-5">
          <SectionHeader>Leading and Lagging Indicators</SectionHeader>

          <KpiRow cols={4}>
            <KpiTile
              label="Toolbox Meetings"
              value={NUM(data.toolbox?.total)}
              sub="Across all worksites"
              accent="teal"
              icon={<HardHat className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Inspections"
              value={NUM(data.audit.totals?.total)}
              sub="Completed in period"
              accent="blue"
              icon={<ClipboardCheck className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="UAUC Submissions"
              value={NUM(h.uauc)}
              sub="Total observations"
              accent="purple"
              icon={<Eye className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Safe Days"
              value={data.safety.safeDays ?? "—"}
              sub={safeDaysCaption}
              accent="green"
              icon={<Shield className="w-3.5 h-3.5" />}
            />
          </KpiRow>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Leading KPI Trend"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Month", "UAUC", "Toolbox", "BOC", "Inspections"]}
                  rows={leadingMonths.map((r) => [
                    r.month, r.uauc ?? 0, r.toolbox ?? 0, r.boc ?? 0, r.inspections ?? 0,
                  ])}
                />
              }
            >
              {leadingMonths.length === 0 ? (
                <EmptyPlot>
                  No dated leading-indicator activity yet.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart data={leadingMonths} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Legend {...legendGrid(4, { center: true })} />
                    <Bar dataKey="uauc" name="UAUC" stackId="a" fill={palette[0]} maxBarSize={28} />
                    <Bar dataKey="toolbox" name="Toolbox" stackId="a" fill={palette[2]} maxBarSize={28} />
                    <Bar dataKey="boc" name="BOC" stackId="a" fill={palette[4]} maxBarSize={28} />
                    <Bar dataKey="inspections" name="Inspections" stackId="a" fill={palette[3]} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Lagging KPI — Incidents by Month"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Month", "Incidents"]}
                  rows={data.incidents.byMonth.map((r) => [r.month, r.value])}
                />
              }
            >
              {data.incidents.byMonth.length === 0 ? (
                <EmptyPlot>
                  No incidents recorded — nothing to plot is the good outcome
                  here.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <ComposedChart data={data.incidents.byMonth} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} />
                    <Legend {...legendGrid(2, { center: true })} />
                    <Bar dataKey="value" name="Incidents" fill={palette[1]} radius={[4, 4, 0, 0]} maxBarSize={28} />
                    <Line
                      type="monotone"
                      dataKey="value"
                      name="Trend"
                      stroke={palette[5]}
                      strokeWidth={2}
                      strokeDasharray="4 3"
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Leading — proactive activity"
              height={CH}
              table={
                <DataTable
                  cols={["Indicator", "Count"]}
                  rows={data.kpi.leading.map((r) => [r.name, r.value])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart data={data.kpi.leading} layout="vertical" margin={{ top: 4, right: 30, left: 0, bottom: 4 }}>
                  <CartesianGrid {...gridStyle} horizontal={false} />
                  <XAxis type="number" tick={axisTick} allowDecimals={false} />
                  <YAxis type="category" dataKey="name" tick={{ ...axisTick, fontSize: 10 }} width={108} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Bar dataKey="value" fill={palette[0]} radius={[0, 4, 4, 0]} maxBarSize={20}>
                    <LabelList dataKey="value" position="right" style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="Lagging — outcomes"
              height={CH}
              table={
                <DataTable
                  cols={["Indicator", "Count"]}
                  rows={data.kpi.lagging.map((r) => [r.name, r.value])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart data={data.kpi.lagging} layout="vertical" margin={{ top: 4, right: 30, left: 0, bottom: 4 }}>
                  <CartesianGrid {...gridStyle} horizontal={false} />
                  <XAxis type="number" tick={axisTick} allowDecimals={false} />
                  <YAxis type="category" dataKey="name" tick={{ ...axisTick, fontSize: 10 }} width={108} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Bar dataKey="value" fill={palette[5]} radius={[0, 4, 4, 0]} maxBarSize={20}>
                    <LabelList dataKey="value" position="right" style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <div className="mt-3.5">
            <ReportCard title="Closure Rates">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                <TargetTile
                  label="Audit case closure"
                  actual={h.auditClosure ?? 0}
                  target={70}
                />
                <TargetTile
                  label="UAUC closure"
                  actual={
                    data.uauc.totals?.total
                      ? Math.round((data.uauc.totals.closed / data.uauc.totals.total) * 100)
                      : 0
                  }
                  target={70}
                />
                <TargetTile
                  label="Incident closure"
                  actual={
                    h.totalIncidents
                      ? Math.round(((h.totalIncidents - h.openIncidents) / h.totalIncidents) * 100)
                      : 0
                  }
                  target={70}
                />
              </div>
              <p className="text-[10px] text-muted-foreground mt-3">
                70% is the audit-closure threshold the health score already uses;
                no per-KPI target is stored, so the same bar is applied to each
                rather than inventing one.
              </p>
            </ReportCard>
          </div>

          <p className="text-[10px] text-muted-foreground mt-3">
            Leading indicators count what was done to prevent harm; lagging
            indicators count what happened. They are kept as two separate lists
            so neither can be presented as the other.
          </p>
        </TabsContent>

        {/* ── Risk ────────────────────────────────────────────────────── */}
        <TabsContent value="risk"
          forceMount={pdfPreparing || undefined} className="mt-5">
          <SectionHeader>Risk Register / HIRARC</SectionHeader>

          <KpiRow cols={4}>
            {["Critical", "High", "Medium", "Low"].map((band) => (
              <KpiTile
                key={band}
                label={`${band} Risk`}
                value={data.risk.byBand.find((b) => b.name === band)?.value ?? 0}
                sub="Active assessments"
                accent={RISK_ACCENT[band] ?? "teal"}
                icon={<Shield className="w-3.5 h-3.5" />}
              />
            ))}
          </KpiRow>

          <div className="grid grid-cols-1 lg:grid-cols-[auto_1fr] gap-3.5 mt-3.5">
            <ReportCard title="Risk Matrix 5 × 5">
              <RiskMatrix cells={data.risk.matrix} />
            </ReportCard>

            <ChartCard
              title="Active Risks by Band"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Band", "Count"]}
                  rows={data.risk.byBand.map((r) => [r.name, r.value])}
                />
              }
            >
              {data.risk.byBand.length === 0 ? (
                <EmptyPlot>
                  No risk assessments recorded yet — add them on the Risk
                  Register page.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart data={data.risk.byBand} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="name" tick={axisTick} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={48}>
                      {data.risk.byBand.map((b, i) => (
                        <Cell key={i} fill={accents[RISK_ACCENT[b.name] ?? "teal"]} />
                      ))}
                      <LabelList dataKey="value" position="top" style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <p className="text-[10px] text-muted-foreground mt-3">
            The matrix bands at 15 and 8, the HIRARC convention. The band tiles
            above use the register's own thresholds (20 / 10 / 5), which is why a
            hazard can sit in a matrix cell one band away from its tile.
          </p>
        </TabsContent>

        {/* ── PPE ─────────────────────────────────────────────────────── */}
        <TabsContent value="ppe"
          forceMount={pdfPreparing || undefined} className="mt-5">
          <SectionHeader>PPE Management</SectionHeader>

          <KpiRow cols={4}>
            <KpiTile
              label="Item Types"
              value={data.ppe.stock.length}
              sub="Tracked in the catalogue"
              accent="teal"
              icon={<Package className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Critical Stock"
              value={data.ppe.stock.filter((s) => s.status === "critical").length}
              sub="At or below minimum"
              accent="red"
              icon={<AlertTriangle className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Reorder"
              value={data.ppe.stock.filter((s) => s.status === "reorder").length}
              sub="At reorder level"
              accent="amber"
              icon={<AlertCircle className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Healthy"
              value={data.ppe.stock.filter((s) => s.status === "ok").length}
              sub="Above reorder level"
              accent="green"
              icon={<CheckCircle className="w-3.5 h-3.5" />}
            />
          </KpiRow>

          <div className="mt-3.5">
            <ChartCard
              title="Stock Level Overview — Current vs Thresholds"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Item", "On hand", "Minimum", "Reorder at"]}
                  rows={data.ppe.stock.map((s) => [
                    s.name, NUM(s.on_hand), NUM(s.min_stock), NUM(s.reorder_level),
                  ])}
                />
              }
            >
              {data.ppe.stock.length === 0 ? (
                <EmptyPlot>No PPE items registered yet.</EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <ComposedChart data={data.ppe.stock} margin={{ top: 14, right: 8, left: -14, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="name" tick={{ ...axisTick, fontSize: 9 }} interval={0} angle={-20} textAnchor="end" height={62} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Legend {...legendGrid(3, { center: true })} />
                    <Bar dataKey="on_hand" name="On hand" radius={[4, 4, 0, 0]} maxBarSize={30}>
                      {data.ppe.stock.map((s, i) => (
                        <Cell
                          key={i}
                          fill={
                            s.status === "critical"
                              ? accents.red
                              : s.status === "reorder"
                                ? accents.amber
                                : palette[0]
                          }
                        />
                      ))}
                    </Bar>
                    <Line type="monotone" dataKey="reorder_level" name="Reorder level" stroke={accents.amber} strokeWidth={2} strokeDasharray="4 3" dot={false} />
                    <Line type="monotone" dataKey="min_stock" name="Minimum" stroke={accents.red} strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Monthly Movement — Issued vs Received"
              height={CH}
              table={
                <DataTable
                  cols={["Month", "Issued", "Received"]}
                  rows={data.ppe.byMonth.map((r) => [r.month, r.issued, r.received])}
                />
              }
            >
              {data.ppe.byMonth.length === 0 ? (
                <EmptyPlot>
                  No dated PPE receipts or issuances yet.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <AreaChart data={data.ppe.byMonth} margin={{ top: 8, right: 10, left: -18, bottom: 4 }}>
                    <defs>
                      <linearGradient id="ppe-iss" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={palette[1]} stopOpacity={0.26} />
                        <stop offset="95%" stopColor={palette[1]} stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="ppe-rec" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={palette[0]} stopOpacity={0.26} />
                        <stop offset="95%" stopColor={palette[0]} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} />
                    <Legend {...legendGrid(2, { center: true })} />
                    <Area type="monotone" dataKey="received" name="Received" stroke={palette[0]} fill="url(#ppe-rec)" strokeWidth={2} />
                    <Area type="monotone" dataKey="issued" name="Issued" stroke={palette[1]} fill="url(#ppe-iss)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Monthly PPE Expenditure"
              height={CH}
              table={
                <DataTable
                  cols={["Month", "Spend"]}
                  rows={data.ppe.byMonth.map((r) => [r.month, MYR(Number(r.spend))])}
                />
              }
            >
              {data.ppe.byMonth.length === 0 ? (
                <EmptyPlot>
                  No PPE receipts recorded — spend is taken from the receipt's
                  cost, falling back to the catalogue unit price.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart
                    data={data.ppe.byMonth.map((r) => ({ month: r.month, spend: Number(r.spend) }))}
                    margin={{ top: 14, right: 8, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} />
                    <YAxis tick={axisTick} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                    <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => MYR(v)} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Bar dataKey="spend" name="Spend" fill={palette[3]} radius={[4, 4, 0, 0]} maxBarSize={30} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <div className="mt-3.5">
            <ReportCard
              title="PPE Stock Register"
              bodyClassName="overflow-auto max-h-[420px] -mx-4 px-4"
            >
              <DataTable
                cols={["Item", "On hand", "Minimum", "Reorder at", "Status"]}
                rows={data.ppe.stock.map((s) => [
                  s.name,
                  `${NUM(s.on_hand)} ${s.unit}`,
                  NUM(s.min_stock),
                  NUM(s.reorder_level),
                  <StatusBadge
                    key="st"
                    status={
                      s.status === "critical" ? "Critical" : s.status === "reorder" ? "Reorder" : "OK"
                    }
                  />,
                ])}
                empty="No PPE items registered yet."
              />
            </ReportCard>
          </div>

          <p className="text-[10px] text-muted-foreground mt-3">
            On-hand is derived as received minus issued, never stored — every
            figure here traces back to the receipts and issuances that produced
            it. There is no stock forecast: nothing in these tables supports
            projecting a burn rate without inventing one.
          </p>
        </TabsContent>

        {/* ── Plant entry ─────────────────────────────────────────────── */}
        <TabsContent value="entry"
          forceMount={pdfPreparing || undefined} className="mt-5">
          <SectionHeader>Plant Entry Validity</SectionHeader>

          <KpiRow cols={5}>
            <KpiTile
              label="Total Personnel"
              value={NUM(data.entry?.total)}
              sub="Active HSE roster"
              accent="teal"
              icon={<Users className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="All Documents Clear"
              value={NUM(data.entry?.valid)}
              sub="Beyond 30 days"
              accent="green"
              icon={<UserCheck className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Expiring Soon"
              value={NUM(data.entry?.expiring)}
              sub="Within 30 days"
              accent="amber"
              icon={<Timer className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Expired"
              value={NUM(data.entry?.expired)}
              sub="Immediate renewal"
              accent="red"
              icon={<AlertTriangle className="w-3.5 h-3.5" />}
            />
            <KpiTile
              label="Incomplete"
              value={NUM(data.entry?.incomplete)}
              sub="Missing a certificate"
              accent="orange"
              icon={<FileText className="w-3.5 h-3.5" />}
            />
          </KpiRow>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="PIMS Validity Status"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Status", "Personnel"]}
                  rows={[
                    ["Valid", data.entry?.valid ?? 0],
                    ["Expiring", data.entry?.expiring ?? 0],
                    ["Expired", data.entry?.expired ?? 0],
                    ["Incomplete", data.entry?.incomplete ?? 0],
                  ]}
                />
              }
            >
              {(data.entry?.total ?? 0) === 0 ? (
                <EmptyPlot>
                  No personnel on the HSE roster yet.
                </EmptyPlot>
              ) : (
                <Donut
                  data={[
                    { name: "Valid", value: data.entry?.valid ?? 0 },
                    { name: "Expiring", value: data.entry?.expiring ?? 0 },
                    { name: "Expired", value: data.entry?.expired ?? 0 },
                    { name: "Incomplete", value: data.entry?.incomplete ?? 0 },
                  ]}
                  colors={[accents.green, accents.amber, accents.red, accents.orange]}
                />
              )}
            </ChartCard>

            <ReportCard title="Roster Readiness">
              <div className="flex flex-col gap-3 py-1">
                <MeterRow
                  label="Documents clear"
                  done={data.entry?.valid ?? 0}
                  total={data.entry?.total ?? 0}
                />
                <MeterRow
                  label="Complete records"
                  done={(data.entry?.total ?? 0) - (data.entry?.incomplete ?? 0)}
                  total={data.entry?.total ?? 0}
                />
                <MeterRow
                  label="Not expired"
                  done={(data.entry?.total ?? 0) - (data.entry?.expired ?? 0)}
                  total={data.entry?.total ?? 0}
                />
              </div>
              <p className="text-[10px] text-muted-foreground mt-3">
                PIMS validity is the earliest of the five base certificates and
                is never stored. Anyone missing any of the five has no PIMS
                validity at all — counted as "Incomplete", which is a different
                state from expired and needs a different action. Counted off the
                active roster on the same 30-day window as Manpower Plant Entry
                Monitoring, so these tiles match that register; archived people
                are excluded from both.
              </p>
            </ReportCard>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
