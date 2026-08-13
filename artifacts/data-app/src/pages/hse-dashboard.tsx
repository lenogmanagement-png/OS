import { useMemo, useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  HardHat,
  Activity,
  Clock,
  Eye,
  ClipboardCheck,
  AlertTriangle,
  Shield,
  TrendingUp,
  Package,
  UserCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  Legend,
  ResponsiveContainer,
  Cell,
  LabelList,
} from "recharts";
import {
  useChartPalette,
  tooltipStyle,
  gridStyle,
  axisTick,
  type AccentKey,
} from "@/lib/chart-palette";
import {
  SectionHeader,
  FilterBar,
  FilterSelect,
  KpiTile,
  KpiRow,
  Chip,
  ChartCard,
  ReportCard,
  DataTable,
  ReportTabsList,
  ReportTab,
} from "@/components/report-ui";
import {
  getHseDashboard,
  listHseLocations,
  listHseProjects,
} from "@/lib/hse-ms-api";

const NUM = (n: number | string | null) =>
  n == null ? "—" : Math.round(Number(n)).toLocaleString("en-MY");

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

function EmptyPlot({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-full flex items-center justify-center text-center px-6">
      <p className="text-xs text-muted-foreground">{children}</p>
    </div>
  );
}

export default function HseDashboardPage() {
  const palette = useChartPalette();

  const [year, setYear] = useState("all");
  const [locationId, setLocationId] = useState("all");
  const [projectId, setProjectId] = useState("all");
  const filtersActive =
    year !== "all" || locationId !== "all" || projectId !== "all";

  const resetFilters = () => {
    setYear("all");
    setLocationId("all");
    setProjectId("all");
  };

  const { data: locations = [] } = useQuery({
    queryKey: ["hse-locations"],
    queryFn: listHseLocations,
  });

  // Projects belong to a site, so the list only makes sense once one is
  // picked — matching the source report, where the project dropdown is
  // disabled until a location is chosen.
  const { data: projects = [] } = useQuery({
    queryKey: ["hse-projects", locationId],
    queryFn: () => listHseProjects(Number(locationId)),
    enabled: locationId !== "all",
  });

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["hse-dashboard", year, locationId, projectId],
    queryFn: () => getHseDashboard({ year, locationId, projectId }),
    placeholderData: keepPreviousData,
  });

  const manhourMonths = useMemo(() => {
    if (!data) return [];
    return data.manhours.byMonth.map((r) => ({
      label: `${MONTH_NAMES[r.month - 1] ?? r.month} ${String(r.year).slice(2)}`,
      manhours: Number(r.manhours),
    }));
  }, [data]);

  /** Years present in the data, so the filter never offers an empty year. */
  const years = useMemo(() => {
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

  return (
    <div className="p-6 space-y-5 max-w-[1700px] mx-auto">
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
        <span className="ml-auto text-[11px] font-semibold text-primary bg-primary/10 border border-primary/20 rounded-md px-3 py-1.5">
          {new Date().toLocaleDateString("en-MY", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </span>
      </div>

      <FilterBar active={filtersActive} onReset={resetFilters}>
        <FilterSelect
          label="Year"
          value={year}
          onChange={setYear}
          allLabel="All Years"
          options={years.map((y) => ({ value: String(y), label: String(y) }))}
        />
        <FilterSelect
          label="Location"
          value={locationId}
          onChange={(v) => {
            setLocationId(v);
            // A project belongs to one site, so it cannot survive a site change.
            setProjectId("all");
          }}
          allLabel="All Locations"
          options={locations.map((l) => ({
            value: String(l.id),
            label: l.name,
          }))}
        />
        <FilterSelect
          label="Project"
          value={projectId}
          onChange={setProjectId}
          allLabel={locationId === "all" ? "Pick a location first" : "All Projects"}
          options={projects.map((p) => ({
            value: String(p.id),
            label: p.name,
          }))}
        />
      </FilterBar>

      {data.filters?.active && data.filters.unfiltered.length > 0 && (
        <p className="text-[11px] text-muted-foreground -mt-2">
          Not applied: {data.filters.unfiltered.join(", ")}.
        </p>
      )}

      <Tabs defaultValue="overview">
        <ReportTabsList>
          <ReportTab value="overview" icon={<Activity className="w-3.5 h-3.5" />}>
            Overview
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
          <ReportTab value="risk" icon={<Shield className="w-3.5 h-3.5" />}>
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
        <TabsContent value="overview" className="mt-5">
          <SectionHeader>HSE General Indicator</SectionHeader>

          <KpiRow>
            <KpiTile
              label="Health Score"
              value={h.healthScore ?? "—"}
              sub={h.healthLabel ?? "No records to score"}
              accent={
                h.healthScore == null
                  ? "blue"
                  : h.healthScore >= 90
                    ? "green"
                    : h.healthScore >= 75
                      ? "teal"
                      : h.healthScore >= 60
                        ? "amber"
                        : "red"
              }
            />
            <KpiTile
              label="Safe Manhours"
              value={NUM(h.manhours)}
              sub={`${h.manhourEntries} entries`}
              accent="teal"
            />
            <KpiTile
              label="TRCF"
              value={h.trcf ?? "—"}
              sub={h.trcf == null ? "No manhours recorded" : "Per 200,000 hours"}
              accent={h.trcf ? "red" : "green"}
            />
            <KpiTile
              label="Recordable Cases"
              value={h.recordableCases}
              sub="FAC + MTC + LTI"
              accent={h.recordableCases > 0 ? "red" : "green"}
            />
            <KpiTile
              label="UAUC Observations"
              value={NUM(h.uauc)}
              sub="Reported this period"
              accent="blue"
            />
            <KpiTile
              label="Audit Closure"
              value={h.auditClosure != null ? `${h.auditClosure}%` : "—"}
              sub={`${h.inspections} inspections`}
              accent="purple"
            />
          </KpiRow>

          <div className="flex gap-2.5 flex-wrap mt-4">
            <Chip label="Open incidents" value={h.openIncidents} accent="orange" />
            <Chip label="Open action items" value={data.actions?.open ?? 0} accent="amber" />
            <Chip label="Overdue actions" value={data.actions?.overdue ?? 0} accent="red" />
            <Chip label="Toolbox meetings" value={data.toolbox?.total ?? 0} accent="teal" />
            <Chip label="BOC observations" value={data.boc?.total ?? 0} accent="blue" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 mt-3.5">
            <ChartCard
              title="Safe Manhours by Location"
              height={CH}
              table={
                <DataTable
                  cols={["Location", "Manhours"]}
                  rows={data.manhours.byLocation.map((r) => [r.name, NUM(r.manhours)])}
                />
              }
            >
              {data.manhours.byLocation.length === 0 ? (
                <EmptyPlot>
                  No manhours recorded yet — this fills in from the Safe Manhours
                  page.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart
                    data={data.manhours.byLocation.map((r) => ({
                      name: r.name,
                      value: Number(r.manhours),
                    }))}
                    margin={{ top: 14, right: 8, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="name" tick={{ ...axisTick, fontSize: 9 }} interval={0} angle={-20} textAnchor="end" height={58} />
                    <YAxis tick={axisTick} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                    <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => NUM(v)} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Bar dataKey="value" fill={palette[0]} radius={[4, 4, 0, 0]} maxBarSize={34} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Incident Categories"
              height={CH}
              table={
                <DataTable
                  cols={["Category", "Count"]}
                  rows={data.incidents.categories.map((c) => [c.label, c.value])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart
                  data={data.incidents.categories.filter((c) => c.value > 0)}
                  layout="vertical"
                  margin={{ top: 4, right: 24, left: 88, bottom: 4 }}
                >
                  <CartesianGrid {...gridStyle} horizontal={false} />
                  <XAxis type="number" tick={axisTick} allowDecimals={false} />
                  <YAxis type="category" dataKey="label" tick={{ ...axisTick, fontSize: 9 }} width={86} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={16}>
                    {data.incidents.categories
                      .filter((c) => c.value > 0)
                      .map((c, i) => (
                        <Cell key={i} fill={c.recordable ? palette[5] : palette[2]} />
                      ))}
                    <LabelList dataKey="value" position="right" style={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="UAUC by Classification"
              height={CH}
              table={
                <DataTable
                  cols={["Classification", "Count"]}
                  rows={data.uauc.byClassification.map((r) => [r.name, r.value])}
                />
              }
            >
              {data.uauc.byClassification.length === 0 ? (
                <EmptyPlot>No UAUC observations recorded yet.</EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart data={data.uauc.byClassification} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="name" tick={{ ...axisTick, fontSize: 9 }} interval={0} angle={-15} textAnchor="end" height={50} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={40}>
                      {data.uauc.byClassification.map((_, i) => (
                        <Cell key={i} fill={palette[i % palette.length]} />
                      ))}
                      <LabelList dataKey="value" position="top" style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── Safe Manhour ────────────────────────────────────────────── */}
        <TabsContent value="manhour" className="mt-5">
          <SectionHeader>Safe Manhour</SectionHeader>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <ChartCard
              title="Manhours by Month"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Month", "Manhours"]}
                  rows={manhourMonths.map((r) => [r.label, NUM(r.manhours)])}
                />
              }
            >
              {manhourMonths.length === 0 ? (
                <EmptyPlot>No manhours recorded for this selection.</EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <LineChart data={manhourMonths} margin={{ top: 14, right: 16, left: 4, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="label" tick={{ ...axisTick, fontSize: 9 }} interval={Math.max(0, Math.floor(manhourMonths.length / 12))} />
                    <YAxis tick={axisTick} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                    <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => NUM(v)} />
                    <Line type="monotone" dataKey="manhours" name="Manhours" stroke={palette[0]} strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Manhours by Year"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Year", "Manhours"]}
                  rows={data.manhours.byYear.map((r) => [r.year, NUM(r.manhours)])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart
                  data={data.manhours.byYear.map((r) => ({
                    year: String(r.year),
                    value: Number(r.manhours),
                  }))}
                  margin={{ top: 14, right: 8, left: 4, bottom: 4 }}
                >
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis dataKey="year" tick={axisTick} />
                  <YAxis tick={axisTick} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                  <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => NUM(v)} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Bar dataKey="value" fill={palette[0]} radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <div className="mt-3.5">
            <ChartCard
              title="Manhours by Workforce Type"
              height={CH}
              table={
                <DataTable
                  cols={["Workforce", "Manhours"]}
                  rows={data.manhours.byWorkforce.map((r) => [r.name, NUM(r.manhours)])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart
                  data={data.manhours.byWorkforce.map((r) => ({
                    name: r.name,
                    value: Number(r.manhours),
                  }))}
                  margin={{ top: 14, right: 8, left: 4, bottom: 4 }}
                >
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis dataKey="name" tick={axisTick} />
                  <YAxis tick={axisTick} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                  <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => NUM(v)} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={44}>
                    {data.manhours.byWorkforce.map((_, i) => (
                      <Cell key={i} fill={palette[i % palette.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── UAUC ────────────────────────────────────────────────────── */}
        <TabsContent value="uauc" className="mt-5">
          <SectionHeader>UAUC Summary</SectionHeader>
          <KpiRow>
            <KpiTile label="Total Observations" value={NUM(data.uauc.totals?.total)} accent="teal" />
            <KpiTile label="Closed" value={NUM(data.uauc.totals?.closed)} accent="green" />
            <KpiTile
              label="Stop Work"
              value={NUM(data.uauc.totals?.stop_work)}
              sub="Authority exercised"
              accent="red"
            />
          </KpiRow>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="UAUC by Location"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Location", "Count"]}
                  rows={data.uauc.byLocation.map((r) => [r.name, r.value])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart data={data.uauc.byLocation} margin={{ top: 14, right: 8, left: -10, bottom: 4 }}>
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis dataKey="name" tick={{ ...axisTick, fontSize: 9 }} interval={0} angle={-20} textAnchor="end" height={58} />
                  <YAxis tick={axisTick} allowDecimals={false} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Bar dataKey="value" fill={palette[2]} radius={[4, 4, 0, 0]} maxBarSize={34} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="UAUC Trend"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Month", "Count"]}
                  rows={data.uauc.byMonth.map((r) => [r.month, r.value])}
                />
              }
            >
              <ResponsiveContainer>
                <LineChart data={data.uauc.byMonth} margin={{ top: 14, right: 16, left: -18, bottom: 4 }}>
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} interval={Math.max(0, Math.floor(data.uauc.byMonth.length / 12))} />
                  <YAxis tick={axisTick} allowDecimals={false} />
                  <RTooltip contentStyle={tooltipStyle} />
                  <Line type="monotone" dataKey="value" name="Observations" stroke={palette[2]} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── Audit ───────────────────────────────────────────────────── */}
        <TabsContent value="audit" className="mt-5">
          <SectionHeader>Audit and Inspection</SectionHeader>
          <KpiRow>
            <KpiTile label="Inspections" value={NUM(data.audit.totals?.total)} accent="teal" />
            <KpiTile label="Passed" value={NUM(data.audit.totals?.passed)} accent="green" />
            <KpiTile label="Failed" value={NUM(data.audit.totals?.failed)} accent="red" />
            <KpiTile label="Findings" value={NUM(data.audit.totals?.findings)} accent="amber" />
            <KpiTile label="Open Cases" value={NUM(data.audit.totals?.open_cases)} accent="orange" />
            <KpiTile
              label="Closure Rate"
              value={h.auditClosure != null ? `${h.auditClosure}%` : "—"}
              accent="purple"
            />
          </KpiRow>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Inspections by Type"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Type", "Count"]}
                  rows={data.audit.byType.map((r) => [r.name, r.value])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart data={data.audit.byType} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis dataKey="name" tick={axisTick} />
                  <YAxis tick={axisTick} allowDecimals={false} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={44}>
                    {data.audit.byType.map((_, i) => (
                      <Cell key={i} fill={palette[i % palette.length]} />
                    ))}
                    <LabelList dataKey="value" position="top" style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="Inspections by Month"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Month", "Total", "Failed"]}
                  rows={data.audit.byMonth.map((r) => [r.month, r.value, r.failed])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart data={data.audit.byMonth} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} />
                  <YAxis tick={axisTick} allowDecimals={false} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="value" name="Inspections" fill={palette[0]} radius={[4, 4, 0, 0]} maxBarSize={24} />
                  <Bar dataKey="failed" name="Failed" fill={palette[5]} radius={[4, 4, 0, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── Incidents ───────────────────────────────────────────────── */}
        <TabsContent value="incidents" className="mt-5">
          <SectionHeader>Incident Reporting</SectionHeader>
          <KpiRow>
            <KpiTile label="Total Incidents" value={h.totalIncidents} accent="teal" />
            <KpiTile label="Open" value={h.openIncidents} accent="orange" />
            <KpiTile label="Recordable" value={h.recordableCases} accent="red" />
            <KpiTile
              label="TRCF"
              value={h.trcf ?? "—"}
              sub="Per 200,000 hours"
              accent={h.trcf ? "red" : "green"}
            />
          </KpiRow>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Incidents by Location"
              height={CH_LG}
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
              title="Incidents by Year"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Year", "Count"]}
                  rows={data.incidents.byYear.map((r) => [r.year, r.value])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart
                  data={data.incidents.byYear.map((r) => ({ year: String(r.year), value: r.value }))}
                  margin={{ top: 14, right: 8, left: -18, bottom: 4 }}
                >
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis dataKey="year" tick={axisTick} />
                  <YAxis tick={axisTick} allowDecimals={false} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Bar dataKey="value" fill={palette[3]} radius={[4, 4, 0, 0]} maxBarSize={44}>
                    <LabelList dataKey="value" position="top" style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <p className="text-[10px] text-muted-foreground mt-3">
            Categories are matched from the free-text incident type on each
            record. Anything that doesn't match a known category is counted as
            "Uncategorised" rather than dropped — a miscategorised incident is a
            data problem to fix, a silently discarded one is not visible at all.
          </p>
        </TabsContent>

        {/* ── Leading & lagging ───────────────────────────────────────── */}
        <TabsContent value="kpi" className="mt-5">
          <SectionHeader>Leading and Lagging Indicators</SectionHeader>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <ChartCard
              title="Leading — proactive activity"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Indicator", "Count"]}
                  rows={data.kpi.leading.map((r) => [r.name, r.value])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart data={data.kpi.leading} layout="vertical" margin={{ top: 4, right: 28, left: 110, bottom: 4 }}>
                  <CartesianGrid {...gridStyle} horizontal={false} />
                  <XAxis type="number" tick={axisTick} allowDecimals={false} />
                  <YAxis type="category" dataKey="name" tick={{ ...axisTick, fontSize: 10 }} width={108} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Bar dataKey="value" fill={palette[0]} radius={[0, 4, 4, 0]} maxBarSize={22}>
                    <LabelList dataKey="value" position="right" style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="Lagging — outcomes"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Indicator", "Count"]}
                  rows={data.kpi.lagging.map((r) => [r.name, r.value])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart data={data.kpi.lagging} layout="vertical" margin={{ top: 4, right: 28, left: 110, bottom: 4 }}>
                  <CartesianGrid {...gridStyle} horizontal={false} />
                  <XAxis type="number" tick={axisTick} allowDecimals={false} />
                  <YAxis type="category" dataKey="name" tick={{ ...axisTick, fontSize: 10 }} width={108} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Bar dataKey="value" fill={palette[5]} radius={[0, 4, 4, 0]} maxBarSize={22}>
                    <LabelList dataKey="value" position="right" style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
          <p className="text-[10px] text-muted-foreground mt-3">
            Leading indicators count what was done to prevent harm; lagging
            indicators count what happened. They are kept as two separate lists
            so neither can be presented as the other.
          </p>
        </TabsContent>

        {/* ── Risk ────────────────────────────────────────────────────── */}
        <TabsContent value="risk" className="mt-5">
          <SectionHeader>Risk Register / HIRARC</SectionHeader>
          <KpiRow>
            {["Critical", "High", "Medium", "Low"].map((band) => (
              <KpiTile
                key={band}
                label={`${band} Risk`}
                value={data.risk.byBand.find((b) => b.name === band)?.value ?? 0}
                sub="Active assessments"
                accent={RISK_ACCENT[band] ?? "teal"}
              />
            ))}
          </KpiRow>
          <div className="mt-3.5">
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
                      {data.risk.byBand.map((_, i) => (
                        <Cell key={i} fill={palette[i % palette.length]} />
                      ))}
                      <LabelList dataKey="value" position="top" style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── PPE ─────────────────────────────────────────────────────── */}
        <TabsContent value="ppe" className="mt-5">
          <SectionHeader>PPE Management</SectionHeader>
          <KpiRow>
            <KpiTile label="Item Types" value={data.ppe.stock.length} accent="teal" />
            <KpiTile
              label="Critical"
              value={data.ppe.stock.filter((s) => s.status === "critical").length}
              sub="At or below minimum"
              accent="red"
            />
            <KpiTile
              label="Reorder"
              value={data.ppe.stock.filter((s) => s.status === "reorder").length}
              sub="At reorder level"
              accent="amber"
            />
            <KpiTile
              label="Healthy"
              value={data.ppe.stock.filter((s) => s.status === "ok").length}
              accent="green"
            />
          </KpiRow>
          <div className="mt-3.5">
            <ReportCard
              title="Stock on Hand"
              bodyClassName="overflow-y-auto max-h-[420px] -mx-4 px-4"
            >
              <DataTable
                cols={["Item", "On hand", "Minimum", "Reorder at", "Status"]}
                rows={data.ppe.stock.map((s) => [
                  s.name,
                  `${NUM(s.on_hand)} ${s.unit}`,
                  NUM(s.min_stock),
                  NUM(s.reorder_level),
                  s.status === "critical"
                    ? "Critical"
                    : s.status === "reorder"
                      ? "Reorder"
                      : "OK",
                ])}
                empty="No PPE items registered yet."
              />
            </ReportCard>
          </div>
          <p className="text-[10px] text-muted-foreground mt-3">
            On-hand is derived as received minus issued, never stored — every
            figure here traces back to the receipts and issuances that produced
            it.
          </p>
        </TabsContent>

        {/* ── Plant entry ─────────────────────────────────────────────── */}
        <TabsContent value="entry" className="mt-5">
          <SectionHeader>Plant Entry Validity</SectionHeader>
          <KpiRow>
            <KpiTile label="Personnel" value={NUM(data.entry?.total)} accent="teal" />
            <KpiTile label="Valid" value={NUM(data.entry?.valid)} sub="Beyond 60 days" accent="green" />
            <KpiTile label="Expiring" value={NUM(data.entry?.expiring)} sub="Within 60 days" accent="amber" />
            <KpiTile label="Expired" value={NUM(data.entry?.expired)} accent="red" />
            <KpiTile
              label="Incomplete"
              value={NUM(data.entry?.incomplete)}
              sub="Missing a certificate"
              accent="orange"
            />
          </KpiRow>
          <p className="text-[10px] text-muted-foreground mt-3">
            PIMS validity is the earliest of the five base certificates and is
            never stored. Anyone missing any of the five has no PIMS validity at
            all — counted as "Incomplete", which is a different state from
            expired and needs a different action.
          </p>
        </TabsContent>
      </Tabs>
    </div>
  );
}
