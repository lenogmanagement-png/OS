import { useCallback, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  Activity,
  Calculator,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Coins,
  Percent,
  Receipt,
  TrendingDown,
  Wallet,
} from "lucide-react";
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
import { STATUS_COLORS } from "@/lib/chart-palette";
import { listContractManhours, listContractOvertimeHours } from "@/lib/contract-manhours-api";
import { srfStatus } from "@/lib/srf-stages";
import {
  ALL,
  HOURS,
  MYR,
  MONTHS,
  monthKey,
  monthLabel,
  parseDate,
  refDate,
} from "@/components/contract-analysis";
import {
  greenRamp,
  sheetMoney,
  sheetStages,
  SheetKpi,
  SheetLegend,
  SheetMoneyCard,
  SheetPanel,
  SheetPanelTitle,
  useSheetPalette,
  type SheetPalette,
} from "@/components/commercial-sheet-kit";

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

const formatOtHours = new Intl.NumberFormat("en-MY", { maximumFractionDigits: 2 });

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

function InternalChart({
  p,
  title,
  subtitle,
  children,
}: {
  p: SheetPalette;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 px-2 py-2">
      <SheetPanelTitle p={p} as="h3">{title}</SheetPanelTitle>
      <p className="mb-2 text-center text-[10px]" style={{ color: p.muted }}>{subtitle}</p>
      {children}
    </div>
  );
}

function InternalChartRow({ p, children }: { p: SheetPalette; children: ReactNode }) {
  return (
    <SheetPanel p={p}>
      <div
        className="grid grid-cols-1 divide-y divide-[var(--sheet-line)] lg:grid-cols-2 lg:divide-x lg:divide-y-0"
        style={{ "--sheet-line": p.line } as CSSProperties}
      >
        {children}
      </div>
    </SheetPanel>
  );
}

