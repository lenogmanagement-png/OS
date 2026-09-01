import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  ComposedChart,
  LineChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { legendCaps } from "@/lib/chart-palette";
import {
  Gauge,
  RefreshCw,
  Timer,
  FileCheck2,
  ReceiptText,
  Wallet,
  TrendingUp,
  Info,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMYR, formatMYRCompact, CHART_COLORS } from "@/lib/format";

type Srf = {
  id: number;
  requester: string | null;
  srfDate: string | null;
  dateEnd: string | null;
  scSubmissionDate: string | null;
  invoiceDate: string | null;
  erpDate: string | null;
  mcsDocStatus: string | null;
  cwcApproval: string | null;
  invoiceAmount: number | null;
  totalCost: number | null;
  profit: number | null;
  createdAt: string | null;
};

const ALL = "__all__";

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

// Whole-day difference between two ISO date strings. Returns null when either
// date is missing/invalid, or when the span is negative (bad data entry).
function diffDays(a: string | null, b: string | null): number | null {
  const d1 = parseISO(a),
    d2 = parseISO(b);
  if (!d1 || !d2) return null;
  const days = Math.round((d2.getTime() - d1.getTime()) / 86_400_000);
  return days >= 0 ? days : null;
}

function extractYear(s: string | null): string | null {
  if (!s) return null;
  const m = s.match(/(\d{4})/);
  return m ? m[1] : null;
}

