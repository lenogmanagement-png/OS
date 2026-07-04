import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer, ComposedChart, BarChart, Bar, Line,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from "recharts";
import {
  Gauge, RefreshCw, Timer, FileCheck2, ReceiptText, Wallet, TrendingUp, Info,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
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
const TOP_N = 12;

function parseISO(s: string | null): Date | null {
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return isNaN(d.getTime()) ? null : d;
}

// Whole-day difference between two ISO date strings. Returns null when either
// date is missing/invalid, or when the span is negative (bad data entry).
function diffDays(a: string | null, b: string | null): number | null {
  const d1 = parseISO(a), d2 = parseISO(b);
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

function shortName(s: string): string {
  return s.length > 10 ? s.slice(0, 9) + "…" : s;
}

type StaffStat = {
  staff: string;
  count: number;
  srfDays: number | null;
  scDays: number | null;
  invDays: number | null;
  payDays: number | null;
  mcsRate: number;
  cwcRate: number;
  invoiced: number;
  cost: number;
  profit: number;
  margin: number | null;
};

type SortKey = "count" | "srf" | "sc" | "inv" | "margin" | "profit";

const SORT_LABELS: Record<SortKey, string> = {
  count: "SRFs handled",
  srf: "SRF turnaround (fastest)",
  sc: "Service Confirmation (fastest)",
  inv: "Invoice turnaround (fastest)",
  margin: "Profit margin (highest)",
  profit: "Total profit (highest)",
};

// Sort so "better" is always on top: durations ascending (nulls last),
// everything else descending.
function ascNullsLast(a: number | null, b: number | null): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a - b;
}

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
  const [sortKey, setSortKey] = useState<SortKey>("count");

  const yearOptions = useMemo(() => {
    const years = new Set<string>();
    (data ?? []).forEach((r) => {
      const y = extractYear(r.srfDate || r.invoiceDate || r.createdAt);
      if (y) years.add(y);
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [data]);

  const filtered = useMemo(() => {
    const rows = data ?? [];
    if (selectedYear === ALL) return rows;
    return rows.filter(
      (r) => extractYear(r.srfDate || r.invoiceDate || r.createdAt) === selectedYear,
    );
  }, [data, selectedYear]);

  const stats = useMemo(() => {
    const groups = new Map<string, Srf[]>();
    filtered.forEach((r) => {
      const key = (r.requester || "").trim() || "Unassigned";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    });

    const out: StaffStat[] = [];
    groups.forEach((rows, staff) => {
      const srf = rows.map((r) => diffDays(r.srfDate, r.invoiceDate)).filter((n): n is number => n != null);
      const sc = rows.map((r) => diffDays(r.dateEnd, r.scSubmissionDate)).filter((n): n is number => n != null);
      const inv = rows.map((r) => diffDays(r.dateEnd, r.invoiceDate)).filter((n): n is number => n != null);
      const pay = rows.map((r) => diffDays(r.invoiceDate, r.erpDate)).filter((n): n is number => n != null);
      const mcsOk = rows.filter((r) => r.mcsDocStatus === "Signed" || r.mcsDocStatus === "Approved").length;
      const cwcOk = rows.filter((r) => r.cwcApproval === "Yes").length;
      const invoiced = rows.reduce((a, r) => a + (r.invoiceAmount ?? 0), 0);
      const cost = rows.reduce((a, r) => a + (r.totalCost ?? 0), 0);
      const profit = rows.reduce((a, r) => a + (r.profit ?? 0), 0);
      out.push({
        staff,
        count: rows.length,
        srfDays: avg(srf),
        scDays: avg(sc),
        invDays: avg(inv),
        payDays: avg(pay),
        mcsRate: rows.length ? mcsOk / rows.length : 0,
        cwcRate: rows.length ? cwcOk / rows.length : 0,
        invoiced,
        cost,
        profit,
        margin: invoiced > 0 ? profit / invoiced : null,
      });
    });
    return out;
  }, [filtered]);

  const sortedStats = useMemo(() => {
    const s = [...stats];
    switch (sortKey) {
      case "srf": s.sort((a, b) => ascNullsLast(a.srfDays, b.srfDays)); break;
      case "sc": s.sort((a, b) => ascNullsLast(a.scDays, b.scDays)); break;
      case "inv": s.sort((a, b) => ascNullsLast(a.invDays, b.invDays)); break;
      case "margin": s.sort((a, b) => (b.margin ?? -Infinity) - (a.margin ?? -Infinity)); break;
      case "profit": s.sort((a, b) => b.profit - a.profit); break;
      default: s.sort((a, b) => b.count - a.count);
    }
    return s;
  }, [stats, sortKey]);

  const org = useMemo(() => {
    const srf: number[] = [], sc: number[] = [], inv: number[] = [], pay: number[] = [];
    let invoiced = 0, profit = 0;
    filtered.forEach((r) => {
      const a = diffDays(r.srfDate, r.invoiceDate); if (a != null) srf.push(a);
      const b = diffDays(r.dateEnd, r.scSubmissionDate); if (b != null) sc.push(b);
      const c = diffDays(r.dateEnd, r.invoiceDate); if (c != null) inv.push(c);
      const d = diffDays(r.invoiceDate, r.erpDate); if (d != null) pay.push(d);
      invoiced += r.invoiceAmount ?? 0;
      profit += r.profit ?? 0;
    });
    return {
      srf: avg(srf), sc: avg(sc), inv: avg(inv), pay: avg(pay),
      margin: invoiced > 0 ? profit / invoiced : null,
      invoiced, profit,
      staff: stats.length,
    };
  }, [filtered, stats]);

  const turnaroundData = useMemo(
    () =>
      [...stats]
        .sort((a, b) => b.count - a.count)
        .slice(0, TOP_N)
        .map((s) => ({
          staff: shortName(s.staff),
          full: s.staff,
          SRF: s.srfDays,
          "Service Conf.": s.scDays,
          Invoice: s.invDays,
          Payment: s.payDays,
        })),
    [stats],
  );

  const costingData = useMemo(
    () =>
      [...stats]
        .sort((a, b) => b.invoiced - a.invoiced)
        .slice(0, TOP_N)
        .map((s) => ({
          staff: shortName(s.staff),
          full: s.staff,
          Cost: Math.round(s.cost),
          Profit: Math.round(s.profit),
          Margin: s.margin != null ? +(s.margin * 100).toFixed(1) : null,
        })),
    [stats],
  );

  const kpis = [
    { label: "Avg SRF Turnaround", sub: "SRF → Invoice", value: fmtDays(org.srf), icon: Timer, color: CHART_COLORS.blue },
    { label: "Avg Service Confirmation", sub: "Job End → SC", value: fmtDays(org.sc), icon: FileCheck2, color: CHART_COLORS.purple },
    { label: "Avg Invoice Turnaround", sub: "Job End → Invoice", value: fmtDays(org.inv), icon: ReceiptText, color: CHART_COLORS.green },
    { label: "Avg Payment", sub: "Invoice → ERP", value: fmtDays(org.pay), icon: Wallet, color: CHART_COLORS.pink },
  ];

  return (
    <div className="p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <Gauge className="h-6 w-6 text-[#0C7159]" />
            Performance Monitoring
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Review how quickly staff move SRFs through the workflow, plus costing vs. profit margin.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`h-4 w-4 mr-1.5 ${isFetching ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground tracking-wide">YEAR</span>
            <Select value={selectedYear} onValueChange={setSelectedYear}>
              <SelectTrigger className="h-9 w-[160px] text-xs">
                <SelectValue placeholder="All years" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL} className="text-xs">All years</SelectItem>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={y} className="text-xs">{y}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground tracking-wide">RANK STAFF BY</span>
            <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
              <SelectTrigger className="h-9 w-[240px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                  <SelectItem key={k} value={k} className="text-xs">{SORT_LABELS[k]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="ml-auto text-xs text-muted-foreground">
            {isLoading ? "Loading…" : `${org.staff} staff · ${filtered.length} SRFs`}
          </div>
        </CardContent>
      </Card>

      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">{k.label}</span>
                <k.icon className="h-4 w-4" style={{ color: k.color }} />
              </div>
              {isLoading ? (
                <Skeleton className="h-8 w-20 mt-2" />
              ) : (
                <div className="text-2xl font-semibold mt-1" style={{ color: k.color }}>{k.value}</div>
              )}
              <div className="text-[11px] text-muted-foreground mt-0.5">{k.sub}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Turnaround per staff */}
        <Card>
          <CardContent className="p-4">
            <h2 className="text-sm font-semibold flex items-center gap-1.5 mb-3">
              <Timer className="h-4 w-4 text-[#0C7159]" />
              Average Turnaround by Staff (days)
            </h2>
            {isLoading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={turnaroundData} margin={{ left: -8, right: 8, top: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eee" />
                  <XAxis dataKey="staff" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} interval={0} angle={-30} textAnchor="end" height={50} />
                  <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(v: number) => [`${v.toFixed(1)} d`, ""]} labelFormatter={(_, p) => p?.[0]?.payload?.full ?? ""} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="SRF" fill={CHART_COLORS.blue} radius={[3, 3, 0, 0]} />
                  <Bar dataKey="Service Conf." fill={CHART_COLORS.purple} radius={[3, 3, 0, 0]} />
                  <Bar dataKey="Invoice" fill={CHART_COLORS.green} radius={[3, 3, 0, 0]} />
                  <Bar dataKey="Payment" fill={CHART_COLORS.pink} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Costing vs profit margin */}
        <Card>
          <CardContent className="p-4">
            <h2 className="text-sm font-semibold flex items-center gap-1.5 mb-3">
              <TrendingUp className="h-4 w-4 text-[#0C7159]" />
              Costing vs. Profit Margin by Staff
            </h2>
            {isLoading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <ComposedChart data={costingData} margin={{ left: -4, right: -4, top: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eee" />
                  <XAxis dataKey="staff" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} interval={0} angle={-30} textAnchor="end" height={50} />
                  <YAxis yAxisId="left" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} tickFormatter={(v) => formatMYRCompact(v).replace("RM ", "")} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} tickFormatter={(v) => `${v}%`} />
                  <Tooltip
                    formatter={(v: number, name) => name === "Margin" ? [`${v}%`, "Margin"] : [formatMYR(v), name]}
                    labelFormatter={(_, p) => p?.[0]?.payload?.full ?? ""}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar yAxisId="left" dataKey="Cost" fill={CHART_COLORS.red} radius={[3, 3, 0, 0]} />
                  <Bar yAxisId="left" dataKey="Profit" fill={CHART_COLORS.green} radius={[3, 3, 0, 0]} />
                  <Line yAxisId="right" type="monotone" dataKey="Margin" stroke={CHART_COLORS.blue} strokeWidth={2} dot={{ r: 3 }} connectNulls />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Staff table */}
      <Card>
        <CardContent className="p-0">
          <div className="p-4 pb-3 border-b">
            <h2 className="text-sm font-semibold">Staff Performance Detail</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Durations are average days over records where both dates exist. MCS &amp; CWC show approval completion rates.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[11px] uppercase tracking-wide text-muted-foreground border-b bg-muted/30">
                  <th className="text-left font-medium px-4 py-2.5">Staff</th>
                  <th className="text-right font-medium px-3 py-2.5">SRFs</th>
                  <th className="text-right font-medium px-3 py-2.5">SRF T/A</th>
                  <th className="text-right font-medium px-3 py-2.5">Service Conf.</th>
                  <th className="text-right font-medium px-3 py-2.5">Invoice T/A</th>
                  <th className="text-right font-medium px-3 py-2.5">Payment</th>
                  <th className="text-right font-medium px-3 py-2.5">MCS</th>
                  <th className="text-right font-medium px-3 py-2.5">CWC</th>
                  <th className="text-right font-medium px-3 py-2.5">Invoiced</th>
                  <th className="text-right font-medium px-3 py-2.5">Profit</th>
                  <th className="text-right font-medium px-4 py-2.5">Margin</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i} className="border-b">
                      <td className="px-4 py-3" colSpan={11}><Skeleton className="h-4 w-full" /></td>
                    </tr>
                  ))
                ) : sortedStats.length === 0 ? (
                  <tr><td colSpan={11} className="px-4 py-10 text-center text-muted-foreground">No records for this period.</td></tr>
                ) : (
                  sortedStats.map((s) => (
                    <tr key={s.staff} className="border-b hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-2.5 font-medium">{s.staff}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.count}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{fmtDays(s.srfDays)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{fmtDays(s.scDays)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{fmtDays(s.invDays)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{fmtDays(s.payDays)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtPct(s.mcsRate)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtPct(s.cwcRate)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatMYRCompact(s.invoiced)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums" style={{ color: s.profit >= 0 ? CHART_COLORS.green : CHART_COLORS.red }}>{formatMYRCompact(s.profit)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium">{s.margin != null ? `${(s.margin * 100).toFixed(1)}%` : "—"}</td>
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
          <span className="font-medium text-foreground">How metrics are measured:</span>{" "}
          <b>SRF T/A</b> = SRF date → Invoice date. <b>Service Conf.</b> = Job End → SC submission.
          <b> Invoice T/A</b> = Job End → Invoice date. <b>Payment</b> = Invoice date → ERP date.
          Staff are grouped by <b>Requester</b>. <b>MCS</b> shows the share of SRFs with a signed/approved MCS doc, and{" "}
          <b>CWC</b> the share with CWC approval — these are captured as statuses, not dates, so their approval
          <em> speed</em> isn&apos;t tracked yet. Costing uses total cost (incl. misc %), and margin = profit ÷ invoiced.
        </p>
      </div>
    </div>
  );
}
