import { useMemo, useState } from "react";
import {
  ResponsiveContainer, Tooltip, Legend, CartesianGrid, XAxis, YAxis,
  BarChart, Bar, LineChart, Line, ComposedChart, PieChart, Pie, Cell,
} from "recharts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { srfStatus, type SrfStatus } from "@/lib/srf-stages";

const ALL = "__all__";

const COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
  "hsl(var(--primary))",
];

const STATUS_COLORS: Record<SrfStatus, string> = {
  Ongoing: "hsl(var(--chart-3))",
  Closed: "hsl(var(--chart-1))",
  Cancelled: "hsl(var(--chart-4))",
};

const MONTHS = [
  { v: "1", l: "January" }, { v: "2", l: "February" }, { v: "3", l: "March" },
  { v: "4", l: "April" }, { v: "5", l: "May" }, { v: "6", l: "June" },
  { v: "7", l: "July" }, { v: "8", l: "August" }, { v: "9", l: "September" },
  { v: "10", l: "October" }, { v: "11", l: "November" }, { v: "12", l: "December" },
];

const MYR = (n: number | null | undefined) =>
  n == null ? "RM 0" : "RM " + Math.round(n).toLocaleString("en-MY");

const parseDate = (d?: string | null): Date | null => {
  if (!d) return null;
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return null;
  // Guard against data-entry artifacts (e.g. year 2000) that stretch chart axes.
  const y = dt.getFullYear();
  return y < 2015 || y > 2100 ? null : dt;
};

const monthKey = (d?: string | null): string | null => {
  const dt = parseDate(d);
  return dt ? `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}` : null;
};

const monthLabel = (key: string): string => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-MY", { month: "short", year: "2-digit" });
};

// Representative date for a record when a single anchor is needed.
const refDate = (r: any): string | null =>
  r.dateStart ?? r.srfDate ?? r.poDate ?? r.invoiceDate ?? r.createdAt ?? null;

function ChartCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="bg-card border rounded-lg overflow-hidden flex flex-col">
      <div className="px-4 py-2.5 border-b bg-muted/30">
        <h3 className="text-sm font-semibold">{title}</h3>
        {subtitle && <p className="text-[11px] text-muted-foreground mt-0.5">{subtitle}</p>}
      </div>
      <div className="p-4 flex-1">{children}</div>
    </div>
  );
}

function EmptyChart({ height = 260 }: { height?: number }) {
  return (
    <div className="flex items-center justify-center text-xs text-muted-foreground" style={{ height }}>
      No data for the selected filters.
    </div>
  );
}

