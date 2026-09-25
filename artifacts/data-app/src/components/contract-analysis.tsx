import { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  Tooltip,
  Legend,
  CartesianGrid,
  XAxis,
  YAxis,
  BarChart,
  Bar,
  LineChart,
  Line,
  ComposedChart,
  Area,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { legendCaps } from "@/lib/chart-palette";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
} from "@/components/ui/dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { usePresentationMode } from "@/components/presentation-mode";
import { listContractManhours } from "@/lib/contract-manhours-api";
import { isJobCompleted, srfStatus, type SrfStatus } from "@/lib/srf-stages";

export const ALL = "__all__";

export const COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
  "hsl(var(--primary))",
];

/**
 * Line colours for the manhour chart, one per section.
 *
 * Not the `--chart-N` tokens above: run through the palette validator, that
 * set fails the lightness band on its yellow and drops below 3:1 contrast on
 * white, which for a 2px line (far thinner than a bar) is the difference
 * between readable and not. These are the same five hues re-stepped until
 * every check passes — lightness band, chroma floor, colour-vision
 * separation, normal-vision separation and contrast — in BOTH modes, plus a
 * sixth hue so the usual six sections each get their own.
 *
 * Dark is a separate validated set, not a lightened copy of light.
 *
 * Order is fixed and assigned by section NAME, never by rank or by position
 * in the filtered list, so filtering to two sections leaves those two the
 * colour they already had.
 */
const SERIES_COLORS_LIGHT = [
  "#1773cf",
  "#e23670",
  "#b88d0a",
  "#1a936b",
  "#a542d7",
  "#d45911",
];
const SERIES_COLORS_DARK = [
  "#3e94ea",
  "#e64c7f",
  "#9c7911",
  "#29a37a",
  "#b164d8",
  "#e76a23",
];

/** The combined "all sections" line, when no section filter is applied. */
const COMBINED_KEY = "All sections";

const STATUS_COLORS: Record<SrfStatus, string> = {
  Ongoing: "#eab308",
  Closed: "#22c55e",
  Cancelled: "#ef4444",
};

export const MONTHS = [
  { v: "1", l: "January" },
  { v: "2", l: "February" },
  { v: "3", l: "March" },
  { v: "4", l: "April" },
  { v: "5", l: "May" },
  { v: "6", l: "June" },
  { v: "7", l: "July" },
  { v: "8", l: "August" },
  { v: "9", l: "September" },
  { v: "10", l: "October" },
  { v: "11", l: "November" },
  { v: "12", l: "December" },
];

export const MYR = (n: number | null | undefined) =>
  n == null ? "RM 0" : "RM " + Math.round(n).toLocaleString("en-MY");

export const parseDate = (d?: string | null): Date | null => {
  if (!d) return null;
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return null;
  // Guard against data-entry artifacts (e.g. year 2000) that stretch chart axes.
  const y = dt.getFullYear();
  return y < 2015 || y > 2100 ? null : dt;
};

export const monthKey = (d?: string | null): string | null => {
  const dt = parseDate(d);
  return dt
    ? `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`
    : null;
};

export const monthLabel = (key: string): string => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-MY", {
    month: "short",
    year: "2-digit",
  });
};

// Representative date for a record when a single anchor is needed.
export const refDate = (r: any): string | null =>
  r.dateStart ?? r.srfDate ?? r.poDate ?? r.invoiceDate ?? r.createdAt ?? null;

/**
 * Which of the two validated colour sets to draw with.
 *
 * The app toggles dark mode by putting `.dark` on <html>, so that is what is
 * observed. A MutationObserver rather than a one-off read: switching theme
 * has to repaint the lines, and nothing else re-renders this component.
 */
export function useSeriesColors(): string[] {
  const [dark, setDark] = useState(
    () =>
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark"),
  );
  useEffect(() => {
    const el = document.documentElement;
    const sync = () => setDark(el.classList.contains("dark"));
    const obs = new MutationObserver(sync);
    obs.observe(el, { attributes: true, attributeFilter: ["class"] });
    sync();
    return () => obs.disconnect();
  }, []);
  return dark ? SERIES_COLORS_DARK : SERIES_COLORS_LIGHT;
}

export function ChartCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-card border rounded-lg overflow-hidden flex flex-col">
      <div className="px-4 py-2.5 border-b bg-muted/30">
        <h3 className="text-sm font-semibold">{title}</h3>
        {subtitle && (
          <p className="text-[11px] text-muted-foreground mt-0.5">{subtitle}</p>
        )}
      </div>
      <div className="p-4 flex-1">{children}</div>
    </div>
  );
}

export function EmptyChart({ height = 260 }: { height?: number }) {
  return (
    <div
      className="flex items-center justify-center text-xs text-muted-foreground"
      style={{ height }}
    >
      No data for the selected filters.
    </div>
  );
}

