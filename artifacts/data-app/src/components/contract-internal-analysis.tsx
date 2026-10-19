import { useMemo, useState } from "react";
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
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { useQuery } from "@tanstack/react-query";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { legendCaps } from "@/lib/chart-palette";
import { listContractManhours } from "@/lib/contract-manhours-api";
import { srfStatus } from "@/lib/srf-stages";
import {
  ALL,
  COLORS,
  ChartCard,
  EmptyChart,
  Filter,
  HOURS,
  KpiCard,
  MYR,
  MiniCounter,
  MONTHS,
  monthKey,
  monthLabel,
  parseDate,
  refDate,
  useSeriesColors,
} from "@/components/contract-analysis";

/**
 * Internal Analysis — the inward-facing half of the contract's analytics.
 *
 * Detailed Analysis answers what the client sees: PO, invoice, ACV, closure,
 * job type. This tab answers what the money and the people cost us — what
 * each SRF was delivered for, which sections carry the work, how the hours
 * behind the invoices accumulate, and where margin is being lost. Nothing
 * here is a figure that would ever appear on a claim.
 *
 * It reads the same SRF children as the other two tabs, so the three always
 * describe the same set of records.
 *
 * Cost figures come from the server's own derivation (routes/contracts.ts
 * `computeFields`): Support Services uses profit over total cost plus profit; other SOR types use base cost plus misc against the invoice.
 * Nothing is recomputed here, so this tab, the SRF list's Total Cost
 * column and the Overview's margin card can never drift apart.
 */

const PCT = (n: number | null | undefined) =>
  n == null || !isFinite(n) ? "—" : `${(n * 100).toFixed(1)}%`;

/** Positive money is emerald, a loss is rose — used by the margin chart. */
const GAIN = "#1a936b";
const LOSS = "#e23670";

/** The five cost lines Stage 4 itemises, in the order the form asks for them. */
const COST_LINES = [
  { key: "basicSalary", label: "Basic Salary" },
  { key: "epfSocsoEis", label: "EPF / SOCSO / EIS" },
  { key: "ot", label: "OT" },
  { key: "transportation", label: "Transportation" },
  { key: "accommodation", label: "Accommodation" },
] as const;

const num = (v: unknown): number => {
  const n = Number(v);
  return isFinite(n) ? n : 0;
};

/** The label an SRF is identified by on a per-record chart. */
const srfLabel = (r: any): string =>
  r.srfReference || r.srfNumber || r.description || `SRF #${r.id}`;