export default function ContractAnalysis({ records }: { records: any[] }) {
  const [location, setLocation] = useState<string>(ALL);
  const [year, setYear] = useState<string>(ALL);
  const [month, setMonth] = useState<string>(ALL);
  const [jobType, setJobType] = useState<string>(ALL);
  const [status, setStatus] = useState<string>(ALL);

  // ── Filter option lists ──────────────────────────────────────────────
  const locationOptions = useMemo(
    () => Array.from(new Set(records.map(r => r.plant).filter(Boolean))).sort() as string[],
    [records],
  );
  const jobTypeOptions = useMemo(
    () => Array.from(new Set(records.map(r => r.jobType).filter(Boolean))).sort() as string[],
    [records],
  );
  const yearOptions = useMemo(() => {
    const s = new Set<number>();
    for (const r of records) {
      for (const d of [r.poDate, r.invoiceDate, r.erpDate, r.expectedPayment, r.dateStart, r.srfDate]) {
        const dt = parseDate(d);
        if (dt) s.add(dt.getFullYear());
      }
    }
    return Array.from(s).sort((a, b) => b - a);
  }, [records]);

  // Period test against a specific date column (used per-chart).
  const inPeriod = (d?: string | null): boolean => {
    if (year === ALL && month === ALL) return true;
    const dt = parseDate(d);
    if (!dt) return false;
    if (year !== ALL && dt.getFullYear() !== Number(year)) return false;
    if (month !== ALL && dt.getMonth() + 1 !== Number(month)) return false;
    return true;
  };

  // Record-level filters (location, job type, SRF status) applied to all charts.
  const base = useMemo(
    () => records.filter(r =>
      (location === ALL || r.plant === location) &&
      (jobType === ALL || r.jobType === jobType) &&
      (status === ALL || srfStatus(r) === status)
    ),
    [records, location, jobType, status],
  );

  // ── Chart 1: SRF Closure ─────────────────────────────────────────────
  const closure = useMemo(() => {
    const inScope = base.filter(r => inPeriod(refDate(r)));
    const counts: Record<SrfStatus, number> = { Ongoing: 0, Closed: 0, Cancelled: 0 };
    for (const r of inScope) counts[srfStatus(r)]++;
    const received = inScope.length;
    const data = (["Closed", "Ongoing", "Cancelled"] as SrfStatus[])
      .map(k => ({ name: k, value: counts[k] }))
      .filter(d => d.value > 0);
    return { data, received };
  }, [base, year, month]);

  // ── Chart 2: SRF by Job Type — horizontal stacked bar, last 5 months ──
  const byJobTypeMonthly = useMemo(() => {
    const inScope = base.filter(r => inPeriod(refDate(r)));
    const jts = Array.from(new Set(inScope.map(r => r.jobType).filter(Boolean))) as string[];
    // Which months exist in the (filtered) data by ref date; take the 5 most recent.
    const monthsPresent = Array.from(
      new Set(inScope.map(r => monthKey(refDate(r))).filter(Boolean) as string[]),
    ).sort();
    const last5 = monthsPresent.slice(-5);
    const rows = last5.map(mk => {
      const row: Record<string, any> = { month: monthLabel(mk) };
      for (const jt of jts) row[jt] = 0;
      for (const r of inScope) {
        if (monthKey(refDate(r)) === mk && r.jobType) row[r.jobType] = (row[r.jobType] ?? 0) + 1;
      }
      return row;
    });
    return { rows, jts };
  }, [base, year, month]);

  // ── Chart 3: PO Received vs Invoiced per month ───────────────────────
  const poVsInvoice = useMemo(() => {
    const map = new Map<string, { po: number; invoice: number }>();
    for (const r of base) {
      if (r.poValue && inPeriod(r.poDate)) {
        const k = monthKey(r.poDate);
        if (k) { const e = map.get(k) ?? { po: 0, invoice: 0 }; e.po += r.poValue; map.set(k, e); }
      }
      if (r.invoiceAmount && inPeriod(r.invoiceDate)) {
        const k = monthKey(r.invoiceDate);
        if (k) { const e = map.get(k) ?? { po: 0, invoice: 0 }; e.invoice += r.invoiceAmount; map.set(k, e); }
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => ({ month: monthLabel(k), po: Math.round(v.po), invoice: Math.round(v.invoice) }));
  }, [base, year, month]);

  // ── Chart 4: Net Transaction — PO vs Invoice at month SRF is paid ────
  const netTransaction = useMemo(() => {
    const map = new Map<string, { po: number; invoice: number }>();
    for (const r of base) {
      if (r.paymentStatus !== "Paid") continue;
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
      .map(([k, v]) => ({ month: monthLabel(k), po: Math.round(v.po), invoice: Math.round(v.invoice) }));
  }, [base, year, month]);

  // ── Chart 5: Forecast — PO vs Invoiced vs Forecast line ──────────────
  const forecast = useMemo(() => {
    const map = new Map<string, { po: number; invoice: number; forecast: number }>();
    const get = (k: string) => map.get(k) ?? { po: 0, invoice: 0, forecast: 0 };
    for (const r of base) {
      if (r.poValue && inPeriod(r.poDate)) {
        const k = monthKey(r.poDate);
        if (k) { const e = get(k); e.po += r.poValue; map.set(k, e); }
      }
      if (r.invoiceAmount && inPeriod(r.invoiceDate)) {
        const k = monthKey(r.invoiceDate);
        if (k) { const e = get(k); e.invoice += r.invoiceAmount; map.set(k, e); }
      }
      // Forecast = expected (not-yet-paid) revenue bucketed by expected payment month.
      if (r.paymentStatus !== "Paid") {
        const amt = r.invoiceAmount ?? r.poValue ?? 0;
        if (amt && inPeriod(r.expectedPayment)) {
          const k = monthKey(r.expectedPayment);
          if (k) { const e = get(k); e.forecast += amt; map.set(k, e); }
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
    const jts = Array.from(new Set(base.map(r => r.jobType).filter(Boolean))) as string[];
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
    setLocation(ALL); setYear(ALL); setMonth(ALL); setJobType(ALL); setStatus(ALL);
  };
  const filtersActive = location !== ALL || year !== ALL || month !== ALL || jobType !== ALL || status !== ALL;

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

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="bg-card border rounded-lg p-3 flex flex-wrap items-end gap-3">
        <Filter label="Location">
          <Select value={location} onValueChange={setLocation}>
            <SelectTrigger className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Locations</SelectItem>
              {locationOptions.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="Year">
          <Select value={year} onValueChange={setYear}>
            <SelectTrigger className="h-8 w-28 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Years</SelectItem>
              {yearOptions.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="Month">
          <Select value={month} onValueChange={setMonth}>
            <SelectTrigger className="h-8 w-32 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Months</SelectItem>
              {MONTHS.map(m => <SelectItem key={m.v} value={m.v}>{m.l}</SelectItem>)}
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="Job Type">
          <Select value={jobType} onValueChange={setJobType}>
            <SelectTrigger className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Job Types</SelectItem>
              {jobTypeOptions.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="SRF Status">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-8 w-32 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Statuses</SelectItem>
              <SelectItem value="Ongoing">Ongoing</SelectItem>
              <SelectItem value="Closed">Closed</SelectItem>
              <SelectItem value="Cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </Filter>
        {filtersActive && (
          <button onClick={resetFilters} className="text-xs text-primary hover:underline ml-auto self-center">
            Reset filters
          </button>
        )}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. SRF Closure */}
        <ChartCard title="SRF Closure" subtitle="Received vs Closed vs Ongoing vs Cancelled">
          {closure.data.length === 0 ? <EmptyChart /> : (
            <div className="relative">
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie data={closure.data} dataKey="value" nameKey="name" cx="50%" cy="50%"
                    innerRadius={62} outerRadius={95} paddingAngle={2} isAnimationActive={false}>
                    {closure.data.map(d => <Cell key={d.name} fill={STATUS_COLORS[d.name as SrfStatus]} />)}
                  </Pie>
                  <Tooltip {...tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none" style={{ top: -24 }}>
                <span className="text-2xl font-bold tabular-nums">{closure.received}</span>
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">SRF Received</span>
              </div>
            </div>
          )}
        </ChartCard>

        {/* 2. SRF by Job Type (last 5 months) */}
        <ChartCard title="SRF by Job Type" subtitle="Count per month · last 5 months">
          {byJobTypeMonthly.rows.length === 0 ? <EmptyChart /> : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={byJobTypeMonthly.rows} layout="vertical" margin={{ left: 8, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
                <XAxis type="number" allowDecimals={false} {...axisProps} />
                <YAxis type="category" dataKey="month" width={52} {...axisProps} />
                <Tooltip {...tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {byJobTypeMonthly.jts.map((jt, i) => (
                  <Bar key={jt} dataKey={jt} stackId="a" fill={COLORS[i % COLORS.length]} isAnimationActive={false} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 3. PO Received vs Invoiced per month */}
        <ChartCard title="PO Received vs Invoiced" subtitle="Monthly totals across the contract">
          {poVsInvoice.length === 0 ? <EmptyChart /> : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={poVsInvoice} margin={{ left: 8, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis tickFormatter={(v) => `${Math.round(v / 1000)}k`} {...axisProps} />
                <Tooltip formatter={(v: number) => MYR(v)} {...tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="po" name="PO Received" fill="hsl(var(--chart-1))" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="invoice" name="Invoiced" fill="hsl(var(--chart-2))" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 4. Net Transaction at payment month */}
        <ChartCard title="Contract Net Transaction" subtitle="PO vs Invoice at the month each SRF is paid">
          {netTransaction.length === 0 ? <EmptyChart /> : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={netTransaction} margin={{ left: 8, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis tickFormatter={(v) => `${Math.round(v / 1000)}k`} {...axisProps} />
                <Tooltip formatter={(v: number) => MYR(v)} {...tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="po" name="PO Value" fill="hsl(var(--chart-3))" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="invoice" name="Invoice Value" fill="hsl(var(--chart-1))" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 5. Forecast */}
        <ChartCard title="Contract Forecast" subtitle="PO & Invoiced actuals with forecast revenue line">
          {forecast.length === 0 ? <EmptyChart /> : (
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={forecast} margin={{ left: 8, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis tickFormatter={(v) => `${Math.round(v / 1000)}k`} {...axisProps} />
                <Tooltip formatter={(v: number) => MYR(v)} {...tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="po" name="PO Received" fill="hsl(var(--chart-1))" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="invoice" name="Invoiced" fill="hsl(var(--chart-2))" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Line dataKey="forecast" name="Forecast" type="monotone" stroke="hsl(var(--chart-4))" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 6. Job Type Analysis trend */}
        <ChartCard title="Job Type Analysis" subtitle="SRF count trend per job type per month">
          {jobTypeTrend.rows.length === 0 ? <EmptyChart /> : (
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={jobTypeTrend.rows} margin={{ left: 8, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="month" {...axisProps} />
                <YAxis allowDecimals={false} {...axisProps} />
                <Tooltip {...tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {jobTypeTrend.jts.map((jt, i) => (
                  <Line key={jt} dataKey={jt} type="monotone" stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>
    </div>
  );
}

function Filter({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">{label}</span>
      {children}
    </div>
  );
}