// ── KPI Overview — small dashboard-style cards + summary charts, matching
// the reference layout. Only built from fields this system actually
// tracks; anything from the sample with no real backing data (manhours,
// LTI/LTIFR, NCR, UA/UC) is deliberately left out rather than faked.
export function KpiCard({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: "default" | "emerald" | "blue" | "amber";
}) {
  const toneClass =
    tone === "emerald"
      ? "text-emerald-600"
      : tone === "blue"
        ? "text-blue-600"
        : tone === "amber"
          ? "text-amber-600"
          : "text-foreground";
  return (
    <div className="bg-card border border-border rounded-lg p-3.5">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
        {label}
      </p>
      <p className={`text-xl font-bold mt-1 tabular-nums ${toneClass}`}>
        {value}
      </p>
      {sub && <p className="text-[10px] text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

export function MiniCounter({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-card border border-border rounded-lg p-3">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
        {label}
      </p>
      <p className="text-lg font-bold mt-1 tabular-nums">{value}</p>
    </div>
  );
}

export const HOURS = (n: number) =>
  Math.round(n).toLocaleString("en-MY") + " h";

/**
 * Manhours per month, from the invoice (or the MCS, for Direct SoR).
 *
 * One line when no section is picked, one line per section when some are.
 * A line rather than bars because the question is the shape of the trend
 * over time, not the comparison of individual months.
 */
function ManhourChart({
  rows,
  series,
  grandTotal,
  sectionOptions,
  selected,
  onSelectedChange,
  colorFor,
  axisProps,
}: {
  rows: Record<string, any>[];
  /** Positional row key + the name to display for it — see the dataKey note. */
  series: { key: string; name: string }[];
  grandTotal: number;
  sectionOptions: string[];
  selected: string[];
  onSelectedChange: (v: string[]) => void;
  colorFor: (name: string) => string;
  axisProps: Record<string, any>;
}) {
  const [showTable, setShowTable] = useState(false);
  const toggle = (name: string) =>
    onSelectedChange(
      selected.includes(name)
        ? selected.filter((s) => s !== name)
        : [...selected, name],
    );

  return (
    <div className="bg-card border rounded-lg overflow-hidden">
      <div className="px-4 py-2.5 border-b bg-muted/30 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-semibold">Manhours per Month</h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            From the invoiced work · 1 day = 8 h, 1 month = 26 days · OT counts
            on top
            {grandTotal > 0 && ` · ${HOURS(grandTotal)} total`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={`h-8 rounded-md border px-2.5 text-xs ${
                  selected.length > 0
                    ? "border-primary/50 text-primary"
                    : "border-border text-muted-foreground"
                }`}
                disabled={sectionOptions.length === 0}
              >
                {selected.length === 0
                  ? "All Sub-CTRs"
                  : `${selected.length} Sub-CTR${selected.length === 1 ? "" : "s"}`}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 p-2">
              <p className="text-[10px] text-muted-foreground px-1 pb-1.5">
                Pick Sub-CTRs to split the line. None picked shows one
                combined line.
              </p>
              {sectionOptions.map((name) => (
                <label
                  key={name}
                  className="flex items-center gap-2 px-1 py-1 text-xs cursor-pointer rounded hover:bg-muted"
                >
                  <Checkbox
                    checked={selected.includes(name)}
                    onCheckedChange={() => toggle(name)}
                  />
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ background: colorFor(name) }}
                  />
                  <span className="truncate">{name}</span>
                </label>
              ))}
              {selected.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectedChange([])}
                  className="mt-1.5 w-full text-[11px] text-muted-foreground hover:text-foreground text-left px-1"
                >
                  Clear — show combined
                </button>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {/* The table is the non-visual reading of the same numbers. */}
          <button
            type="button"
            onClick={() => setShowTable((v) => !v)}
            className="h-8 rounded-md border border-border px-2.5 text-xs text-muted-foreground hover:text-foreground"
          >
            {showTable ? "Chart" : "Table"}
          </button>
        </div>
      </div>

      <div className="p-4">
        {rows.length === 0 ? (
          <EmptyChart height={280} />
        ) : showTable ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-1.5 pr-3 font-medium text-muted-foreground">
                    Month
                  </th>
                  {series.map((sn) => (
                    <th
                      key={sn.key}
                      className="text-right py-1.5 pl-3 font-medium text-muted-foreground whitespace-nowrap"
                    >
                      {sn.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.month} className="border-b last:border-0">
                    <td className="py-1.5 pr-3">{row.month}</td>
                    {series.map((sn) => (
                      <td
                        key={sn.key}
                        className="py-1.5 pl-3 text-right tabular-nums"
                      >
                        {HOURS(row[sn.key] ?? 0)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={rows} margin={{ left: 8, right: 16, top: 8 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="hsl(var(--border))"
                vertical={false}
              />
              <XAxis dataKey="month" {...axisProps} />
              <YAxis
                {...axisProps}
                width={56}
                tickFormatter={(v: number) => v.toLocaleString("en-MY")}
                label={{
                  value: "Manhours",
                  angle: -90,
                  position: "insideLeft",
                  style: {
                    fontSize: 11,
                    fill: "hsl(var(--muted-foreground))",
                  },
                }}
              />
              <Tooltip
                cursor={{ stroke: "hsl(var(--border))", strokeWidth: 1 }}
                formatter={(v: any) => HOURS(Number(v))}
                contentStyle={{
                  background: "hsl(var(--card))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              {/* One series names itself in the title; a legend box would be
                  noise. Two or more always get one, so identity is never
                  carried by colour alone. */}
              {series.length > 1 && <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />}
              {series.map((sn) => (
                <Line
                  key={sn.key}
                  type="monotone"
                  dataKey={sn.key}
                  name={sn.name}
                  stroke={colorFor(sn.name)}
                  strokeWidth={2}
                  dot={{ r: 4, strokeWidth: 2 }}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

export default function ContractAnalysis({
  records,
  contractId,
  acv,
  acvTopups,
}: {
  records: any[];
  /** Master contract — manhours are fetched for all of its SRFs at once. */
  contractId?: number;
  acv?: number | null;
  acvTopups?: { amount: number; date: string; note: string | null }[] | null;
}) {
  const { presenting } = usePresentationMode();
  const [location, setLocation] = useState<string>(ALL);
  const [year, setYear] = useState<string>(ALL);
  const [month, setMonth] = useState<string>(ALL);
  const [jobType, setJobType] = useState<string>(ALL);
  const [status, setStatus] = useState<string>(ALL);
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  // Sections picked for the manhour chart. Empty = no filter = one combined
  // line, which is the default view.
  const [manhourSections, setManhourSections] = useState<string[]>([]);
  const seriesColors = useSeriesColors();

  // ── Filter option lists ──────────────────────────────────────────────
  const locationOptions = useMemo(
    () =>
      Array.from(
        new Set(records.map((r) => r.plant).filter(Boolean)),
      ).sort() as string[],
    [records],
  );
  const jobTypeOptions = useMemo(
    () =>
      Array.from(
        new Set(records.map((r) => r.jobType).filter(Boolean)),
      ).sort() as string[],
    [records],
  );
  const yearOptions = useMemo(() => {
    const s = new Set<number>();
    for (const r of records) {
      for (const d of [
        r.poDate,
        r.invoiceDate,
        r.erpDate,
        r.expectedPayment,
        r.dateStart,
        r.srfDate,
      ]) {
        const dt = parseDate(d);
        if (dt) s.add(dt.getFullYear());
      }
    }
    return Array.from(s).sort((a, b) => b - a);
  }, [records]);

  // Period test against a specific date column (used per-chart).
  const inPeriod = (d?: string | null): boolean => {
    if (year === ALL && month === ALL && !fromDate && !toDate) return true;
    const dt = parseDate(d);
    if (!dt) return false;
    if (year !== ALL && dt.getFullYear() !== Number(year)) return false;
    if (month !== ALL && dt.getMonth() + 1 !== Number(month)) return false;
    if (fromDate && d! < fromDate) return false;
    if (toDate && d! > toDate) return false;
    return true;
  };

  // Record-level filters (location, job type, SRF status) applied to all charts.
  const base = useMemo(
    () =>
      records.filter(
        (r) =>
          (location === ALL || r.plant === location) &&
          (jobType === ALL || r.jobType === jobType) &&
          (status === ALL || srfStatus(r) === status),
      ),
    [records, location, jobType, status],
  );

  // ── KPI Overview computations ────────────────────────────────────────
  const kpi = useMemo(() => {
    const inScope = base.filter((r) => inPeriod(refDate(r)));

    const totalPoValue = inScope.reduce(
      (s, r) => s + Number(r.poValue || 0),
      0,
    );
    const totalInvoiced = inScope.reduce(
      (s, r) => s + Number(r.invoiceAmount || 0),
      0,
    );
    const totalCost = inScope.reduce((s, r) => s + Number(r.cost || 0), 0);

    const poReceived = inScope.filter(
      (r) => r.poValue != null && Number(r.poValue) > 0,
    ).length;
    const pendingPo = inScope.filter(
      (r) => r.srfReference && !(r.poValue != null && Number(r.poValue) > 0),
    ).length;
    const completedJob = inScope.filter((r) => isJobCompleted(r)).length;
    const ongoingJob = inScope.filter((r) => !isJobCompleted(r)).length;
    const pendingToSc = inScope.filter(
      (r) => r.invoiceAmount && !r.scSubmissionDate,
    ).length;
    // Named for what it counts. It was `processingPayment`, while the
    // counter that reads it has always been labelled "Sent for Payment" —
    // the label was right and the name was not.
    const sentForPayment = inScope.filter(
      (r) => r.paymentStatus === "Sent for Payment",
    ).length;
    const paid = inScope.filter(
      (r) => r.paymentStatus === "Received Payment",
    ).length;
    // Invoice & Payment pipeline, in order. Previously this collapsed
    // everything not yet paid into one "Pending Invoice" bucket, which
    // was misleading once an invoice was actually approved and moving
    // through SC submission and payment — those records looked identical
    // to ones that hadn't been invoiced at all. Now it's staged:
    //   1. Invoice Submission   — MCS approved, invoice not yet approved
    //      (a job still ongoing, with no MCS yet, isn't counted here at
    //      all — it's premature to call it "pending invoice" when the
    //      job itself isn't even done)
    //   2. Pending SC Submission — approved, SC not yet submitted
    //   3. Pending Payment       — SC submitted, payment not received
    //   4. Paid                  — payment received
    const invoiceSubmissionCount = inScope.filter(
      (r) =>
        r.mcsApproved &&
        !r.invoiceApproved &&
        r.paymentStatus !== "Received Payment",
    ).length;
    const pendingScSubmissionCount = inScope.filter(
      (r) =>
        r.invoiceApproved &&
        !r.scSubmissionDate &&
        r.paymentStatus !== "Received Payment",
    ).length;
    const pendingPaymentCount = inScope.filter(
      (r) =>
        r.invoiceApproved &&
        !!r.scSubmissionDate &&
        r.paymentStatus !== "Received Payment",
    ).length;

    // PO Value by year — mini comparison cards
    const poByYearMap = new Map<number, number>();
    for (const r of inScope) {
      const dt = parseDate(r.poDate);
      if (dt && r.poValue) {
        const y = dt.getFullYear();
        poByYearMap.set(y, (poByYearMap.get(y) ?? 0) + Number(r.poValue));
      }
    }
    const poByYear = Array.from(poByYearMap.entries()).sort(
      (a, b) => a[0] - b[0],
    );
    const maxPoByYear = Math.max(1, ...poByYear.map(([, v]) => v));

    // Job Completion Status donut
    const jobCompletionData = [
      { name: "Completed", value: completedJob },
      { name: "Pending SC", value: pendingToSc },
    ].filter((d) => d.value > 0);

    // Invoice & Payment Status donut
    const invoicePaymentData = [
      { name: "Invoice Submission", value: invoiceSubmissionCount },
      { name: "Pending SC Submission", value: pendingScSubmissionCount },
      { name: "Pending Payment", value: pendingPaymentCount },
      { name: "Paid", value: paid },
    ].filter((d) => d.value > 0);

    // JCT/CWC & SC Compliance — submitted vs not, using CWC Approval and
    // SC Submission Date as the two closest tracked equivalents.
    const cwcSubmitted = inScope.filter((r) => (r.cwcApproval === "Yes" || r.cwcApproval === "Approved")).length;
    const cwcNotSubmitted = inScope.length - cwcSubmitted;
    const scSubmitted = inScope.filter((r) => !!r.scSubmissionDate).length;
    const scNotSubmitted = inScope.length - scSubmitted;

    return {
      totalPoValue,
      totalInvoiced,
      totalCost,
      poReceived,
      pendingPo,
      completedJob,
      ongoingJob,
      pendingToSc,
      sentForPayment,
      paid,
      poByYear,
      maxPoByYear,
      jobCompletionData,
      invoicePaymentData,
      cwcSubmitted,
      cwcNotSubmitted,
      scSubmitted,
      scNotSubmitted,
      count: inScope.length,
    };
  }, [base, year, month, fromDate, toDate]);

  const JOB_DONUT_COLORS: Record<string, string> = {
    Completed: "#22c55e",
    "Pending SC": "#f59e0b",
  };
  const PAYMENT_DONUT_COLORS: Record<string, string> = {
    "Invoice Submission": "#ef4444",
    "Pending SC Submission": "#f59e0b",
    "Pending Payment": "#3b82f6",
    Paid: "#22c55e",
  };

  // ── Chart 1: SRF Closure ─────────────────────────────────────────────
  const closure = useMemo(() => {
    const inScope = base.filter((r) => inPeriod(refDate(r)));
    const counts: Record<SrfStatus, number> = {
      Ongoing: 0,
      Closed: 0,
      Cancelled: 0,
    };
    for (const r of inScope) counts[srfStatus(r)]++;
    const received = inScope.length;
    const data = (["Closed", "Ongoing", "Cancelled"] as SrfStatus[])
      .map((k) => ({ name: k, value: counts[k] }))
      .filter((d) => d.value > 0);
    return { data, received };
  }, [base, year, month]);

  // ── Chart 2: SRF by Job Type — horizontal stacked bar, last 5 months ──
  const byJobTypeMonthly = useMemo(() => {
    const inScope = base.filter((r) => inPeriod(refDate(r)));
    const jts = Array.from(
      new Set(inScope.map((r) => r.jobType).filter(Boolean)),
    ) as string[];
    // Which months exist in the (filtered) data by ref date; take the 5 most recent.
    const monthsPresent = Array.from(
      new Set(
        inScope.map((r) => monthKey(refDate(r))).filter(Boolean) as string[],
      ),
    ).sort();
    const last5 = monthsPresent.slice(-5);
    const rows = last5.map((mk) => {
      const row: Record<string, any> = { month: monthLabel(mk) };
      for (const jt of jts) row[jt] = 0;
      for (const r of inScope) {
        if (monthKey(refDate(r)) === mk && r.jobType)
          row[r.jobType] = (row[r.jobType] ?? 0) + 1;
      }
      return row;
    });
    return { rows, jts };
  }, [base, year, month]);

  // ── Manhours per month, from the invoice ─────────────────────────────
  // Fetched once for the whole contract and joined to the SRFs already on
  // this page, so the chart obeys every filter above it without the server
  // needing to know about any of them.
  const { data: manhourRows } = useQuery({
    queryKey: ["contract-manhours", contractId],
    queryFn: () => listContractManhours(contractId as number),
    enabled: !!contractId,
  });

  const manhourBySrf = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of manhourRows ?? []) m.set(r.srfId, r.hours);
    return m;
  }, [manhourRows]);

  // Every section that has manhours behind it, across ALL records — not just
  // the ones surviving the filters above. Two reasons: the picker shouldn't
  // drop an option out from under a selection when an unrelated filter
  // changes, and this list is what colour is keyed to (below).
  const manhourSectionOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) {
      if (r.section && (manhourBySrf.get(r.id) ?? 0) > 0) set.add(r.section);
    }
    return Array.from(set).sort();
  }, [records, manhourBySrf]);

  // Colour follows the section itself — its position in the full sorted list
  // — never its position among whatever is currently selected or filtered.
  // Keying it off the filtered list meant changing the Status filter could
  // repaint every line.
  const colorForSection = (name: string) =>
    name === COMBINED_KEY
      ? seriesColors[0]
      : seriesColors[
          Math.max(0, manhourSectionOptions.indexOf(name)) % seriesColors.length
        ];

  const manhoursMonthly = useMemo(() => {
    const inScope = base.filter((r) => inPeriod(refDate(r)));
    // The user's selection as given. Deliberately NOT narrowed to sections
    // that still have rows after filtering: a picked section that filters to
    // nothing must stay on the chart as a zero line, or dropping the last one
    // would silently swap the view back to the combined line.
    const picked = manhourSections;
    const names = picked.length > 0 ? picked : [COMBINED_KEY];

    // Recharts reads a dataKey as a property PATH, so a section named
    // "Sect.1" would be looked up as row["Sect"]["1"] and plot nothing.
    // Rows are therefore keyed positionally and the real name travels
    // separately, as the series' display name.
    const series = names.map((name, i) => ({ key: `s${i}`, name }));
    const keyByName = new Map(series.map((x) => [x.name, x.key]));

    const totals = new Map<string, Map<string, number>>(); // month -> key -> hours
    for (const r of inScope) {
      const hours = manhourBySrf.get(r.id) ?? 0;
      if (hours <= 0) continue;
      const mk = monthKey(refDate(r));
      if (!mk) continue;
      // With sections picked, an SRF outside them is left out entirely
      // rather than folded into an "other" line — the filter is meant to
      // isolate, not to reshuffle.
      const key =
        picked.length > 0
          ? r.section
            ? keyByName.get(r.section)
            : undefined
          : keyByName.get(COMBINED_KEY);
      if (!key) continue;
      const row = totals.get(mk) ?? new Map<string, number>();
      row.set(key, (row.get(key) ?? 0) + hours);
      totals.set(mk, row);
    }

    const months = Array.from(totals.keys()).sort();
    const rows = months.map((mk) => {
      const row: Record<string, any> = { month: monthLabel(mk) };
      // Every series gets a value in every month, so a gap reads as a real
      // zero rather than breaking the line.
      for (const sn of series) row[sn.key] = totals.get(mk)?.get(sn.key) ?? 0;
      return row;
    });
    const grandTotal = rows.reduce(
      (sum, row) => sum + series.reduce((a, sn) => a + (row[sn.key] ?? 0), 0),
      0,
    );
    return { rows, series, grandTotal };
  }, [
    base,
    year,
    month,
    fromDate,
    toDate,
    manhourBySrf,
    manhourSections,
    manhourSectionOptions,
  ]);

  // ── Chart 3: PO Received vs Invoiced per month ───────────────────────
  const poVsInvoice = useMemo(() => {
    const map = new Map<string, { po: number; invoice: number }>();
    for (const r of base) {
      if (r.poValue && inPeriod(r.poDate)) {
        const k = monthKey(r.poDate);
        if (k) {
          const e = map.get(k) ?? { po: 0, invoice: 0 };
          e.po += r.poValue;
          map.set(k, e);
        }
      }
      // Bucketed by poDate, not invoiceDate — an invoice belongs to the
      // same SRF as its PO, so it should tally under that PO's month, not
      // whenever the invoice itself happened to be dated. Still requires
      // an actual poDate to exist; if an SRF was invoiced without ever
      // getting a PO date recorded, it won't appear on this chart at all.
      if (r.invoiceAmount && inPeriod(r.poDate)) {
        const k = monthKey(r.poDate);
        if (k) {
          const e = map.get(k) ?? { po: 0, invoice: 0 };
          e.invoice += r.invoiceAmount;
          map.set(k, e);
        }
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => ({
        month: monthLabel(k),
        po: Math.round(v.po),
        invoice: Math.round(v.invoice),
      }));
  }, [base, year, month]);

  // Same underlying monthly PO/Invoice totals as poVsInvoice above, just
  // shown as a running cumulative total instead of per-month bars — makes
  // it easy to see the overall gap between what's been received vs
  // invoiced building (or closing) over time.
  const poVsInvoiceCumulative = useMemo(() => {
    let runningPo = 0;
    let runningInvoice = 0;
    return poVsInvoice.map((d) => {
      runningPo += d.po;
      runningInvoice += d.invoice;
      return { month: d.month, po: runningPo, invoice: runningInvoice };
    });
  }, [poVsInvoice]);

  const netTransaction = useMemo(() => {
    const map = new Map<string, { po: number; invoice: number }>();
    for (const r of base) {
      if (r.paymentStatus !== "Received Payment") continue;
      const payDate = r.expectedPayment ?? r.erpDate ?? r.invoiceDate;
      if (!inPeriod(payDate)) continue;
      const k = monthKey(payDate);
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
  }, [base, year, month]);

  // ── Chart 5: Forecast — PO vs Invoiced vs Forecast line ──────────────
  const forecast = useMemo(() => {
    const map = new Map<
      string,
      { po: number; invoice: number; forecast: number }
    >();
    const get = (k: string) => map.get(k) ?? { po: 0, invoice: 0, forecast: 0 };
    for (const r of base) {
      if (r.poValue && inPeriod(r.poDate)) {
        const k = monthKey(r.poDate);
        if (k) {
          const e = get(k);
          e.po += r.poValue;
          map.set(k, e);
        }
      }
      if (r.invoiceAmount && inPeriod(r.invoiceDate)) {
        const k = monthKey(r.invoiceDate);
        if (k) {
          const e = get(k);
          e.invoice += r.invoiceAmount;
          map.set(k, e);
        }
      }
      // Forecast = expected (not-yet-paid) revenue bucketed by expected payment month.
      if (r.paymentStatus !== "Received Payment") {
        const amt = r.invoiceAmount ?? r.poValue ?? 0;
        if (amt && inPeriod(r.expectedPayment)) {
          const k = monthKey(r.expectedPayment);
          if (k) {
            const e = get(k);
            e.forecast += amt;
            map.set(k, e);
          }
        }
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => ({
        month: monthLabel(k),
        po: Math.round(v.po),
        invoice: Math.round(v.invoice),
        forecast: Math.round(v.forecast),
      }));
  }, [base, year, month]);

  // ── Chart 6: Job Type Analysis — multi-line count per month ──────────
  const jobTypeTrend = useMemo(() => {
    const jts = Array.from(
      new Set(base.map((r) => r.jobType).filter(Boolean)),
    ) as string[];
    const map = new Map<string, Record<string, number>>();
    for (const r of base) {
      if (!r.jobType || !inPeriod(refDate(r))) continue;
      const k = monthKey(refDate(r));
      if (!k) continue;
      const e = map.get(k) ?? {};
      e[r.jobType] = (e[r.jobType] ?? 0) + 1;
      map.set(k, e);
    }
    const rows = Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => {
        const row: Record<string, any> = { month: monthLabel(k) };
        for (const jt of jts) row[jt] = v[jt] ?? 0;
        return row;
      });
    return { rows, jts };
  }, [base, year, month]);

  const resetFilters = () => {
    setLocation(ALL);
    setYear(ALL);
    setMonth(ALL);
    setJobType(ALL);
    setStatus(ALL);
    setFromDate("");
    setToDate("");
  };
  const filtersActive =
    location !== ALL ||
    year !== ALL ||
    month !== ALL ||
    jobType !== ALL ||
    status !== ALL ||
    !!fromDate ||
    !!toDate;

  const axisProps = {
    tick: { fontSize: 11, fill: "hsl(var(--muted-foreground))" },
    stroke: "hsl(var(--border))",
  };
  const tooltipStyle = {
    contentStyle: {
      background: "hsl(var(--card))",
      border: "1px solid hsl(var(--border))",
      borderRadius: 8,
      fontSize: 12,
    },
  };

  // ── Aging Invoices Without Service Confirmation — same criteria as the
  // main Dashboard's version, scoped to just this contract's SRFs.
  const agingInvoices = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    function bucketFor(days: number): "30" | "60" | "90" | "100+" | null {
      if (days >= 100) return "100+";
      if (days >= 90) return "90";
      if (days >= 60) return "60";
      if (days >= 30) return "30";
      return null;
    }
    const items = base
      .filter(
        (r) =>
          r.invoiceDate &&
          !r.scSubmissionDate &&
          parseDate(r.invoiceDate) &&
          inPeriod(r.invoiceDate),
      )
      .map((r) => {
        const inv = parseDate(r.invoiceDate)!;
        const daysAging = Math.floor(
          (today.getTime() - inv.getTime()) / 86400000,
        );
        return { ...r, daysAging, bucket: bucketFor(daysAging) };
      })
      .filter((r) => r.bucket !== null)
      .sort((a, b) => b.daysAging - a.daysAging);

    const buckets = ["30", "60", "90", "100+"] as const;
    const chartData = buckets.map((b) => {
      const inBucket = items.filter((r) => r.bucket === b);
      return {
        bucket: `${b} days`,
        count: inBucket.length,
        value: inBucket.reduce((s, r) => s + Number(r.invoiceAmount || 0), 0),
      };
    });
    return { items, chartData };
  }, [base]);

  // ── ACV Utilization: ACV ceiling (initial + top-ups) vs cumulative PO vs
  // cumulative Invoice, by month. Deduction rule: an SRF draws from ACV via
  // its PO value until it has a Service Confirmation, after which its
  // Invoice value is the more accurate figure — used for the "remaining" KPI.
  const acvAnalysis = useMemo(() => {
    const initialAcv = acv ?? 0;
    const topups = (acvTopups ?? []).filter((t) => parseDate(t.date));
    const totalTopups = topups.reduce((s, t) => s + t.amount, 0);
    const currentCeiling = initialAcv + totalTopups;

    // Effective ACV consumed: PO value pre-SC, Invoice value post-SC.
    const consumed = records.reduce((sum, r) => {
      const hasSC = !!r.scSubmissionDate;
      const amount = hasSC
        ? Number(r.invoiceAmount || 0)
        : Number(r.poValue || 0);
      return sum + amount;
    }, 0);
    const remaining = currentCeiling - consumed;

    // Collect every month that has a PO date, Invoice date, or a top-up, so
    // the chart covers the contract's real activity window.
    const monthSet = new Set<string>();
    for (const r of records) {
      const po = parseDate(r.poDate);
      if (po)
        monthSet.add(
          `${po.getFullYear()}-${String(po.getMonth() + 1).padStart(2, "0")}`,
        );
      const inv = parseDate(r.invoiceDate);
      if (inv)
        monthSet.add(
          `${inv.getFullYear()}-${String(inv.getMonth() + 1).padStart(2, "0")}`,
        );
    }
    for (const t of topups) {
      const d = parseDate(t.date)!;
      monthSet.add(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      );
    }
    const months = Array.from(monthSet).sort();

    const data = months.map((m) => {
      const [y, mo] = m.split("-").map(Number);
      const cutoff = new Date(y, mo, 0); // last day of that month
      const ceilingAtMonth =
        initialAcv +
        topups
          .filter((t) => parseDate(t.date)! <= cutoff)
          .reduce((s, t) => s + t.amount, 0);
      const cumulativePo = records.reduce((s, r) => {
        const d = parseDate(r.poDate);
        return d && d <= cutoff ? s + Number(r.poValue || 0) : s;
      }, 0);
      const cumulativeInvoice = records.reduce((s, r) => {
        const d = parseDate(r.invoiceDate);
        return d && d <= cutoff ? s + Number(r.invoiceAmount || 0) : s;
      }, 0);
      // Same PO-pre-SC / Invoice-post-SC rule as the KPI above, evaluated
      // as of this month's cutoff rather than today.
      const consumedAtMonth = records.reduce((s, r) => {
        const scDate = parseDate(r.scSubmissionDate);
        const hasSCByCutoff = !!scDate && scDate <= cutoff;
        if (hasSCByCutoff) {
          const d = parseDate(r.invoiceDate);
          return d && d <= cutoff ? s + Number(r.invoiceAmount || 0) : s;
        }
        const d = parseDate(r.poDate);
        return d && d <= cutoff ? s + Number(r.poValue || 0) : s;
      }, 0);
      return {
        month: `${MONTHS[mo - 1].l.slice(0, 3)} ${y}`,
        acv: Math.round(ceilingAtMonth),
        cumulativePo: Math.round(cumulativePo),
        cumulativeInvoice: Math.round(cumulativeInvoice),
        acvRemaining: Math.round(ceilingAtMonth - consumedAtMonth),
      };
    });

    return {
      data,
      initialAcv,
      totalTopups,
      currentCeiling,
      consumed,
      remaining,
    };
  }, [records, acv, acvTopups]);

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="bg-card border rounded-lg p-3 flex flex-wrap items-end gap-3">
        <Filter label="Location">
          <Select value={location} onValueChange={setLocation}>
            <SelectTrigger className="h-8 w-40 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Locations</SelectItem>
              {locationOptions.map((o) => (
                <SelectItem key={o} value={o}>
                  {o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="Year">
          <Select value={year} onValueChange={setYear}>
            <SelectTrigger className="h-8 w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Years</SelectItem>
              {yearOptions.map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="Month">
          <Select value={month} onValueChange={setMonth}>
            <SelectTrigger className="h-8 w-32 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Months</SelectItem>
              {MONTHS.map((m) => (
                <SelectItem key={m.v} value={m.v}>
                  {m.l}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="Job Type">
          <Select value={jobType} onValueChange={setJobType}>
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Job Types</SelectItem>
              {jobTypeOptions.map((o) => (
                <SelectItem key={o} value={o}>
                  {o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="SRF Status">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-8 w-32 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Statuses</SelectItem>
              <SelectItem value="Ongoing">Ongoing</SelectItem>
              <SelectItem value="Closed">Closed</SelectItem>
              <SelectItem value="Cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="From Date">
          <Input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-8 w-36 text-xs"
          />
        </Filter>
        <Filter label="To Date">
          <Input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-8 w-36 text-xs"
          />
        </Filter>
        {filtersActive && (
          <button
            onClick={resetFilters}
            className="text-xs text-primary hover:underline ml-auto self-center"
          >
            Reset filters
          </button>
        )}
      </div>

      {/* ── KPI Overview ─────────────────────────────────────────────── */}
      <div className="space-y-3">
        {/* Row 1: headline totals + PO Value by Year */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <KpiCard
            label="Total Current Value (PO)"
            value={MYR(kpi.totalPoValue)}
            sub="Sum of PO value"
            tone="emerald"
          />
          <KpiCard
            label="Total Claim (Invoiced)"
            value={MYR(kpi.totalInvoiced)}
            sub="Sum of all invoice amounts"
            tone="blue"
          />
          {!presenting && (
            <KpiCard
              label="Total Cost"
              value={MYR(kpi.totalCost)}
              sub="Sum of SRF cost entries"
              tone="amber"
            />
          )}
          <div className="bg-card border border-border rounded-lg p-3.5">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2">
              PO Value by Year
            </p>
            {kpi.poByYear.length === 0 ? (
              <p className="text-xs text-muted-foreground">No PO dates yet.</p>
            ) : (
              <div className="flex items-end gap-2 h-12">
                {kpi.poByYear.map(([y, v]) => (
                  <div
                    key={y}
                    className="flex flex-col items-center flex-1 h-full justify-end"
                  >
                    <div
                      className="w-full bg-emerald-500/70 rounded-sm"
                      style={{
                        height: `${Math.max(8, (v / kpi.maxPoByYear) * 100)}%`,
                      }}
                      title={`${y}: ${MYR(v)}`}
                    />
                    <span className="text-[9px] text-muted-foreground mt-1">
                      {y}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Row 2: status counters */}
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          <MiniCounter label="PO Received" value={kpi.poReceived} />
          <MiniCounter label="On-going Job" value={kpi.ongoingJob} />
          <MiniCounter label="Completed Job" value={kpi.completedJob} />
          <MiniCounter label="Pending to SC" value={kpi.pendingToSc} />
          <MiniCounter label="Sent for Payment" value={kpi.sentForPayment} />
          <MiniCounter label="Pending PO" value={kpi.pendingPo} />
          <MiniCounter label="Paid" value={kpi.paid} />
        </div>

        {/* Row 3: donuts + compliance bar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <ChartCard title="Job Completion Status">
            {kpi.jobCompletionData.length === 0 ? (
              <EmptyChart height={200} />
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie
                    data={kpi.jobCompletionData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={82}
                    paddingAngle={2}
                    isAnimationActive={false}
                  >
                    {kpi.jobCompletionData.map((d) => (
                      <Cell key={d.name} fill={JOB_DONUT_COLORS[d.name]} />
                    ))}
                  </Pie>
                  <Tooltip {...tooltipStyle} />
                  <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
          <ChartCard title="Invoice & Payment Status">
            {kpi.invoicePaymentData.length === 0 ? (
              <EmptyChart height={200} />
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie
                    data={kpi.invoicePaymentData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={82}
                    paddingAngle={2}
                    isAnimationActive={false}
                  >
                    {kpi.invoicePaymentData.map((d) => (
                      <Cell key={d.name} fill={PAYMENT_DONUT_COLORS[d.name]} />
                    ))}
                  </Pie>
                  <Tooltip {...tooltipStyle} />
                  <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
          <ChartCard
            title="CWC & SC Compliance"
            subtitle="Submitted vs Not Submitted"
          >
            {kpi.count === 0 ? (
              <EmptyChart height={200} />
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <BarChart
                  data={[
                    {
                      name: "CWC",
                      Submitted: kpi.cwcSubmitted,
                      "Not Submitted": kpi.cwcNotSubmitted,
                    },
                    {
                      name: "SC Submission",
                      Submitted: kpi.scSubmitted,
                      "Not Submitted": kpi.scNotSubmitted,
                    },
                  ]}
                  layout="vertical"
                  margin={{ left: 4, right: 8 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="hsl(var(--border))"
                    horizontal={false}
                  />
                  <XAxis type="number" allowDecimals={false} {...axisProps} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={80}
                    {...axisProps}
                  />
                  <Tooltip {...tooltipStyle} />
                  <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="Submitted"
                    stackId="a"
                    fill="#22c55e"
                    radius={[0, 3, 3, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="Not Submitted"
                    stackId="a"
                    fill="#ef4444"
                    radius={[0, 3, 3, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </div>

        {/* Row 4: wide PO vs Claim submission chart, prominent like the reference */}
        <ChartCard
          title="PO Received vs Claim Submission"
          subtitle="Monthly totals across the contract"
        >
          {poVsInvoice.length === 0 ? (
            <EmptyChart height={300} />
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={poVsInvoice} margin={{ left: 8, right: 8 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="hsl(var(--border))"
                  vertical={false}
                />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis
                  tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                  {...axisProps}
                />
                <Tooltip formatter={(v: number) => MYR(v)} {...tooltipStyle} />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 12 }} />
                <Bar
                  dataKey="po"
                  name="PO Received (RM)"
                  fill="#22c55e"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="invoice"
                  name="Invoice Amount (RM)"
                  fill="#f59e0b"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      {/* Manhours — full width: it is a time series with up to six lines and
          reads badly squeezed into a third of the row. */}
      <ManhourChart
        rows={manhoursMonthly.rows}
        series={manhoursMonthly.series}
        grandTotal={manhoursMonthly.grandTotal}
        sectionOptions={manhourSectionOptions}
        selected={manhourSections}
        onSelectedChange={setManhourSections}
        colorFor={colorForSection}
        axisProps={axisProps}
      />

      {/* Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {/* 1. SRF Closure */}
        <ChartCard
          title="SRF Closure"
          subtitle="Received vs Closed vs Ongoing vs Cancelled"
        >
          {closure.data.length === 0 ? (
            <EmptyChart />
          ) : (
            <div className="relative">
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie
                    data={closure.data}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={62}
                    outerRadius={95}
                    paddingAngle={2}
                    isAnimationActive={false}
                  >
                    {closure.data.map((d) => (
                      <Cell
                        key={d.name}
                        fill={STATUS_COLORS[d.name as SrfStatus]}
                      />
                    ))}
                  </Pie>
                  <Tooltip {...tooltipStyle} />
                  <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
              <div
                className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"
                style={{ top: -24 }}
              >
                <span className="text-2xl font-bold tabular-nums">
                  {closure.received}
                </span>
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  SRF Received
                </span>
              </div>
            </div>
          )}
        </ChartCard>

        {/* 2. SRF by Job Type (last 5 months) */}
        <ChartCard
          title="SRF by Job Type"
          subtitle="Count per month · last 5 months"
        >
          {byJobTypeMonthly.rows.length === 0 ? (
            <EmptyChart />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart
                data={byJobTypeMonthly.rows}
                layout="vertical"
                margin={{ left: 8, right: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="hsl(var(--border))"
                  horizontal={false}
                />
                <XAxis type="number" allowDecimals={false} {...axisProps} />
                <YAxis
                  type="category"
                  dataKey="month"
                  width={52}
                  {...axisProps}
                />
                <Tooltip {...tooltipStyle} />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                {byJobTypeMonthly.jts.map((jt, i) => (
                  <Bar
                    key={jt}
                    dataKey={jt}
                    stackId="a"
                    fill={COLORS[i % COLORS.length]}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 3b. PO Received vs Invoiced — cumulative */}
        <ChartCard
          title="PO Received vs Invoiced (Cumulative)"
          subtitle="Running total across the contract, month by month"
        >
          {poVsInvoiceCumulative.length === 0 ? (
            <EmptyChart />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <LineChart
                data={poVsInvoiceCumulative}
                margin={{ left: 8, right: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="hsl(var(--border))"
                  vertical={false}
                />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis
                  tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                  {...axisProps}
                />
                <Tooltip formatter={(v: number) => MYR(v)} {...tooltipStyle} />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                <Line
                  type="monotone"
                  dataKey="po"
                  name="PO Received"
                  stroke="hsl(var(--chart-1))"
                  strokeWidth={2}
                  dot={{ r: 2 }}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="invoice"
                  name="Invoiced"
                  stroke="hsl(var(--chart-2))"
                  strokeWidth={2}
                  dot={{ r: 2 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 4. Net Transaction at payment month */}
        <ChartCard
          title="Contract Net Transaction"
          subtitle="PO vs Invoice at the month each SRF is paid"
        >
          {netTransaction.length === 0 ? (
            <EmptyChart />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={netTransaction} margin={{ left: 8, right: 8 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="hsl(var(--border))"
                  vertical={false}
                />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis
                  tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                  {...axisProps}
                />
                <Tooltip formatter={(v: number) => MYR(v)} {...tooltipStyle} />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                <Bar
                  dataKey="po"
                  name="PO Value"
                  fill="hsl(var(--chart-3))"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="invoice"
                  name="Invoice Value"
                  fill="hsl(var(--chart-1))"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 5. Forecast */}
        <ChartCard
          title="Contract Forecast"
          subtitle="PO & Invoiced actuals with forecast revenue line"
        >
          {forecast.length === 0 ? (
            <EmptyChart />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={forecast} margin={{ left: 8, right: 8 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="hsl(var(--border))"
                  vertical={false}
                />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis
                  tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                  {...axisProps}
                />
                <Tooltip formatter={(v: number) => MYR(v)} {...tooltipStyle} />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                <Bar
                  dataKey="po"
                  name="PO Received"
                  fill="hsl(var(--chart-1))"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="invoice"
                  name="Invoiced"
                  fill="hsl(var(--chart-2))"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="forecast"
                  name="Forecast"
                  type="monotone"
                  stroke="hsl(var(--chart-4))"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 6. Job Type Analysis trend */}
        <ChartCard
          title="Job Type Analysis"
          subtitle="SRF count trend per job type per month"
        >
          {jobTypeTrend.rows.length === 0 ? (
            <EmptyChart />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <LineChart
                data={jobTypeTrend.rows}
                margin={{ left: 8, right: 8 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="hsl(var(--border))"
                  vertical={false}
                />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis allowDecimals={false} {...axisProps} />
                <Tooltip {...tooltipStyle} />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                {jobTypeTrend.jts.map((jt, i) => (
                  <Line
                    key={jt}
                    dataKey={jt}
                    type="monotone"
                    stroke={COLORS[i % COLORS.length]}
                    strokeWidth={2}
                    dot={{ r: 2 }}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      {/* Aging Invoices Without Service Confirmation */}
      {agingInvoices.items.length > 0 && (
        <div className="space-y-3">
          <ChartCard
            title="Aging Invoices Without SC"
            subtitle="Invoiced but no Service Confirmation yet, bucketed by days since invoice date"
          >
            <ResponsiveContainer width="100%" height={220}>
              <BarChart
                data={agingInvoices.chartData}
                margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="hsl(var(--border))"
                />
                <XAxis dataKey="bucket" {...axisProps} />
                <YAxis {...axisProps} />
                <Tooltip
                  {...tooltipStyle}
                  formatter={(v: number, name: string) =>
                    name === "Invoice Value" ? MYR(v) : v
                  }
                />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 12 }} />
                <Bar
                  dataKey="count"
                  name="SRF Count"
                  fill="hsl(var(--chart-4))"
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
          <div className="border border-border rounded-lg overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/20 text-muted-foreground">
                  <th className="text-left px-3 py-2 font-medium">
                    SRF Reference
                  </th>
                  <th className="text-left px-3 py-2 font-medium">
                    Invoice No
                  </th>
                  <th className="text-left px-3 py-2 font-medium">
                    Invoice Date
                  </th>
                  <th className="text-right px-3 py-2 font-medium">
                    Invoice Value
                  </th>
                  <th className="text-right px-3 py-2 font-medium">
                    Days Aging
                  </th>
                </tr>
              </thead>
              <tbody>
                {agingInvoices.items.map((r) => (
                  <tr
                    key={r.id}
                    className="border-b border-border/60 last:border-0"
                  >
                    <td className="px-3 py-2 font-medium">
                      {r.srfReference || "—"}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {r.invoiceNo || "—"}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {r.invoiceDate || "—"}
                    </td>
                    <td className="px-3 py-2 text-right text-muted-foreground">
                      {MYR(Number(r.invoiceAmount || 0))}
                    </td>
                    <td
                      className="px-3 py-2 text-right font-semibold"
                      style={{
                        color:
                          r.bucket === "100+"
                            ? "#dc2626"
                            : r.bucket === "90"
                              ? "#ea580c"
                              : r.bucket === "60"
                                ? "#f59e0b"
                                : "#ca8a04",
                      }}
                    >
                      {r.daysAging}d
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ACV Utilization */}
      {acv != null && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-muted/40 border border-border rounded-lg p-3">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">
                ACV Ceiling
              </p>
              <p className="font-bold text-sm mt-1">
                {MYR(acvAnalysis.currentCeiling)}
              </p>
              {acvAnalysis.totalTopups > 0 && (
                <p className="text-[10px] text-muted-foreground mt-0.5">
                  incl. {MYR(acvAnalysis.totalTopups)} top-ups
                </p>
              )}
            </div>
            <div className="bg-muted/40 border border-border rounded-lg p-3">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">
                ACV Consumed
              </p>
              <p className="font-bold text-sm mt-1">
                {MYR(acvAnalysis.consumed)}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                PO value pre-SC, Invoice value post-SC
              </p>
            </div>
            <div
              className={`border rounded-lg p-3 ${acvAnalysis.remaining < 0 ? "bg-red-50 border-red-300" : "bg-emerald-50 border-emerald-300"}`}
            >
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                ACV Remaining
              </p>
              <p
                className={`font-bold text-sm mt-1 ${acvAnalysis.remaining < 0 ? "text-red-700" : "text-emerald-700"}`}
              >
                {MYR(acvAnalysis.remaining)}
              </p>
            </div>
            <div className="bg-muted/40 border border-border rounded-lg p-3">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">
                Utilization
              </p>
              <p className="font-bold text-sm mt-1">
                {acvAnalysis.currentCeiling > 0
                  ? Math.round(
                      (acvAnalysis.consumed / acvAnalysis.currentCeiling) * 100,
                    )
                  : 0}
                %
              </p>
            </div>
          </div>
          <ChartCard
            title="ACV Utilization"
            subtitle="ACV ceiling vs accumulated PO value vs accumulated Invoice value, by month"
          >
            {acvAnalysis.data.length === 0 ? (
              <EmptyChart />
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <LineChart
                  data={acvAnalysis.data}
                  margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="hsl(var(--border))"
                  />
                  <XAxis dataKey="month" {...axisProps} />
                  <YAxis {...axisProps} tickFormatter={(v) => MYR(v)} />
                  <Tooltip
                    {...tooltipStyle}
                    formatter={(v: number) => MYR(v)}
                  />
                  <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 12 }} />
                  <Line
                    type="monotone"
                    dataKey="cumulativePo"
                    name="Accumulated PO Value"
                    stroke="hsl(var(--chart-2))"
                    strokeWidth={2}
                    dot={{ r: 2 }}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="cumulativeInvoice"
                    name="Accumulated Invoice Value"
                    stroke="hsl(var(--chart-3))"
                    strokeWidth={2}
                    dot={{ r: 2 }}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="acvRemaining"
                    name="ACV Remaining"
                    stroke="hsl(var(--chart-4))"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={{ r: 2 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </ChartCard>
        </div>
      )}
    </div>
  );
}

export function Filter({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
        {label}
      </span>
      {children}
    </div>
  );
}