function avg(nums: number[]): number | null {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function fmtDays(v: number | null | undefined): string {
  return v == null ? "—" : `${v.toFixed(1)}d`;
}

function fmtPct(v: number | null | undefined): string {
  return v == null ? "—" : `${Math.round(v * 100)}%`;
}

type MonthStat = {
  month: string;
  srfDays: number | null;
  scDays: number | null;
  invDays: number | null;
  payDays: number | null;
  invoiced: number;
  cost: number;
  profit: number;
  margin: number | null;
  count: number;
};

export default function Performance() {
  const { data, isLoading, refetch, isFetching } = useQuery<Srf[]>({
    queryKey: ["srfs", "performance"],
    queryFn: async () => {
      const r = await fetch("/api/contracts/srfs");
      if (!r.ok) throw new Error("Failed to load SRF records");
      return r.json();
    },
  });

  const [selectedYear, setSelectedYear] = useState<string>(ALL);

  const yearOptions = useMemo(() => {
    const years = new Set<string>();
    (data ?? []).forEach((r) => {
      const y = extractYear(r.invoiceDate || r.srfDate || r.createdAt);
      if (y) years.add(y);
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [data]);

  const filtered = useMemo(() => {
    const rows = data ?? [];
    if (selectedYear === ALL) return rows;
    return rows.filter(
      (r) =>
        extractYear(r.invoiceDate || r.srfDate || r.createdAt) === selectedYear,
    );
  }, [data, selectedYear]);

  const org = useMemo(() => {
    const srf: number[] = [],
      sc: number[] = [],
      inv: number[] = [],
      pay: number[] = [];
    let invoiced = 0,
      profit = 0;
    let mcsOk = 0,
      cwcOk = 0;
    filtered.forEach((r) => {
      const a = diffDays(r.srfDate, r.invoiceDate);
      if (a != null) srf.push(a);
      const b = diffDays(r.dateEnd, r.scSubmissionDate);
      if (b != null) sc.push(b);
      const c = diffDays(r.dateEnd, r.invoiceDate);
      if (c != null) inv.push(c);
      const d = diffDays(r.invoiceDate, r.erpDate);
      if (d != null) pay.push(d);
      invoiced += r.invoiceAmount ?? 0;
      profit += r.profit ?? 0;
      if (r.mcsDocStatus === "Signed" || r.mcsDocStatus === "Approved") mcsOk++;
      if (r.cwcApproval === "Yes") cwcOk++;
    });
    return {
      srf: avg(srf),
      sc: avg(sc),
      inv: avg(inv),
      pay: avg(pay),
      margin: invoiced > 0 ? profit / invoiced : null,
      invoiced,
      profit,
      mcsRate: filtered.length ? mcsOk / filtered.length : 0,
      cwcRate: filtered.length ? cwcOk / filtered.length : 0,
    };
  }, [filtered]);

  const monthly = useMemo(() => {
    const map = new Map<
      string,
      {
        srf: number[];
        sc: number[];
        inv: number[];
        pay: number[];
        invoiced: number;
        cost: number;
        profit: number;
        count: number;
      }
    >();
    filtered.forEach((r) => {
      const month = toYearMonth(r.invoiceDate || r.srfDate || r.createdAt);
      if (!month) return;
      if (!map.has(month))
        map.set(month, {
          srf: [],
          sc: [],
          inv: [],
          pay: [],
          invoiced: 0,
          cost: 0,
          profit: 0,
          count: 0,
        });
      const g = map.get(month)!;
      const a = diffDays(r.srfDate, r.invoiceDate);
      if (a != null) g.srf.push(a);
      const b = diffDays(r.dateEnd, r.scSubmissionDate);
      if (b != null) g.sc.push(b);
      const c = diffDays(r.dateEnd, r.invoiceDate);
      if (c != null) g.inv.push(c);
      const d = diffDays(r.invoiceDate, r.erpDate);
      if (d != null) g.pay.push(d);
      g.invoiced += r.invoiceAmount ?? 0;
      g.cost += r.totalCost ?? 0;
      g.profit += r.profit ?? 0;
      g.count++;
    });
    const out: MonthStat[] = [];
    map.forEach((g, month) => {
      out.push({
        month,
        srfDays: avg(g.srf),
        scDays: avg(g.sc),
        invDays: avg(g.inv),
        payDays: avg(g.pay),
        invoiced: g.invoiced,
        cost: g.cost,
        profit: g.profit,
        margin: g.invoiced > 0 ? g.profit / g.invoiced : null,
        count: g.count,
      });
    });
    out.sort((a, b) => a.month.localeCompare(b.month));
    return out;
  }, [filtered]);

  const turnaroundTrend = useMemo(
    () =>
      monthly.map((m) => ({
        month: m.month,
        SRF: m.srfDays,
        "Service Conf.": m.scDays,
        Invoice: m.invDays,
        Payment: m.payDays,
      })),
    [monthly],
  );

  const profitTrend = useMemo(
    () =>
      monthly.map((m) => ({
        month: m.month,
        Invoiced: Math.round(m.invoiced),
        Profit: Math.round(m.profit),
        Margin: m.margin != null ? +(m.margin * 100).toFixed(1) : null,
      })),
    [monthly],
  );

  const kpis = [
    {
      label: "Avg SRF Turnaround",
      sub: "SRF → Invoice",
      value: fmtDays(org.srf),
      icon: Timer,
      color: CHART_COLORS.blue,
    },
    {
      label: "Avg Service Confirmation",
      sub: "Job End → SC",
      value: fmtDays(org.sc),
      icon: FileCheck2,
      color: CHART_COLORS.rose,
    },
    {
      label: "Avg Invoice Turnaround",
      sub: "Job End → Invoice",
      value: fmtDays(org.inv),
      icon: ReceiptText,
      color: CHART_COLORS.amber,
    },
    {
      label: "Avg Payment",
      sub: "Invoice → ERP",
      value: fmtDays(org.pay),
      icon: Wallet,
      color: CHART_COLORS.emerald,
    },
  ];

  return (
    <div className="p-6 space-y-5 max-w-[1900px] mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <Gauge className="h-5 w-5 text-primary" />
            Performance Monitoring
          </h1>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Track the Operation Department's overall workflow speed,
            documentation completion, and profitability.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => refetch()}
          disabled={isFetching}
        >
          <RefreshCw
            className={`h-4 w-4 mr-1.5 ${isFetching ? "animate-spin" : ""}`}
          />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground tracking-wide">
              YEAR
            </span>
            <Select value={selectedYear} onValueChange={setSelectedYear}>
              <SelectTrigger className="h-9 w-[160px] text-xs">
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
          </div>
          <div className="ml-auto text-xs text-muted-foreground">
            {isLoading ? "Loading…" : `${filtered.length} SRFs`}
          </div>
        </CardContent>
      </Card>

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="bg-card border border-border rounded-lg p-4 relative overflow-hidden flex flex-col justify-between h-[84px]"
          >
            <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-primary rounded-l-lg" />
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                {k.label}
              </span>
              <k.icon className="h-3.5 w-3.5 text-muted-foreground/60" />
            </div>
            {isLoading ? (
              <Skeleton className="h-6 w-20 mt-1" />
            ) : (
              <div className="text-xl font-bold" style={{ color: k.color }}>
                {k.value}
              </div>
            )}
            <div className="text-[11px] text-muted-foreground">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Documentation completion row */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-card border border-border rounded-lg p-4 relative overflow-hidden flex flex-col justify-between h-[84px]">
          <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-primary rounded-l-lg" />
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Manpower Control Sheet Completion Rate
            </span>
            <FileCheck2 className="h-3.5 w-3.5 text-muted-foreground/60" />
          </div>
          {isLoading ? (
            <Skeleton className="h-6 w-16 mt-1" />
          ) : (
            <div
              className="text-xl font-bold"
              style={{ color: CHART_COLORS.blue }}
            >
              {fmtPct(org.mcsRate)}
            </div>
          )}
        </div>
        <div className="bg-card border border-border rounded-lg p-4 relative overflow-hidden flex flex-col justify-between h-[84px]">
          <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-primary rounded-l-lg" />
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              CWC Completion Rate
            </span>
            <ReceiptText className="h-3.5 w-3.5 text-muted-foreground/60" />
          </div>
          {isLoading ? (
            <Skeleton className="h-6 w-16 mt-1" />
          ) : (
            <div
              className="text-xl font-bold"
              style={{ color: CHART_COLORS.rose }}
            >
              {fmtPct(org.cwcRate)}
            </div>
          )}
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Turnaround trend */}
        <Card>
          <CardContent className="p-4">
            <h2 className="text-sm font-semibold flex items-center gap-1.5 mb-3">
              <Timer className="h-4 w-4 text-primary" />
              Workflow Speed Trend (days)
            </h2>
            {isLoading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : turnaroundTrend.length === 0 ? (
              <div className="h-[280px] flex items-center justify-center text-sm text-muted-foreground">
                Not enough dated records for a trend.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <LineChart
                  data={turnaroundTrend}
                  margin={{ left: 4, right: 16, top: 4, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="hsl(var(--border))"
                  />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    formatter={(v: number) => [`${v.toFixed(1)} d`, ""]}
                  />
                  <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                  <Line
                    type="monotone"
                    dataKey="SRF"
                    stroke={CHART_COLORS.blue}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="Service Conf."
                    stroke={CHART_COLORS.rose}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="Invoice"
                    stroke={CHART_COLORS.amber}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="Payment"
                    stroke={CHART_COLORS.emerald}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Profit trend */}
        <Card>
          <CardContent className="p-4">
            <h2 className="text-sm font-semibold flex items-center gap-1.5 mb-3">
              <TrendingUp className="h-4 w-4 text-primary" />
              Profitability Trend by Month
            </h2>
            {isLoading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : profitTrend.length === 0 ? (
              <div className="h-[280px] flex items-center justify-center text-sm text-muted-foreground">
                Not enough dated records for a trend.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <ComposedChart
                  data={profitTrend}
                  margin={{ left: 4, right: 16, top: 4, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="hsl(var(--border))"
                  />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    tick={{ fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) =>
                      formatMYRCompact(v).replace("RM ", "")
                    }
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tick={{ fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <Tooltip
                    formatter={(v: number, name) =>
                      name === "Margin"
                        ? [`${v}%`, "Margin"]
                        : [formatMYR(v), name]
                    }
                  />
                  <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    yAxisId="left"
                    dataKey="Invoiced"
                    fill={CHART_COLORS.blue}
                    radius={[3, 3, 0, 0]}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="Profit"
                    fill={CHART_COLORS.rose}
                    radius={[3, 3, 0, 0]}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="Margin"
                    stroke={CHART_COLORS.emerald}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Monthly detail table */}
      <Card>
        <CardContent className="p-0">
          <div className="p-4 pb-3 border-b">
            <h2 className="text-sm font-semibold">Monthly Breakdown</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Durations are average days over records where both dates exist in
              that month.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[11px] uppercase tracking-wide text-muted-foreground border-b bg-muted/30">
                  <th className="text-left font-medium px-4 py-2.5">Month</th>
                  <th className="text-right font-medium px-3 py-2.5">SRFs</th>
                  <th className="text-right font-medium px-3 py-2.5">
                    SRF T/A
                  </th>
                  <th className="text-right font-medium px-3 py-2.5">
                    Service Conf.
                  </th>
                  <th className="text-right font-medium px-3 py-2.5">
                    Invoice T/A
                  </th>
                  <th className="text-right font-medium px-3 py-2.5">
                    Payment
                  </th>
                  <th className="text-right font-medium px-3 py-2.5">
                    Invoiced
                  </th>
                  <th className="text-right font-medium px-3 py-2.5">Profit</th>
                  <th className="text-right font-medium px-4 py-2.5">Margin</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i} className="border-b">
                      <td className="px-4 py-3" colSpan={9}>
                        <Skeleton className="h-4 w-full" />
                      </td>
                    </tr>
                  ))
                ) : monthly.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-10 text-center text-muted-foreground"
                    >
                      No records for this period.
                    </td>
                  </tr>
                ) : (
                  [...monthly].reverse().map((m) => (
                    <tr
                      key={m.month}
                      className="border-b hover:bg-muted/30 transition-colors"
                    >
                      <td className="px-4 py-2.5 font-medium">{m.month}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {m.count}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                        {fmtDays(m.srfDays)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                        {fmtDays(m.scDays)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                        {fmtDays(m.invDays)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                        {fmtDays(m.payDays)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatMYRCompact(m.invoiced)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right tabular-nums ${m.profit >= 0 ? "text-primary" : "text-destructive"}`}
                      >
                        {formatMYRCompact(m.profit)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                        {m.margin != null
                          ? `${(m.margin * 100).toFixed(1)}%`
                          : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Metric definitions */}
      <div className="flex items-start gap-2 text-xs text-muted-foreground bg-muted/40 rounded-lg p-3">
        <Info className="h-4 w-4 mt-0.5 shrink-0" />
        <p>
          <span className="font-medium text-foreground">
            How metrics are measured:
          </span>{" "}
          <b>SRF T/A</b> = SRF date → Invoice date. <b>Service Conf.</b> = Job
          End → SC submission.
          <b> Invoice T/A</b> = Job End → Invoice date. <b>Payment</b> = Invoice
          date → ERP date. Records are grouped by invoice month (or SRF/creation
          month as fallback). <b>Manpower Control Sheet</b> shows the share of
          SRFs with a signed/approved Manpower Control Sheet doc, and <b>CWC</b>{" "}
          the share with CWC approval — these are captured as statuses, not
          dates, so their approval
          <em> speed</em> isn&apos;t tracked yet. Costing uses total cost (incl.
          misc %), and margin = profit ÷ invoiced.
        </p>
      </div>
    </div>
  );
}
