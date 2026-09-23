/**
 * Performance Monitoring — how long the workflow takes, stage by stage.
 *
 * Styled as the Commercial Summary Dashboard is, and for the same reason the
 * dashboard keeps its own look: the two are read together. It borrows that
 * page's furniture wholesale — the sheet palette, panels, money cards, status
 * rings — through commercial-sheet-kit, and sits inside <ClassicStyle> so the
 * shared components leave their refreshed classes off exactly as they do
 * there.
 *
 * The four measures are the four hand-offs an SRF makes after the work ends,
 * each the gap between two dates the record already carries:
 *
 *   Document Preparation  job end      → invoice
 *   Submission            invoice      → closure
 *   Service Confirmation  closure      → SC submission
 *   Payment               SC submission→ expected payment (received only)
 *
 * A record missing either date of a pair is left out of that measure rather
 * than counted as zero, and a negative span (dates keyed out of order) is
 * dropped too — an average is only as good as the pairs behind it, which is
 * why every figure says how many records it was taken from.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import {
  ChevronDown,
  Gauge,
  RefreshCw,
  Timer,
  FileCheck2,
  ReceiptText,
  Wallet,
  Info,
  Calendar,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  SheetPanel,
  SheetPanelTitle,
  SheetMoneyCard,
  SheetDonut,
  useSheetPalette,
} from "@/components/commercial-sheet-kit";
import { ClassicStyle } from "@/lib/style-scope";
import { formatMYRCompact } from "@/lib/format";

type Srf = {
  id: number;
  /** Which contract this SRF belongs to — what the contract filter matches. */
  parentContractId: number | null;
  srfDate: string | null;
  dateEnd: string | null;
  srfClosureDate: string | null;
  scSubmissionDate: string | null;
  invoiceDate: string | null;
  expectedPayment: string | null;
  paymentStatus: string | null;
  invoiceAmount: number | null;
  totalCost: number | null;
  profit: number | null;
  createdAt: string | null;
};

/** The donuts, as the dashboard's own endpoint builds them. */
type SummaryDonuts = {
  srfStatusDonut: { name: string; value: number }[];
  cwcStatusDonut: { name: string; value: number }[];
  scStatusDonut: { name: string; value: number }[];
  paymentStatusDonut: { name: string; value: number }[];
};

const ALL = "__all__";

/** The contract picker's options, from the dashboard's own list endpoint. */
type ContractOption = {
  id: number;
  ctrNumber: string | null;
  description: string | null;
  parentContractId: number | null;
};

/**
 * Pick any number of contracts. The same shape as the dashboard's own picker:
 * a summary button, a checklist, and a clear at the bottom once something is
 * picked.
 */