export default function ContractInternalAnalysis({
  records,
  contractId,
}: {
  records: any[];
  /** Master contract — manhours are fetched for all of its SRFs at once. */
  contractId?: number;
}) {
  const [section, setSection] = useState<string>(ALL);
  const [location, setLocation] = useState<string>(ALL);
  const [jobType, setJobType] = useState<string>(ALL);
  const [status, setStatus] = useState<string>(ALL);
  const [year, setYear] = useState<string>(ALL);
  const [month, setMonth] = useState<string>(ALL);
  const seriesColors = useSeriesColors();

  const filtersActive =
    section !== ALL ||
    location !== ALL ||
    jobType !== ALL ||
    status !== ALL ||
    year !== ALL ||
    month !== ALL;
  const resetFilters = () => {
    setSection(ALL);
    setLocation(ALL);
    setJobType(ALL);
    setStatus(ALL);
    setYear(ALL);
    setMonth(ALL);
  };

  const optionsOf = (get: (r: any) => unknown) =>
    Array.from(new Set(records.map(get).filter(Boolean))).sort() as string[];
  const sectionOptions = useMemo(() => optionsOf((r) => r.section), [records]);
  const locationOptions = useMemo(() => optionsOf((r) => r.plant), [records]);
  const jobTypeOptions = useMemo(() => optionsOf((r) => r.jobType), [records]);
  const yearOptions = useMemo(() => {
    const s = new Set<number>();
    for (const r of records) {
      const dt = parseDate(refDate(r));
      if (dt) s.add(dt.getFullYear());
    }
    return Array.from(s).sort((a, b) => b - a);
  }, [records]);

  /** Every filter except the period, which is applied per date column. */
  const inPeriod = (d?: string | null): boolean => {
    if (year === ALL && month === ALL) return true;
    const dt = parseDate(d);
    if (!dt) return false;
    if (year !== ALL && dt.getFullYear() !== Number(year)) return false;
    if (month !== ALL && dt.getMonth() + 1 !== Number(month)) return false;
    return true;
  };

  const scoped = useMemo(
    () =>
      records.filter(
        (r) =>
          (section === ALL || r.section === section) &&
          (location === ALL || r.plant === location) &&
          (jobType === ALL || r.jobType === jobType) &&
          (status === ALL || srfStatus(r) === status) &&
          inPeriod(refDate(r)),
      ),
    [records, section, location, jobType, status, year, month],
  );

  // ── Manhours, joined to the SRFs already on this page ────────────────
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

  // ── Headline cost and margin ─────────────────────────────────────────
  const kpi = useMemo(() => {
    const hasSupportServices = scoped.some((r) => r.supportServicesFinancials);
    const baseCost = scoped.reduce((s, r) => {
      const f = r.supportServicesFinancials;
      return s + (f ? f.basicSalary + f.statutoryContribution + f.overtimeCost : num(r.cost));
    }, 0);
    const totalCost = scoped.reduce((s, r) => s + num(r.totalCost), 0);
    const revenue = scoped.reduce((s, r) => s + num(r.supportServicesFinancials ? r.supportServicesFinancials.totalCost + r.supportServicesFinancials.profit : r.invoiceAmount), 0);
    // Profit is only meaningful where both a cost and an invoice exist, so it
    // is summed from the server's per-record figure rather than taken as
    // revenue − cost across the whole set: the latter would count an invoiced
    // SRF that nobody has costed yet as pure profit.
    const profit = scoped.reduce((s, r) => s + num(r.profit), 0);
    const costed = scoped.filter((r) => num(r.supportServicesFinancials?.totalCost ?? r.cost) > 0);
    const notCosted = scoped.length - costed.length;
    const lossMaking = scoped.filter((r) => r.profit != null && r.profit < 0);
    const manhours = scoped.reduce(
      (s, r) => s + (manhourBySrf.get(r.id) ?? 0),
      0,
    );
    const withOt = scoped.filter(
      (r) => r.mcsHasOt || r.docOtForm || r.subOtForm,
    ).length;
    return {
      hasSupportServices,
      baseCost,
      totalCost,
      // What the misc-cost percentage adds on top of the entered cost — the
      // overhead line that never appears on its own anywhere else.
      miscUplift: totalCost - baseCost,
      revenue,
      profit,
      margin: revenue > 0 ? profit / revenue : null,
      costedCount: costed.length,
      notCosted,
      lossMaking: lossMaking.length,
      manhours,
      costPerHour: manhours > 0 ? totalCost / manhours : null,
      withOt,
    };
  }, [scoped, manhourBySrf]);

  // ── Cost vs revenue vs margin, by month ──────────────────────────────
  const byMonth = useMemo(() => {
    const acc = new Map<
      string,
      { cost: number; revenue: number; profit: number; hours: number }
    >();
    for (const r of scoped) {
      const mk = monthKey(refDate(r));
      if (!mk) continue;
      const cell = acc.get(mk) ?? {
        cost: 0,
        revenue: 0,
        profit: 0,
        hours: 0,
      };
      cell.cost += num(r.totalCost);
      cell.revenue += num(r.supportServicesFinancials ? r.supportServicesFinancials.totalCost + r.supportServicesFinancials.profit : r.invoiceAmount);
      cell.profit += num(r.profit);
      cell.hours += manhourBySrf.get(r.id) ?? 0;
      acc.set(mk, cell);
    }
    return Array.from(acc.keys())
      .sort()
      .map((mk) => {
        const c = acc.get(mk)!;
        return {
          month: monthLabel(mk),
          cost: c.cost,
          revenue: c.revenue,
          profit: c.profit,
          // Plotted as whole percent so it shares a readable right-hand axis.
          margin: c.revenue > 0 ? +((c.profit / c.revenue) * 100).toFixed(1) : 0,
          hours: c.hours,
          costPerHour: c.hours > 0 ? +(c.cost / c.hours).toFixed(2) : 0,
        };
      });
  }, [scoped, manhourBySrf]);

  // ── The SRFs eroding margin, worst first ─────────────────────────────
  const marginBySrf = useMemo(
    () =>
      scoped
        .filter((r) => r.margin != null && num(r.supportServicesFinancials ? r.supportServicesFinancials.totalCost + r.supportServicesFinancials.profit : r.invoiceAmount) > 0)
        .map((r) => ({
          label: srfLabel(r),
          margin: +(Number(r.margin) * 100).toFixed(1),
          profit: num(r.profit),
          cost: num(r.totalCost),
          revenue: num(r.supportServicesFinancials ? r.supportServicesFinancials.totalCost + r.supportServicesFinancials.profit : r.invoiceAmount),
        }))
        .sort((a, b) => a.margin - b.margin)
        .slice(0, 12),
    [scoped],
  );

  // ── Sub-CTR is the internal ownership axis the commercial tab lacks ──
  const bySection = useMemo(() => {
    const acc = new Map<
      string,
      { cost: number; revenue: number; profit: number; hours: number; n: number }
    >();
    for (const r of scoped) {
      const key = r.section || "Unassigned";
      const cell = acc.get(key) ?? {
        cost: 0,
        revenue: 0,
        profit: 0,
        hours: 0,
        n: 0,
      };
      cell.cost += num(r.totalCost);
      cell.revenue += num(r.supportServicesFinancials ? r.supportServicesFinancials.totalCost + r.supportServicesFinancials.profit : r.invoiceAmount);
      cell.profit += num(r.profit);
      cell.hours += manhourBySrf.get(r.id) ?? 0;
      cell.n += 1;
      acc.set(key, cell);
    }
    return Array.from(acc.entries())
      .map(([name, v]) => ({
        name,
        ...v,
        margin: v.revenue > 0 ? +((v.profit / v.revenue) * 100).toFixed(1) : 0,
      }))
      .sort((a, b) => b.cost - a.cost);
  }, [scoped, manhourBySrf]);

  /** Manhours per month, one stack segment per section. */
  const hoursBySectionMonth = useMemo(() => {
    const sections = new Set<string>();
    const acc = new Map<string, Record<string, number>>();
    for (const r of scoped) {
      const hours = manhourBySrf.get(r.id) ?? 0;
      if (hours <= 0) continue;
      const mk = monthKey(refDate(r));
      if (!mk) continue;
      const name = r.section || "Unassigned";
      sections.add(name);
      const row = acc.get(mk) ?? {};
      row[name] = (row[name] ?? 0) + hours;
      acc.set(mk, row);
    }
    const names = Array.from(sections).sort();
    // Recharts reads a dataKey as a property PATH, so a section containing a
    // dot would be looked up as a nested object and plot nothing. Rows are
    // keyed positionally and the real name travels as the series' name.
    const series = names.map((name, i) => ({ key: `s${i}`, name }));
    const rows = Array.from(acc.keys())
      .sort()
      .map((mk) => {
        const row: Record<string, any> = { month: monthLabel(mk) };
        for (const s of series) row[s.key] = acc.get(mk)?.[s.name] ?? 0;
        return row;
      });
    return { rows, series };
  }, [scoped, manhourBySrf]);

  /**
   * The itemised cost breakdown, where there is one.
   *
   * `costListing` is filled in Stage 4 for Direct SoR SRFs only; every other
   * SoR type carries a single typed `cost` with no lines behind it. The
   * unitemised remainder is therefore shown as its own slice rather than
   * quietly left out, so the ring always adds up to the Total Cost above it.
   */
  const costComposition = useMemo(() => {
    const lines = new Map<string, number>();
    let itemised = 0;
    for (const r of scoped) {
      if (r.supportServicesFinancials) {
        const f = r.supportServicesFinancials;
        for (const [label, value] of [["Basic Salary", f.basicSalary], ["Statutory Contribution", f.statutoryContribution], ["All OT", f.overtimeCost], ["Assigned Cost", f.assignedCost]] as const) {
          lines.set(label, (lines.get(label) ?? 0) + value);
          itemised += value;
        }
        continue;
      }
      for (const person of (r.costListing ?? []) as any[]) {
        for (const line of COST_LINES) {
          const v = num(person?.[line.key]);
          if (v === 0) continue;
          lines.set(line.label, (lines.get(line.label) ?? 0) + v);
          itemised += v;
        }
      }
    }
    const remainder = Math.max(0, kpi.totalCost - itemised);
    const data = [...lines].map(([name, value]) => ({ name, value })).filter((d) => d.value > 0);
    if (remainder > 0) data.push({ name: "Not itemised", value: remainder });
    return { data, itemised };
  }, [scoped, kpi.totalCost]);

  /**
   * Pax per position across the quotation manpower lists.
   *
   * Additional SRFs are skipped. One of those names people the month's main
   * SRF already lists — an OT-only SRF is the same crew working longer — so
   * counting its rows would double every position it mentions.
   */
  const manpowerByPosition = useMemo(() => {
    const acc = new Map<string, number>();
    for (const r of scoped) {
      if (r.isAdditionalSrf) continue;
      for (const row of (r.manpowerRows ?? []) as any[]) {
        const position = String(row?.position ?? "").trim();
        if (!position) continue;
        acc.set(position, (acc.get(position) ?? 0) + (num(row?.pax) || 1));
      }
    }
    return Array.from(acc.entries())
      .map(([name, pax]) => ({ name, pax }))
      .sort((a, b) => b.pax - a.pax)
      .slice(0, 12);
  }, [scoped]);

  /** SRFs carrying overtime, month by month. */
  const otByMonth = useMemo(() => {
    const acc = new Map<string, { withOt: number; without: number }>();
    for (const r of scoped) {
      const mk = monthKey(refDate(r));
      if (!mk) continue;
      const cell = acc.get(mk) ?? { withOt: 0, without: 0 };
      if (r.mcsHasOt || r.docOtForm || r.subOtForm) cell.withOt += 1;
      else cell.without += 1;
      acc.set(mk, cell);
    }
    return Array.from(acc.keys())
      .sort()
      .map((mk) => ({ month: monthLabel(mk), ...acc.get(mk)! }));
  }, [scoped]);

  const axis = { tick: { fontSize: 11 }, stroke: "hsl(var(--muted-foreground))" };
  const tooltipStyle = {
    background: "hsl(var(--card))",
    border: "1px solid hsl(var(--border))",
    borderRadius: 8,
    fontSize: 12,
  };

  return (
    <div className="space-y-4">
      {/* ── Filters ──────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-end gap-3 bg-card border rounded-lg px-4 py-3">
        <Filter label="Sub-CTR">
          <Select value={section} onValueChange={setSection}>
            <SelectTrigger className="h-8 w-40 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All sections</SelectItem>
              {sectionOptions.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="Location">
          <Select value={location} onValueChange={setLocation}>
            <SelectTrigger className="h-8 w-40 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All locations</SelectItem>
              {locationOptions.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="Job Type">
          <Select value={jobType} onValueChange={setJobType}>
            <SelectTrigger className="h-8 w-40 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All job types</SelectItem>
              {jobTypeOptions.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="Status">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-8 w-32 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All</SelectItem>
              <SelectItem value="Ongoing">Ongoing</SelectItem>
              <SelectItem value="Closed">Closed</SelectItem>
              <SelectItem value="Cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </Filter>
        <Filter label="Year">
          <Select value={year} onValueChange={setYear}>
            <SelectTrigger className="h-8 w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All years</SelectItem>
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
              <SelectItem value={ALL}>All months</SelectItem>
              {MONTHS.map((m) => (
                <SelectItem key={m.v} value={m.v}>
                  {m.l}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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

      {/* ── Headline cost and margin ─────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <KpiCard
          label="Total Cost"
          value={MYR(kpi.totalCost)}
          sub={`Base ${MYR(kpi.baseCost)} + ${kpi.hasSupportServices ? "assigned" : "misc"} ${MYR(kpi.miscUplift)}`}
          tone="amber"
        />
        <KpiCard
          label={kpi.hasSupportServices ? "Total Cost + Total Profit" : "Revenue (Invoiced)"}
          value={MYR(kpi.revenue)}
          sub={kpi.hasSupportServices ? "Calculated margin denominator" : "Sum of invoice amounts"}
          tone="blue"
        />
        <KpiCard
          label="Gross Profit"
          value={MYR(kpi.profit)}
          sub={kpi.hasSupportServices ? "(Total Cost + Management Fee) − Total Cost" : "Only where both cost and invoice exist"}
          tone={kpi.profit >= 0 ? "emerald" : "default"}
        />
        <KpiCard
          label="Overall Margin"
          value={PCT(kpi.margin)}
          sub={kpi.hasSupportServices ? "Total Profit / (Total Cost + Total Profit)" : "Profit over invoiced revenue"}
          tone={(kpi.margin ?? 0) >= 0 ? "emerald" : "default"}
        />
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        <MiniCounter label="SRFs Costed" value={kpi.costedCount} />
        <MiniCounter label="Not Costed" value={kpi.notCosted} />
        <MiniCounter label="Loss-Making" value={kpi.lossMaking} />
        <MiniCounter label="With OT" value={kpi.withOt} />
        <div className="bg-card border border-border rounded-lg p-3">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
            Total Manhours
          </p>
          <p className="text-lg font-bold mt-1 tabular-nums">
            {HOURS(kpi.manhours)}
          </p>
        </div>
        <div className="bg-card border border-border rounded-lg p-3">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
            Cost / Manhour
          </p>
          <p className="text-lg font-bold mt-1 tabular-nums">
            {kpi.costPerHour == null ? "—" : MYR(kpi.costPerHour)}
          </p>
        </div>
      </div>

      {/* ── Cost against what it earned ──────────────────────────────── */}
      <ChartCard
        title="Cost vs Revenue vs Margin"
        subtitle={kpi.hasSupportServices ? "Total cost and cost plus profit per month; margin is profit divided by cost plus profit" : "Total cost and invoiced revenue per month, with the margin those two produce"}
      >
        {byMonth.length === 0 ? (
          <EmptyChart />
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={byMonth}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
              <XAxis dataKey="month" {...axis} />
              <YAxis
                yAxisId="money"
                {...axis}
                tickFormatter={(v) => `${Math.round(v / 1000)}k`}
              />
              <YAxis
                yAxisId="pct"
                orientation="right"
                {...axis}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(v: any, n: any) =>
                  n === "Margin" ? `${v}%` : MYR(Number(v))
                }
              />
              <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
              <Bar
                yAxisId="money"
                dataKey="cost"
                name="Total Cost"
                fill={COLORS[3]}
                maxBarSize={26}
              />
              <Bar
                yAxisId="money"
                dataKey="revenue"
                name="Revenue"
                fill={COLORS[1]}
                maxBarSize={26}
              />
              <Line
                yAxisId="pct"
                type="monotone"
                dataKey="margin"
                name="Margin"
                stroke={seriesColors[0]}
                strokeWidth={2}
                dot={{ r: 2.5 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </ChartCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <ChartCard
          title="Lowest Margin by SRF"
          subtitle="The twelve invoiced SRFs returning least, worst first"
        >
          {marginBySrf.length === 0 ? (
            <EmptyChart height={320} />
          ) : (
            <ResponsiveContainer width="100%" height={320}>
              <BarChart data={marginBySrf} layout="vertical" margin={{ left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} horizontal={false} />
                <XAxis type="number" {...axis} tickFormatter={(v) => `${v}%`} />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={150}
                  {...axis}
                  tick={{ fontSize: 10 }}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: any, _n: any, item: any) => [
                    `${v}% · ${MYR(item?.payload?.profit)} on ${MYR(item?.payload?.revenue)}`,
                    "Margin",
                  ]}
                />
                <Bar dataKey="margin" name="Margin" barSize={13} radius={[0, 3, 3, 0]}>
                  {marginBySrf.map((d, i) => (
                    <Cell key={i} fill={d.margin < 0 ? LOSS : GAIN} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard
          title="Cost Composition"
          subtitle="From the Stage 4 per-person breakdown, with everything not itemised shown as its own slice"
        >
          {costComposition.data.length === 0 ? (
            <EmptyChart height={320} />
          ) : (
            <ResponsiveContainer width="100%" height={320}>
              <PieChart>
                <Pie
                  data={costComposition.data}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="46%"
                  innerRadius="48%"
                  outerRadius="76%"
                  paddingAngle={2}
                >
                  {costComposition.data.map((d, i) => (
                    <Cell
                      key={i}
                      fill={
                        d.name === "Not itemised"
                          ? "hsl(var(--muted-foreground))"
                          : COLORS[i % COLORS.length]
                      }
                    />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: any) => MYR(Number(v))}
                />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      {/* ── Where the work sits ──────────────────────────────────────── */}
      <ChartCard
        title="Cost, Revenue and Profit by Sub-CTR"
        subtitle="Which sections carry the contract, and what each returns"
      >
        {bySection.length === 0 ? (
          <EmptyChart />
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={bySection}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
              <XAxis dataKey="name" {...axis} tick={{ fontSize: 10 }} />
              <YAxis
                yAxisId="money"
                {...axis}
                tickFormatter={(v) => `${Math.round(v / 1000)}k`}
              />
              <YAxis
                yAxisId="pct"
                orientation="right"
                {...axis}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(v: any, n: any) =>
                  n === "Margin" ? `${v}%` : MYR(Number(v))
                }
              />
              <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
              <Bar yAxisId="money" dataKey="cost" name="Total Cost" fill={COLORS[3]} maxBarSize={26} />
              <Bar yAxisId="money" dataKey="revenue" name="Revenue" fill={COLORS[1]} maxBarSize={26} />
              <Bar yAxisId="money" dataKey="profit" name="Profit" fill={COLORS[0]} maxBarSize={26} />
              <Line
                yAxisId="pct"
                type="monotone"
                dataKey="margin"
                name="Margin"
                stroke={seriesColors[1]}
                strokeWidth={2}
                dot={{ r: 2.5 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </ChartCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <ChartCard
          title="Manhours by Sub-CTR"
          subtitle="From the invoiced work · 1 day = 8 h, 1 month = 26 days · OT counts on top"
        >
          {hoursBySectionMonth.rows.length === 0 ? (
            <EmptyChart height={280} />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={hoursBySectionMonth.rows}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} vertical={false} />
                <XAxis dataKey="month" {...axis} />
                <YAxis {...axis} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: any) => HOURS(Number(v))}
                />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                {hoursBySectionMonth.series.map((s, i) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.name}
                    stackId="h"
                    fill={seriesColors[i % seriesColors.length]}
                    maxBarSize={30}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard
          title="Cost per Manhour"
          subtitle="Total cost over the hours behind it, month by month"
        >
          {byMonth.filter((m) => m.costPerHour > 0).length === 0 ? (
            <EmptyChart height={280} />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={byMonth.filter((m) => m.hours > 0)}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} vertical={false} />
                <XAxis dataKey="month" {...axis} />
                <YAxis {...axis} tickFormatter={(v) => `RM ${Math.round(v)}`} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: any) => `${MYR(Number(v))} / h`}
                />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                <Line
                  type="monotone"
                  dataKey="costPerHour"
                  name="Cost per Manhour"
                  stroke={seriesColors[2]}
                  strokeWidth={2}
                  dot={{ r: 2.5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <ChartCard
          title="Manpower by Position"
          subtitle="Pax quoted per position across the SRFs' manpower lists"
        >
          {manpowerByPosition.length === 0 ? (
            <EmptyChart height={280} />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={manpowerByPosition} layout="vertical" margin={{ left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} horizontal={false} />
                <XAxis type="number" {...axis} allowDecimals={false} />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={150}
                  {...axis}
                  tick={{ fontSize: 10 }}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar
                  dataKey="pax"
                  name="Pax"
                  fill={COLORS[4]}
                  barSize={13}
                  radius={[0, 3, 3, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard
          title="Overtime Load"
          subtitle="SRFs carrying OT — on the MCS, the DOC form or the sub-contractor form"
        >
          {otByMonth.length === 0 ? (
            <EmptyChart height={280} />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={otByMonth}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} vertical={false} />
                <XAxis dataKey="month" {...axis} />
                <YAxis {...axis} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="withOt" name="With OT" stackId="ot" fill={COLORS[2]} maxBarSize={30} />
                <Bar dataKey="without" name="No OT" stackId="ot" fill="hsl(var(--muted))" maxBarSize={30} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>
    </div>
  );
}