function EmptyChart({ p, height }: { p: SheetPalette; height: number }) {
  return (
    <div className="grid place-items-center text-xs" style={{ height, color: p.muted }}>
      No data for the selected filters.
    </div>
  );
}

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
  const sheet = useSheetPalette();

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
  const overtime = useQuery({
    queryKey: ["contract-overtime-hours", contractId],
    queryFn: () => listContractOvertimeHours(contractId as number),
    enabled: !!contractId,
  });
  const yearOptions = useMemo(() => {
    const s = new Set<number>();
    for (const r of records) {
      const dt = parseDate(refDate(r));
      if (dt) s.add(dt.getFullYear());
    }
    for (const row of overtime.data ?? []) s.add(Number(row.month.slice(0, 4)));
    return Array.from(s).sort((a, b) => b - a);
  }, [records, overtime.data]);

  /** The SRF period filter uses the record's representative date. */
  const inPeriod = useCallback((d?: string | null): boolean => {
    if (year === ALL && month === ALL) return true;
    const dt = parseDate(d);
    if (!dt) return false;
    if (year !== ALL && dt.getFullYear() !== Number(year)) return false;
    if (month !== ALL && dt.getMonth() + 1 !== Number(month)) return false;
    return true;
  }, [year, month]);

  const matchingRecords = useMemo(
    () =>
      records.filter(
        (r) =>
          (section === ALL || r.section === section) &&
          (location === ALL || r.plant === location) &&
          (jobType === ALL || r.jobType === jobType) &&
          (status === ALL || srfStatus(r) === status),
      ),
    [records, section, location, jobType, status],
  );
  const scoped = useMemo(
    () => matchingRecords.filter((r) => inPeriod(refDate(r))),
    [matchingRecords, inPeriod],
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

  /** Use the work month for the period filter and the SRF for the other filters. */
  const otByMonth = useMemo(() => {
    const srfIds = new Set(matchingRecords.map((r) => r.id));
    const acc = new Map<string, { normalOtHours: number; sunPhOtHours: number }>();
    for (const row of overtime.data ?? []) {
      if (!srfIds.has(row.srfId)) continue;
      const [workYear, workMonth] = row.month.split("-");
      if (year !== ALL && workYear !== year) continue;
      if (month !== ALL && Number(workMonth) !== Number(month)) continue;
      const cell = acc.get(row.month) ?? { normalOtHours: 0, sunPhOtHours: 0 };
      cell.normalOtHours += row.normalOtHours;
      cell.sunPhOtHours += row.sunPhOtHours;
      acc.set(row.month, cell);
    }
    return [...acc.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([mk, hours]) => ({ month: monthLabel(mk), ...hours }));
  }, [matchingRecords, month, overtime.data, year]);

  const axis = {
    tick: { fontSize: 9, fill: sheet.muted },
    tickLine: false,
    axisLine: false,
  };
  const grid = { stroke: sheet.line, strokeDasharray: "2 3" };
  const tooltip = {
    contentStyle: {
      backgroundColor: sheet.panel,
      border: `1px solid ${sheet.line}`,
      borderRadius: 8,
      fontSize: 11,
      color: sheet.ink,
    },
    itemStyle: { color: sheet.ink },
    cursor: { fill: sheet.muted, opacity: 0.15 },
  };
  const neutral = sheet.dark ? sheet.ink : sheet.muted;
  const marginColour = sheetStages(sheet)[0].colour;
  const otherGreen = greenRamp(3, sheet)[1];
  const compositionColours = greenRamp(costComposition.data.length, sheet);
  const manhourColours = greenRamp(hoursBySectionMonth.series.length, sheet);
  const lossColour = STATUS_COLORS.critical[sheet.dark ? "dark" : "light"];
  const legend = (
    <Legend content={({ payload = [] }) => (
      <SheetLegend
        p={sheet}
        items={payload.map((entry) => ({
          name: String(entry.value),
          colour: entry.color ?? sheet.teal,
          line: entry.type === "line" || entry.type === "plainline",
        }))}
      />
    )} />
  );

  const filters = [
    { label: "Sub-CTR", allLabel: "All sections", value: section, change: setSection, options: sectionOptions },
    { label: "Location", allLabel: "All locations", value: location, change: setLocation, options: locationOptions },
    { label: "Job Type", allLabel: "All job types", value: jobType, change: setJobType, options: jobTypeOptions },
    { label: "Status", allLabel: "All", value: status, change: setStatus, options: ["Ongoing", "Closed", "Cancelled"] },
    { label: "Year", allLabel: "All years", value: year, change: setYear, options: yearOptions.map(String) },
    { label: "Month", allLabel: "All months", value: month, change: setMonth, options: MONTHS },
  ];

  return (
    <div
      className="space-y-3 rounded-xl p-2 sm:p-3"
      style={{ backgroundColor: sheet.page, color: sheet.ink }}
    >
      <div className="grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
        {filters.map((filter) => (
          <div key={filter.label} className="flex min-w-0 flex-col gap-1">
            <span className="text-[10px] font-medium" style={{ color: sheet.muted }}>{filter.label}</span>
            <Select value={filter.value} onValueChange={filter.change}>
              <SelectTrigger
                aria-label={filter.label}
                className="h-8 w-full min-w-0 text-xs sm:w-36"
                style={{ backgroundColor: sheet.panel, borderColor: sheet.line, color: sheet.ink }}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{filter.allLabel}</SelectItem>
                {filter.options.map((option) => {
                  const item = typeof option === "string" ? { v: option, l: option } : option;
                  return <SelectItem key={item.v} value={item.v}>{item.l}</SelectItem>;
                })}
              </SelectContent>
            </Select>
          </div>
        ))}
        {filtersActive && (
          <button
            type="button"
            onClick={resetFilters}
            className="justify-self-start rounded-md border px-2 py-1.5 text-[10px]"
            style={{ backgroundColor: sheet.panel, borderColor: sheet.line, color: sheet.teal }}
          >
            Reset filters
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <SheetMoneyCard
          p={sheet}
          label="Total Cost"
          value={MYR(kpi.totalCost)}
          detail={`Base ${MYR(kpi.baseCost)} + ${kpi.hasSupportServices ? "assigned" : "misc"} ${MYR(kpi.miscUplift)}`}
          icon={Coins}
        />
        <SheetMoneyCard
          p={sheet}
          label={kpi.hasSupportServices ? "Total Cost + Total Profit" : "Revenue (Invoiced)"}
          value={MYR(kpi.revenue)}
          detail={kpi.hasSupportServices ? "Calculated margin denominator" : "Sum of invoice amounts"}
          icon={Receipt}
        />
        <SheetMoneyCard
          p={sheet}
          label="Gross Profit"
          value={MYR(kpi.profit)}
          detail={kpi.hasSupportServices ? "(Total Cost + Management Fee) − Total Cost" : "Only where both cost and invoice exist"}
          icon={Wallet}
        />
        <SheetMoneyCard
          p={sheet}
          label="Overall Margin"
          value={PCT(kpi.margin)}
          detail={kpi.hasSupportServices ? "Total Profit / (Total Cost + Total Profit)" : "Profit over invoiced revenue"}
          icon={Percent}
        />
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <SheetKpi p={sheet} label="SRFs Costed" value={kpi.costedCount} icon={ClipboardCheck} />
        <SheetKpi p={sheet} label="Not Costed" value={kpi.notCosted} icon={ClipboardList} />
        <SheetKpi p={sheet} label="Loss-Making" value={kpi.lossMaking} icon={TrendingDown} />
        <SheetKpi p={sheet} label="With OT" value={kpi.withOt} icon={Activity} />
        <SheetKpi p={sheet} label="Total Manhours" value={HOURS(kpi.manhours)} icon={Clock} />
        <SheetKpi
          p={sheet}
          label="Cost / Manhour"
          value={kpi.costPerHour == null ? "—" : MYR(kpi.costPerHour)}
          icon={Calculator}
        />
      </div>

      {/* ── Cost against what it earned ──────────────────────────────── */}
      <SheetPanel p={sheet}>
        <InternalChart
          p={sheet}
          title="Cost vs Revenue vs Margin"
          subtitle={kpi.hasSupportServices ? "Total cost and cost plus profit per month; margin is profit divided by cost plus profit" : "Total cost and invoiced revenue per month, with the margin those two produce"}
        >
          {byMonth.length === 0 ? (
            <EmptyChart p={sheet} height={260} />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={byMonth}>
                <CartesianGrid {...grid} vertical={false} />
                <XAxis dataKey="month" {...axis} />
                <YAxis
                  yAxisId="money"
                  {...axis}
                  tickFormatter={sheetMoney}
                />
                <YAxis
                  yAxisId="pct"
                  orientation="right"
                  {...axis}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  {...tooltip}
                  formatter={(v: any, n: any) =>
                    n === "Margin" ? `${v}%` : MYR(Number(v))
                  }
                />
                {legend}
                <Bar
                  yAxisId="money"
                  dataKey="cost"
                  name="Total Cost"
                  fill={neutral}
                  maxBarSize={26}
                />
                <Bar
                  yAxisId="money"
                  dataKey="revenue"
                  name="Revenue"
                  fill={sheet.teal}
                  maxBarSize={26}
                />
                <Line
                  yAxisId="pct"
                  type="monotone"
                  dataKey="margin"
                  name="Margin"
                  stroke={marginColour}
                  strokeWidth={2}
                  dot={{ r: 2.5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </InternalChart>
      </SheetPanel>

      <InternalChartRow p={sheet}>
        <InternalChart
          p={sheet}
          title="Lowest Margin by SRF"
          subtitle="The twelve invoiced SRFs returning least, worst first"
        >
          {marginBySrf.length === 0 ? (
            <EmptyChart p={sheet} height={280} />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={marginBySrf} layout="vertical" margin={{ left: 8 }}>
                <CartesianGrid {...grid} horizontal={false} />
                <XAxis type="number" {...axis} tickFormatter={(v) => `${v}%`} />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={150}
                  {...axis}
                  tick={{ ...axis.tick, fontSize: 10 }}
                />
                <Tooltip
                  {...tooltip}
                  formatter={(v: any, _n: any, item: any) => [
                    `${v}% · ${MYR(item?.payload?.profit)} on ${MYR(item?.payload?.revenue)}`,
                    "Margin",
                  ]}
                />
                <Bar dataKey="margin" name="Margin" barSize={13} radius={[0, 3, 3, 0]}>
                  {marginBySrf.map((d, i) => (
                    <Cell key={i} fill={d.margin < 0 ? lossColour : sheet.teal} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </InternalChart>

        <InternalChart
          p={sheet}
          title="Cost Composition"
          subtitle="From the Stage 4 per-person breakdown, with everything not itemised shown as its own slice"
        >
          {costComposition.data.length === 0 ? (
            <EmptyChart p={sheet} height={280} />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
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
                          ? sheet.muted
                          : compositionColours[i]
                      }
                    />
                  ))}
                </Pie>
                <Tooltip
                  {...tooltip}
                  formatter={(v: any) => MYR(Number(v))}
                />
                {legend}
              </PieChart>
            </ResponsiveContainer>
          )}
        </InternalChart>
      </InternalChartRow>

      {/* ── Where the work sits ──────────────────────────────────────── */}
      <SheetPanel p={sheet}>
        <InternalChart
          p={sheet}
          title="Cost, Revenue and Profit by Sub-CTR"
          subtitle="Which sections carry the contract, and what each returns"
        >
          {bySection.length === 0 ? (
            <EmptyChart p={sheet} height={260} />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={bySection}>
                <CartesianGrid {...grid} vertical={false} />
                <XAxis dataKey="name" {...axis} tick={{ ...axis.tick, fontSize: 10 }} />
                <YAxis
                  yAxisId="money"
                  {...axis}
                  tickFormatter={sheetMoney}
                />
                <YAxis
                  yAxisId="pct"
                  orientation="right"
                  {...axis}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  {...tooltip}
                  formatter={(v: any, n: any) =>
                    n === "Margin" ? `${v}%` : MYR(Number(v))
                  }
                />
                {legend}
                <Bar yAxisId="money" dataKey="cost" name="Total Cost" fill={neutral} maxBarSize={26} />
                <Bar yAxisId="money" dataKey="revenue" name="Revenue" fill={sheet.teal} maxBarSize={26} />
                <Bar yAxisId="money" dataKey="profit" name="Profit" fill={otherGreen} maxBarSize={26} />
                <Line
                  yAxisId="pct"
                  type="monotone"
                  dataKey="margin"
                  name="Margin"
                  stroke={marginColour}
                  strokeWidth={2}
                  dot={{ r: 2.5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </InternalChart>
      </SheetPanel>

      <InternalChartRow p={sheet}>
        <InternalChart
          p={sheet}
          title="Manhours by Sub-CTR"
          subtitle="From the invoiced work · 1 day = 8 h, 1 month = 26 days · OT counts on top"
        >
          {hoursBySectionMonth.rows.length === 0 ? (
            <EmptyChart p={sheet} height={280} />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={hoursBySectionMonth.rows}>
                <CartesianGrid {...grid} vertical={false} />
                <XAxis dataKey="month" {...axis} />
                <YAxis {...axis} tickFormatter={(v: number) => formatOtHours.format(v)} />
                <Tooltip
                  {...tooltip}
                  formatter={(v: any) => HOURS(Number(v))}
                />
                {legend}
                {hoursBySectionMonth.series.map((s, i) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.name}
                    stackId="h"
                    fill={manhourColours[i]}
                    maxBarSize={30}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </InternalChart>

        <InternalChart
          p={sheet}
          title="Cost per Manhour"
          subtitle="Total cost over the hours behind it, month by month"
        >
          {byMonth.filter((m) => m.costPerHour > 0).length === 0 ? (
            <EmptyChart p={sheet} height={280} />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={byMonth.filter((m) => m.hours > 0)}>
                <CartesianGrid {...grid} vertical={false} />
                <XAxis dataKey="month" {...axis} />
                <YAxis {...axis} tickFormatter={(v) => `RM ${Math.round(v)}`} />
                <Tooltip
                  {...tooltip}
                  formatter={(v: any) => `${MYR(Number(v))} / h`}
                />
                {legend}
                <Line
                  type="monotone"
                  dataKey="costPerHour"
                  name="Cost per Manhour"
                  stroke={sheet.teal}
                  strokeWidth={2}
                  dot={{ r: 2.5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </InternalChart>
      </InternalChartRow>

      <InternalChartRow p={sheet}>
        <InternalChart
          p={sheet}
          title="Manpower by Position"
          subtitle="Pax quoted per position across the SRFs' manpower lists"
        >
          {manpowerByPosition.length === 0 ? (
            <EmptyChart p={sheet} height={280} />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={manpowerByPosition} layout="vertical" margin={{ left: 8 }}>
                <CartesianGrid {...grid} horizontal={false} />
                <XAxis type="number" {...axis} allowDecimals={false} />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={150}
                  {...axis}
                  tick={{ ...axis.tick, fontSize: 10 }}
                />
                <Tooltip {...tooltip} />
                <Bar
                  dataKey="pax"
                  name="Pax"
                  fill={sheet.teal}
                  barSize={13}
                  radius={[0, 3, 3, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </InternalChart>

        <InternalChart
          p={sheet}
          title="Overtime Load"
          subtitle="Saved MCS hours by work month"
        >
          {overtime.isLoading || (overtime.isError && !overtime.data) ? (
            <div className="flex h-[280px] items-center justify-center text-xs" style={{ color: sheet.muted }} role="status">
              {overtime.isLoading ? "Loading overtime hours…" : "Could not load overtime hours."}
            </div>
          ) : otByMonth.length === 0 ? (
            <EmptyChart p={sheet} height={280} />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={otByMonth}>
                <CartesianGrid {...grid} vertical={false} />
                <XAxis dataKey="month" {...axis} />
                <YAxis {...axis} tickFormatter={(value: number) => formatOtHours.format(value)} />
                <Tooltip
                  {...tooltip}
                  formatter={(value: number) => `${formatOtHours.format(value)} h`}
                />
                {legend}
                <Bar dataKey="normalOtHours" name="Normal OT" fill={sheet.teal} maxBarSize={30} />
                <Bar dataKey="sunPhOtHours" name="Sunday / PH OT" fill={neutral} maxBarSize={30} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </InternalChart>
      </InternalChartRow>
    </div>
  );
}