function ContractFilter({
  options,
  selected,
  onChange,
  muted,
  ink,
  panel,
  line,
}: {
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
  muted: string;
  ink: string;
  panel: string;
  line: string;
}) {
  const toggle = (value: string) =>
    onChange(
      selected.includes(value)
        ? selected.filter((v) => v !== value)
        : [...selected, value],
    );
  const summary =
    selected.length === 0
      ? "All contracts"
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? selected[0])
        : `${selected.length} contracts`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="h-8 w-[220px] text-xs rounded-md border px-3 text-left flex items-center justify-between gap-2"
          style={{
            backgroundColor: panel,
            borderColor: line,
            color: selected.length === 0 ? muted : ink,
          }}
          title="Filter by contract"
        >
          <span className="truncate">{summary}</span>
          <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-50" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[300px] p-2 max-h-[340px] overflow-y-auto">
        {options.length === 0 ? (
          <p className="text-[11px] text-muted-foreground px-1 py-1.5">Nothing to pick.</p>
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
                Clear — all contracts
              </button>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function parseISO(s: string | null): Date | null {
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return isNaN(d.getTime()) ? null : d;
}

function toYearMonth(s: string | null): string | null {
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}` : null;
}

/**
 * Whole days from `a` to `b`. Null when either date is missing or unparseable,
 * and when the span is negative — dates keyed out of order are bad data, not a
 * negative turnaround.
 */
function diffDays(a: string | null, b: string | null): number | null {
  const d1 = parseISO(a);
  const d2 = parseISO(b);
  if (!d1 || !d2) return null;
  const days = Math.round((d2.getTime() - d1.getTime()) / 86_400_000);
  return days >= 0 ? days : null;
}

function extractYear(s: string | null): string | null {
  const m = (s ?? "").match(/(\d{4})/);
  return m ? m[1] : null;
}

function avg(nums: number[]): number | null {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

function fmtDays(v: number | null | undefined): string {
  return v == null ? "—" : `${v.toFixed(1)}d`;
}

/**
 * Whether the money is in. The column holds more than the two values this app
 * writes — imports carry "Paid" and older rows "Payment" — so this asks the
 * same way routes/dashboard.ts does rather than by equality.
 */
const PAID = new Set(["paid", "received payment"]);
const isPaid = (r: Srf) => PAID.has((r.paymentStatus ?? "").trim().toLowerCase());

/**
 * The four hand-offs, in the order an SRF makes them. `of` returns that
 * record's span in days, or null when the record cannot answer.
 */
const METRICS = [
  {
    key: "prep" as const,
    label: "Document Preparation Turnaround",
    from: "Job end → Invoice",
    icon: ReceiptText,
    light: "#1B5E8C",
    dark: "#6BB7E8",
    of: (r: Srf) => diffDays(r.dateEnd, r.invoiceDate),
  },
  {
    key: "submission" as const,
    label: "Submission Turnaround",
    from: "Invoice → Closure",
    icon: FileCheck2,
    light: "#0D6C54",
    dark: "#19C7A5",
    of: (r: Srf) => diffDays(r.invoiceDate, r.srfClosureDate),
  },
  {
    key: "sc" as const,
    label: "Service Confirmation Turnaround",
    from: "Closure → SC submission",
    icon: Timer,
    light: "#B97309",
    dark: "#E9B949",
    of: (r: Srf) => diffDays(r.srfClosureDate, r.scSubmissionDate),
  },
  {
    key: "payment" as const,
    label: "Payment Turnaround",
    from: "SC submission → Payment received",
    icon: Wallet,
    light: "#6B4C9A",
    dark: "#B79CE8",
    // Expected Payment Date is the only payment-side date a record carries,
    // and it is read only where the payment actually came in — the same rule
    // the dashboard's Payment Received curve follows.
    of: (r: Srf) => (isPaid(r) ? diffDays(r.scSubmissionDate, r.expectedPayment) : null),
  },
] as const;

type MetricKey = (typeof METRICS)[number]["key"];

type MonthStat = {
  month: string;
  days: Record<MetricKey, number | null>;
  invoiced: number;
  profit: number;
  margin: number | null;
  count: number;
};

export default function Performance() {
  return (
    <ClassicStyle>
      <PerformancePage />
    </ClassicStyle>
  );
}

function PerformancePage() {
  const p = useSheetPalette();
  const [selectedYear, setSelectedYear] = useState<string>(ALL);
  /** Contract ids, as strings — the filter's own values and the query's. */
  const [pickedContracts, setPickedContracts] = useState<string[]>([]);

  const { data, isLoading, refetch, isFetching } = useQuery<Srf[]>({
    queryKey: ["srfs", "performance"],
    queryFn: async () => {
      const r = await fetch("/api/contracts/srfs");
      if (!r.ok) throw new Error("Failed to load SRF records");
      return r.json();
    },
  });

  /**
   * The rings, from the dashboard's own endpoint rather than counted again
   * here: they are the same four rings that page shows, and two counts of one
   * thing that disagree are worse than one count in one place.
   */
  const contracts = useQuery<ContractOption[]>({
    queryKey: ["dashboard", "contracts", "performance"],
    queryFn: async () => {
      const r = await fetch("/api/dashboard/contracts");
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json();
    },
  });

  /** Master contracts only: an SRF belongs to one of these. */
  const contractOptions = useMemo(
    () =>
      (contracts.data ?? [])
        .filter((c) => c.parentContractId == null)
        .map((c) => ({
          value: String(c.id),
          label: [c.ctrNumber, c.description].filter(Boolean).join(" — ") || `#${c.id}`,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [contracts.data],
  );

  const donutQs = [
    selectedYear === ALL ? "" : `fromDate=${selectedYear}-01-01&toDate=${selectedYear}-12-31`,
    pickedContracts.length > 0 ? `contractId=${pickedContracts.join(",")}` : "",
  ]
    .filter(Boolean)
    .join("&");
  const donuts = useQuery<SummaryDonuts>({
    queryKey: ["dashboard", "commercial-summary", "performance", donutQs],
    queryFn: async () => {
      const r = await fetch(`/api/dashboard/commercial-summary?${donutQs}`);
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      return r.json();
    },
  });

  const yearOptions = useMemo(() => {
    const years = new Set<string>();
    (data ?? []).forEach((r) => {
      const y = extractYear(r.invoiceDate || r.srfDate || r.createdAt);
      if (y) years.add(y);
    });
    return [...years].sort((a, b) => b.localeCompare(a));
  }, [data]);

  const filtered = useMemo(() => {
    const rows = data ?? [];
    // Contract ids as numbers, to match what an SRF carries.
    const ids = new Set(pickedContracts.map(Number));
    return rows.filter((r) => {
      if (ids.size > 0 && !(r.parentContractId != null && ids.has(r.parentContractId)))
        return false;
      if (selectedYear === ALL) return true;
      return extractYear(r.invoiceDate || r.srfDate || r.createdAt) === selectedYear;
    });
  }, [data, selectedYear, pickedContracts]);

  /** Each measure's average and how many records it was taken from. */
  const org = useMemo(() => {
    const out = {} as Record<MetricKey, { avg: number | null; n: number }>;
    for (const m of METRICS) {
      const values = filtered
        .map((r) => m.of(r))
        .filter((v): v is number => v != null);
      out[m.key] = { avg: avg(values), n: values.length };
    }
    return out;
  }, [filtered]);

  const monthly = useMemo(() => {
    const map = new Map<
      string,
      { values: Record<MetricKey, number[]>; invoiced: number; profit: number; count: number }
    >();
    for (const r of filtered) {
      const month = toYearMonth(r.invoiceDate || r.srfDate || r.createdAt);
      if (!month) continue;
      let g = map.get(month);
      if (!g) {
        g = {
          values: { prep: [], submission: [], sc: [], payment: [] },
          invoiced: 0,
          profit: 0,
          count: 0,
        };
        map.set(month, g);
      }
      for (const m of METRICS) {
        const v = m.of(r);
        if (v != null) g.values[m.key].push(v);
      }
      g.invoiced += r.invoiceAmount ?? 0;
      g.profit += r.profit ?? 0;
      g.count++;
    }
    const out: MonthStat[] = [];
    map.forEach((g, month) => {
      out.push({
        month,
        days: {
          prep: avg(g.values.prep),
          submission: avg(g.values.submission),
          sc: avg(g.values.sc),
          payment: avg(g.values.payment),
        },
        invoiced: g.invoiced,
        profit: g.profit,
        margin: g.invoiced > 0 ? g.profit / g.invoiced : null,
        count: g.count,
      });
    });
    out.sort((a, b) => a.month.localeCompare(b.month));
    return out;
  }, [filtered]);

  /** The trend's rows, keyed by the cards' own labels so the legend matches. */
  const trend = useMemo(
    () =>
      monthly.map((m) => {
        const row: Record<string, string | number | null> = { month: m.month };
        for (const metric of METRICS) row[metric.label] = m.days[metric.key];
        return row;
      }),
    [monthly],
  );

  const colourOf = (m: (typeof METRICS)[number]) => (p.dark ? m.dark : m.light);
  const today = new Date().toLocaleDateString("en-GB");

  return (
    <div
      className="min-h-full dot-grid-bg"
      style={{ backgroundColor: p.page }}
    >
      <div className="max-w-[1900px] mx-auto p-5 space-y-4">
        {/* Title box and the scope line, as the dashboard runs them. */}
        <div className="flex flex-wrap items-center gap-2">
          <SheetPanel p={p} style={{ flex: "1 1 320px", padding: "10px 12px" }}>
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4" style={{ color: p.teal }} />
              <div>
                <p
                  className="text-sm font-bold leading-tight"
                  style={{ color: p.ink }}
                >
                  Performance Monitoring
                </p>
                <p className="text-[11px] leading-tight" style={{ color: p.muted }}>
                  How long each hand-off takes, from the end of the work to the money in.
                </p>
              </div>
            </div>
          </SheetPanel>

          <div className="flex items-center gap-2">
            <ContractFilter
              options={contractOptions}
              selected={pickedContracts}
              onChange={setPickedContracts}
              muted={p.muted}
              ink={p.ink}
              panel={p.panel}
              line={p.line}
            />
            <Select value={selectedYear} onValueChange={setSelectedYear}>
              <SelectTrigger className="h-8 w-[150px] text-xs">
                <SelectValue placeholder="All years" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL} className="text-xs">
                  All years
                </SelectItem>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={y} className="text-xs">
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-[11px]"
              onClick={() => {
                void refetch();
                void donuts.refetch();
              }}
              disabled={isFetching}
            >
              <RefreshCw className={`h-3 w-3 ${isFetching ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <div
              className="flex items-center gap-1.5 text-[11px] border rounded-md px-2.5 py-1.5"
              style={{ borderColor: p.line, color: p.muted, backgroundColor: p.panel }}
            >
              <Calendar className="h-3 w-3" /> {today}
            </div>
          </div>
        </div>

        <Tabs defaultValue="overview" className="w-full">
          <TabsList className="h-9">
            <TabsTrigger value="overview" className="text-xs px-3">
              Overview
            </TabsTrigger>
            <TabsTrigger value="monthly" className="text-xs px-3">
              Monthly Breakdown
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="mt-3 space-y-3">
            {/* The four turnarounds, in the dashboard's money-card treatment. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
              {METRICS.map((m) => (
                <div key={m.key}>
                  <SheetMoneyCard
                    p={p}
                    label={`${m.label} (${m.from})`}
                    value={isLoading ? "…" : fmtDays(org[m.key]?.avg)}
                    icon={m.icon}
                  />
                  <p className="text-[10px] mt-1 text-center" style={{ color: p.muted }}>
                    {isLoading
                      ? " "
                      : `average of ${org[m.key]?.n.toLocaleString("en-MY")} SRF${
                          org[m.key]?.n === 1 ? "" : "s"
                        } with both dates`}
                  </p>
                </div>
              ))}
            </div>

            {/* The dashboard's own status rings, on its own figures. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {donuts.data ? (
                <>
                  <SheetPanel p={p}>
                    <SheetDonut p={p} title="SRF Status" data={donuts.data.srfStatusDonut} height={196} />
                  </SheetPanel>
                  <SheetPanel p={p}>
                    <SheetDonut
                      p={p}
                      title="CWC Submission Status"
                      data={donuts.data.cwcStatusDonut}
                      height={196}
                    />
                  </SheetPanel>
                  <SheetPanel p={p}>
                    <SheetDonut
                      p={p}
                      title="SC Submission Status"
                      data={donuts.data.scStatusDonut}
                      height={196}
                    />
                  </SheetPanel>
                  <SheetPanel p={p}>
                    <SheetDonut
                      p={p}
                      title="Payment Status"
                      data={donuts.data.paymentStatusDonut}
                      height={196}
                    />
                  </SheetPanel>
                </>
              ) : (
                Array.from({ length: 4 }).map((_, i) => (
                  <SheetPanel key={i} p={p}>
                    <Skeleton className="h-[196px] w-full" />
                  </SheetPanel>
                ))
              )}
            </div>

            {/* The trend, on the same four measures and the same colours. */}
            <SheetPanel p={p}>
              <SheetPanelTitle p={p}>Workflow Speed Trend (days)</SheetPanelTitle>
              {isLoading ? (
                <Skeleton className="h-[300px] w-full" />
              ) : trend.length === 0 ? (
                <p className="text-xs py-24 text-center" style={{ color: p.muted }}>
                  Not enough dated records for a trend.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={trend} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="2 3" stroke={p.line} vertical={false} />
                    <XAxis
                      dataKey="month"
                      tick={{ fontSize: 10, fill: p.muted }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={12}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: p.muted }}
                      tickLine={false}
                      axisLine={false}
                      width={40}
                      tickFormatter={(v: number) => `${v}d`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: p.panel,
                        border: `1px solid ${p.line}`,
                        borderRadius: 8,
                        fontSize: 11,
                        color: p.ink,
                      }}
                      formatter={(v: number, name: string) => [`${v.toFixed(1)} days`, name]}
                    />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    {METRICS.map((m) => (
                      <Line
                        key={m.key}
                        type="monotone"
                        dataKey={m.label}
                        stroke={colourOf(m)}
                        strokeWidth={2}
                        dot={{ r: 2.5 }}
                        connectNulls
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              )}
            </SheetPanel>

            <div
              className="flex items-start gap-2 text-[11px] rounded-lg p-3"
              style={{ backgroundColor: p.panel, border: `1px solid ${p.line}`, color: p.muted }}
            >
              <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <p>
                <span className="font-medium" style={{ color: p.ink }}>
                  How each figure is measured:
                </span>{" "}
                {METRICS.map((m) => `${m.label} = ${m.from}`).join(". ")}. Payment reads the
                Expected Payment Date, and only on SRFs whose payment has been received —
                it is the one payment-side date a record carries. A record missing either
                date of a pair is left out of that average rather than counted as zero, and
                the rings above are the dashboard's own, on its own figures.
              </p>
            </div>
          </TabsContent>

          <TabsContent value="monthly" className="mt-3">
            <SheetPanel p={p} style={{ padding: 0 }}>
              <div className="px-4 py-3 border-b" style={{ borderColor: p.line }}>
                <p className="text-sm font-semibold" style={{ color: p.ink }}>
                  Monthly Breakdown
                </p>
                <p className="text-[11px] mt-0.5" style={{ color: p.muted }}>
                  Average days over the records in that month carrying both dates of a pair.
                  Months are the invoice month, falling back to the SRF or creation month.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr
                      className="text-[10px] uppercase tracking-wide border-b"
                      style={{ color: p.muted, borderColor: p.line }}
                    >
                      <th className="text-left font-medium px-4 py-2.5">Month</th>
                      <th className="text-right font-medium px-3 py-2.5">SRFs</th>
                      {METRICS.map((m) => (
                        <th key={m.key} className="text-right font-medium px-3 py-2.5" title={m.from}>
                          {m.label.replace(" Turnaround", "")}
                        </th>
                      ))}
                      <th className="text-right font-medium px-3 py-2.5">Invoiced</th>
                      <th className="text-right font-medium px-3 py-2.5">Profit</th>
                      <th className="text-right font-medium px-4 py-2.5">Margin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoading ? (
                      Array.from({ length: 6 }).map((_, i) => (
                        <tr key={i} className="border-b" style={{ borderColor: p.line }}>
                          <td className="px-4 py-3" colSpan={9}>
                            <Skeleton className="h-4 w-full" />
                          </td>
                        </tr>
                      ))
                    ) : monthly.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center" style={{ color: p.muted }}>
                          No records for this period.
                        </td>
                      </tr>
                    ) : (
                      [...monthly].reverse().map((m) => (
                        <tr
                          key={m.month}
                          className="border-b hover:bg-muted/30 transition-colors"
                          style={{ borderColor: p.line }}
                        >
                          <td className="px-4 py-2.5 font-medium" style={{ color: p.ink }}>
                            {m.month}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums" style={{ color: p.ink }}>
                            {m.count}
                          </td>
                          {METRICS.map((metric) => (
                            <td
                              key={metric.key}
                              className="px-3 py-2.5 text-right tabular-nums"
                              style={{ color: p.muted }}
                            >
                              {fmtDays(m.days[metric.key])}
                            </td>
                          ))}
                          <td className="px-3 py-2.5 text-right tabular-nums" style={{ color: p.ink }}>
                            {formatMYRCompact(m.invoiced)}
                          </td>
                          <td
                            className="px-3 py-2.5 text-right tabular-nums"
                            style={{ color: m.profit >= 0 ? p.teal : undefined }}
                          >
                            {formatMYRCompact(m.profit)}
                          </td>
                          <td
                            className="px-4 py-2.5 text-right tabular-nums font-medium"
                            style={{ color: p.ink }}
                          >
                            {m.margin != null ? `${(m.margin * 100).toFixed(1)}%` : "—"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </SheetPanel>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
