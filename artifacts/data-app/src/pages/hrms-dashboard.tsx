import { useMemo, useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  LayoutDashboard,
  Users,
  Briefcase,
  Wallet,
  GraduationCap,
  Star,
  TrendingUp,
  ClipboardList,
  Send,
  Smile,
  Frown,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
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
  UNSPECIFIED_COLOR,
  useIsDark,
  type AccentKey,
} from "@/lib/chart-palette";
import { listDepartments, listGrades } from "@/lib/hrms-api";
import {
  SectionHeader,
  FilterBar,
  FilterSelect,
  KpiTile,
  KpiRow,
  StatTile,
  Chip,
  ProgressRow,
  ChartCard,
  ReportCard,
  DataTable,
  ReportTabsList,
  ReportTab,
} from "@/components/report-ui";

const MYR = (n: number) => `RM ${Math.round(n).toLocaleString("en-MY")}`;

/** Compact form for KPI tiles, where "RM 128,400" would wrap. */
const MYRk = (n: number) =>
  n >= 1000 ? `RM ${(n / 1000).toFixed(1)}K` : `RM ${Math.round(n)}`;

/** Chart heights, matching the two sizes the source report uses. */
const CH = 200;
const CH_LG = 255;

interface DashboardData {
  /** What the server actually applied, plus the panels that could not honour it. */
  filters: {
    departmentId: number | null;
    employmentType: string | null;
    gradeId: number | null;
    active: boolean;
    unfiltered: string[];
  };
  headline: {
    total: number;
    fte: number;
    ics: number;
    intern: number;
    exited: number;
    avg_age: string | null;
    attrition_rate: string | null;
  };
  demographics: {
    byDepartment: { name: string; value: number }[];
    byGender: { name: string; value: number }[];
    byLocation: { name: string; value: number }[];
    byEducation: { name: string; value: number }[];
    byEducationLevel: { name: string; value: number }[];
    byGrade: { name: string; value: number }[];
    byAgeBand: { band: string; employment_type: string; value: number }[];
    gradeByDepartment: { department: string; level: string; value: number }[];
  };
  headcount: {
    headcountByYear: { year: number; value: number }[];
    hiresByYear: { year: number; hires: number }[];
    exitsByYear: { year: number; exits: number }[];
    onboardingByDeptYear: { year: number; department: string; value: number }[];
    hiresByMonth: {
      month: string;
      fte: number;
      ics: number;
      intern: number;
      total: number;
    }[];
    onboardingByDeptMonth: {
      month: string;
      department: string | null;
      value: number;
    }[];
  };
  /**
   * Absent entirely when the signed-in user may not see grade salary bands
   * (server withholds it — see canReadCompensation). Its presence is what
   * decides whether the Payroll tab exists at all.
   */
  payroll?: {
    byDepartment: {
      name: string;
      headcount: number;
      monthly_cost: string;
      avg_per_head: string;
    }[];
    byType: { name: string; headcount: number; monthly_cost: string }[];
    trend: { month: string; headcount: number; monthly_cost: string }[];
  };
  hiring: {
    byStatus: { name: string; value: number }[];
    byDepartment: { name: string; value: number }[];
  };
  training: {
    byDepartment: {
      name: string;
      actual_hours: number;
      completed: number;
      planned: number;
      in_progress: number;
    }[];
    byCategory: { name: string; completed: number; hours: number }[];
    budget: { name: string; spent: string; budget: string }[];
    targets: {
      name: string;
      target_per_head: number;
      target_hours: number;
      actual_hours: number;
    }[];
    summary: {
      sessions_this_year: number;
      employees_trained: number;
      total_hours: string;
      assigned_records: number;
      completed_records: number;
    };
    plannedSessions: {
      title: string; session_date: string | null; trainer: string | null;
      hours: string | null; budget: string | null;
      department_scope: string | null; course_name: string | null;
    }[];
    recentSessions: {
      title: string; session_date: string | null; trainer: string | null;
      hours: string | null; cost: string | null; category: string | null;
      course_name: string | null; attendees: number;
    }[];
  };
  satisfaction: {
    trend: { period: string; nps: number | null; esi: string | null; source: string }[];
    byDepartment: {
      department: string | null; responses: number; reportable: boolean;
      nps: number | null; esi: number | null;
    }[];
    latest: {
      period: string;
      responses: number;
      computed: boolean;
      nps: number | null;
      esi: number | null;
      promoters: number | null;
      detractors: number | null;
    } | null;
  };
}

/** Accent rotation for tiles built from a variable-length list. */
const ACCENT_CYCLE: AccentKey[] = [
  "teal",
  "blue",
  "amber",
  "purple",
  "green",
  "orange",
];

/** Single-measure category bar. One series ⇒ no legend; the title names it. */
function CategoryBar({
  data,
  color,
  labelled = true,
}: {
  data: { name: string; value: number }[];
  color: string;
  labelled?: boolean;
}) {
  return (
    <ResponsiveContainer>
      <BarChart data={data} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
        <CartesianGrid {...gridStyle} vertical={false} />
        <XAxis dataKey="name" tick={axisTick} interval={0} angle={-18} textAnchor="end" height={52} />
        <YAxis tick={axisTick} allowDecimals={false} />
        <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
        <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} maxBarSize={38}>
          {labelled && (
            <LabelList
              dataKey="value"
              position="top"
              style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
            />
          )}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/**
 * Share-of-total donut.
 *
 * The percentage is what the reader is here for, so it is drawn on the slice
 * rather than left to a tooltip — a printed dashboard has no hover. Slices
 * under 6% get no inline label because the text would overflow the arc; the
 * legend and the card's table view carry them instead.
 */
function ShareDonut({
  data,
  colors,
}: {
  data: { name: string; value: number }[];
  colors: readonly string[];
}) {
  const dark = useIsDark();
  const total = data.reduce((s, r) => s + r.value, 0);
  const pct = (v: number) => (total > 0 ? (v / total) * 100 : 0);
  // The palette holds six hues and is documented as never cycled — slot 7
  // reusing slot 1's colour puts two different departments in the same
  // colour on one ring. Past six the tail folds into a neutral "Other"
  // instead; the card's table view still lists every category in full.
  const slices =
    data.length > colors.length
      ? [
          ...data.slice(0, colors.length),
          {
            name: `Other (${data.length - colors.length})`,
            value: data
              .slice(colors.length)
              .reduce((t, r) => t + r.value, 0),
          },
        ]
      : data;
  const sliceColor = (i: number) =>
    i < colors.length
      ? colors[i]
      : UNSPECIFIED_COLOR[dark ? "dark" : "light"];
  return (
    <ResponsiveContainer>
      <PieChart>
        <Pie
          data={slices}
          cx="50%"
          cy="45%"
          innerRadius="50%"
          outerRadius="78%"
          dataKey="value"
          paddingAngle={2}
          labelLine={false}
          label={(props: any) =>
            pct(props.value) >= 6 ? `${pct(props.value).toFixed(0)}%` : ""
          }
        >
          {slices.map((_, i) => (
            <Cell key={i} fill={sliceColor(i)} />
          ))}
        </Pie>
        <RTooltip
          contentStyle={tooltipStyle}
          formatter={(v: number, name: string) => [
            `${v} (${pct(v).toFixed(1)}%)`,
            name,
          ]}
        />
        <Legend iconSize={8} iconType="circle" wrapperStyle={{ fontSize: 10 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

/**
 * Waterfall tooltip — a floating bar is meaningless without the numbers that
 * put it where it is, so the opening and closing counts are named explicitly
 * alongside the hires and exits that moved it.
 */
function WaterfallTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div style={tooltipStyle as React.CSSProperties} className="text-xs">
      <p className="font-medium mb-1">{r.label}</p>
      {r.isTotal ? (
        <p>Current headcount: {r.total}</p>
      ) : (
        <>
          <p>Opened at {r.opening}</p>
          <p>
            Net {r.net >= 0 ? "+" : ""}
            {r.net} ({r.hires} joined, {r.exits} left)
          </p>
          <p>Closed at {r.closing}</p>
        </>
      )}
    </div>
  );
}

/** Centred message filling a chart slot that has nothing to plot yet. */
function EmptyPlot({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-full flex items-center justify-center text-center px-6">
      <p className="text-xs text-muted-foreground">{children}</p>
    </div>
  );
}

export default function HrmsDashboardPage() {
  const palette = useChartPalette();

  // "all" is the cleared state for each filter rather than a value, so the
  // query string only ever carries filters that are actually set.
  const [departmentId, setDepartmentId] = useState("all");
  const [employmentType, setEmploymentType] = useState("all");
  const [gradeId, setGradeId] = useState("all");
  const filtersActive =
    departmentId !== "all" || employmentType !== "all" || gradeId !== "all";

  const resetFilters = () => {
    setDepartmentId("all");
    setEmploymentType("all");
    setGradeId("all");
  };

  const { data: departments = [] } = useQuery({
    queryKey: ["hrms-departments"],
    queryFn: listDepartments,
  });
  const { data: grades = [] } = useQuery({
    queryKey: ["hrms-grades"],
    queryFn: listGrades,
  });

  const { data, isLoading, isFetching } = useQuery<DashboardData>({
    queryKey: ["hrms-dashboard", departmentId, employmentType, gradeId],
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (departmentId !== "all") qs.set("departmentId", departmentId);
      if (employmentType !== "all") qs.set("employmentType", employmentType);
      if (gradeId !== "all") qs.set("gradeId", gradeId);
      const res = await fetch(`/api/hrms/dashboard?${qs}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to load dashboard");
      return res.json();
    },
    // Keep the previous result on screen while a filter change is in flight —
    // otherwise every filter tap blanks the whole page back to "Loading…".
    placeholderData: keepPreviousData,
  });

  // Hires and exits share a year axis; merged so the two series line up.
  const ageByType = useMemo(() => {
    if (!data) return [];
    const bands = ["20-24", "25-29", "30-34", "35-39", "40+"];
    return bands.map((b) => {
      const row: Record<string, string | number> = { band: b };
      ["FTE", "ICS", "Intern"].forEach((t) => {
        row[t] =
          data.demographics.byAgeBand.find(
            (r) => r.band === b && r.employment_type === t,
          )?.value ?? 0;
      });
      return row;
    });
  }, [data]);

  const satTrend = useMemo(
    () =>
      (data?.satisfaction.trend ?? []).map((r) => ({
        period: r.period,
        ENP: r.nps,
        "ESI ×20": r.esi != null ? Math.round(Number(r.esi) * 20) : null,
      })),
    [data],
  );

  /**
   * Headcount as a waterfall: where each year's number came from.
   *
   * The step per year is taken from `headcountByYear`, which is the same
   * series the old line chart drew — so the chart still agrees with the KPI
   * tiles. Hires and exits ride along in the tooltip as the explanation for
   * the step, not as its source: they count events during the year, while the
   * headcount series counts people standing at year end, and the two need not
   * reconcile exactly when a joiner also leaves inside the same year.
   */
  const headcountWaterfall = useMemo(() => {
    if (!data) return [];
    const hires = new Map(
      data.headcount.hiresByYear.map((r) => [r.year, r.hires]),
    );
    const exits = new Map(
      data.headcount.exitsByYear.map((r) => [r.year, r.exits]),
    );
    const rows: Record<string, any>[] = [];
    let prev = 0;
    for (const r of data.headcount.headcountByYear) {
      const net = r.value - prev;
      rows.push({
        label: String(r.year),
        // The invisible pedestal that floats the step to the right height.
        base: net >= 0 ? prev : r.value,
        rise: net >= 0 ? net : 0,
        fall: net < 0 ? -net : 0,
        total: 0,
        opening: prev,
        closing: r.value,
        net,
        hires: hires.get(r.year) ?? 0,
        exits: exits.get(r.year) ?? 0,
        isTotal: false,
      });
      prev = r.value;
    }
    if (rows.length > 0) {
      rows.push({
        label: "Current",
        base: 0,
        rise: 0,
        fall: 0,
        total: prev,
        isTotal: true,
      });
    }
    return rows;
  }, [data]);

  /** New hires per month, stacked by employment type. */
  const hiresByMonth = useMemo(
    () =>
      (data?.headcount.hiresByMonth ?? []).map((r) => ({
        month: r.month,
        FTE: r.fte,
        ICS: r.ics,
        Intern: r.intern,
        total: r.total,
      })),
    [data],
  );

  /**
   * Onboarding per month, stacked by department.
   *
   * `department` is null for a month with no hires at all — the query emits
   * every month in the window so the gaps stay visible — so those rows must
   * not become a "null" series.
   */
  const onboardingByMonth = useMemo(() => {
    if (!data) return { rows: [], depts: [] as string[] };
    const src = data.headcount.onboardingByDeptMonth;
    const depts = [
      ...new Set(
        src.filter((r) => r.department && r.value > 0).map((r) => r.department!),
      ),
    ];
    const months = [...new Set(src.map((r) => r.month))];
    const rows = months.map((m) => {
      const row: Record<string, string | number> = { month: m };
      depts.forEach((d) => {
        row[d] =
          src.find((r) => r.month === m && r.department === d)?.value ?? 0;
      });
      return row;
    });
    return { rows, depts };
  }, [data]);

  // Grade mix per department, stacked by grade level (3 series, not 11 codes).
  const gradeByDept = useMemo(() => {
    if (!data) return { rows: [], levels: [] as string[] };
    const src = data.demographics.gradeByDepartment;
    const levels = [...new Set(src.map((r) => r.level))];
    const depts = [...new Set(src.map((r) => r.department))];
    const rows = depts.map((d) => {
      const row: Record<string, string | number> = { department: d };
      levels.forEach((l) => {
        row[l] = src.find((r) => r.department === d && r.level === l)?.value ?? 0;
      });
      return row;
    });
    return { rows, levels };
  }, [data]);

  const payrollTotal = useMemo(
    () =>
      (data?.payroll?.byType ?? []).reduce(
        (s, r) => s + Number(r.monthly_cost || 0),
        0,
      ),
    [data],
  );

  const trainingBudgetTotals = useMemo(() => {
    const rows = data?.training.budget ?? [];
    return {
      spent: rows.reduce((s, r) => s + Number(r.spent || 0), 0),
      budget: rows.reduce((s, r) => s + Number(r.budget || 0), 0),
    };
  }, [data]);

  if (isLoading || !data) {
    return (
      <div className="p-6 max-w-[1700px] mx-auto">
        <p className="text-sm text-muted-foreground">Loading dashboard…</p>
      </div>
    );
  }

  const h = data.headline;
  const headcount = h.total;
  const ts = data.training.summary;
  const trainingHours = Number(ts?.total_hours ?? 0);
  const sat = data.satisfaction.latest;

  return (
    <div className="p-6 space-y-5 max-w-[1700px] mx-auto">
      {/* ── Page header ── */}
      <div className="flex items-center gap-2.5 flex-wrap">
        <LayoutDashboard className="w-5 h-5 text-primary" />
        <h1 className="font-display text-[22px] font-bold uppercase tracking-[0.16em] leading-none">
          HR Analytics Dashboard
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

      {/* ── Filters ── */}
      <FilterBar active={filtersActive} onReset={resetFilters}>
        <FilterSelect
          label="Department"
          value={departmentId}
          onChange={setDepartmentId}
          allLabel="All Departments"
          options={departments.map((d) => ({
            value: String(d.id),
            label: d.name,
          }))}
        />
        <FilterSelect
          label="Employment Type"
          value={employmentType}
          onChange={setEmploymentType}
          allLabel="All Types"
          options={[
            { value: "FTE", label: "FTE" },
            { value: "ICS", label: "ICS" },
            { value: "Intern", label: "Intern" },
          ]}
        />
        <FilterSelect
          label="Position Grade"
          value={gradeId}
          onChange={setGradeId}
          allLabel="All Grades"
          options={grades.map((g) => ({
            value: String(g.id),
            label: g.code,
          }))}
        />
      </FilterBar>

      {/*
        Named explicitly rather than left to be discovered: a filtered KPI row
        sitting above an unfiltered panel, with nothing saying so, is how a
        dashboard gets quietly misread.
      */}
      {data.filters?.active && data.filters.unfiltered.length > 0 && (
        <p className="text-[11px] text-muted-foreground -mt-2">
          Not affected by the current filter:{" "}
          {data.filters.unfiltered.join(", ")} — a training session is
          scheduled rather than staffed, and recruitment and survey records
          carry a department but no employment type or grade.
        </p>
      )}

      <Tabs defaultValue="summary">
        <ReportTabsList>
          <ReportTab value="summary" icon={<LayoutDashboard className="w-3.5 h-3.5" />}>
            Main Summary
          </ReportTab>
          <ReportTab value="demographics" icon={<Users className="w-3.5 h-3.5" />}>
            Demographics
          </ReportTab>
          <ReportTab value="hiring" icon={<Briefcase className="w-3.5 h-3.5" />}>
            Hiring Pipeline
          </ReportTab>
          <ReportTab value="satisfaction" icon={<Star className="w-3.5 h-3.5" />}>
            Satisfaction
          </ReportTab>
          {data.payroll && (
            <ReportTab value="payroll" icon={<Wallet className="w-3.5 h-3.5" />}>
              Payroll
            </ReportTab>
          )}
          <ReportTab value="training" icon={<GraduationCap className="w-3.5 h-3.5" />}>
            Training
          </ReportTab>
        </ReportTabsList>

        {/* ── Summary ─────────────────────────────────────────────────── */}
        <TabsContent value="summary" className="mt-5">
          <SectionHeader>Main HR Summary</SectionHeader>

          <KpiRow>
            <KpiTile label="Total Headcount" value={h.total} sub="Active employees" accent="teal" />
            <KpiTile label="Active FTE" value={h.fte} sub="Full-time employees" accent="teal" />
            <KpiTile label="Active ICS" value={h.ics} sub="Contract staff" accent="blue" />
            <KpiTile label="Active Interns" value={h.intern} sub="Internship programme" accent="amber" />
            <KpiTile
              label="Average Age"
              value={h.avg_age ?? "—"}
              sub={h.avg_age ? "Years" : "Needs dates of birth"}
              accent="purple"
            />
            <KpiTile
              label="Attrition Rate"
              value={h.attrition_rate != null ? `${h.attrition_rate}%` : "—"}
              sub={`${h.exited} exits on record`}
              accent="orange"
            />
          </KpiRow>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 mt-3.5">
            <ChartCard
              title="Department Headcount"
              height={CH}
              aside={
                data.demographics.byDepartment.length > 6 ? (
                  <p className="text-[10px] text-muted-foreground mb-1">
                    The {data.demographics.byDepartment.length - 6} smallest
                    departments are grouped as "Other" — the table view lists
                    every one.
                  </p>
                ) : undefined
              }
              table={
                <DataTable
                  cols={["Department", "Headcount", "Share"]}
                  rows={(() => {
                    const total = data.demographics.byDepartment.reduce(
                      (t, r) => t + r.value,
                      0,
                    );
                    return data.demographics.byDepartment.map((r) => [
                      r.name,
                      r.value,
                      total > 0 ? `${((r.value / total) * 100).toFixed(1)}%` : "—",
                    ]);
                  })()}
                />
              }
            >
              {data.demographics.byDepartment.length === 0 ? (
                <EmptyPlot>
                  No employees are assigned to a department yet.
                </EmptyPlot>
              ) : (
                <ShareDonut
                  data={data.demographics.byDepartment}
                  colors={palette}
                />
              )}
            </ChartCard>

            {/* Waterfall rather than a line: the question is not "what shape
                was the curve" but "what did each year add or take away", and
                a floating step answers that directly. */}
            <ChartCard
              title="Employee Count by Year"
              height={CH}
              table={
                <DataTable
                  cols={["Year", "Opening", "Joined", "Left", "Net", "Closing"]}
                  rows={headcountWaterfall
                    .filter((r) => !r.isTotal)
                    .map((r) => [
                      r.label,
                      r.opening,
                      r.hires,
                      r.exits,
                      `${r.net >= 0 ? "+" : ""}${r.net}`,
                      r.closing,
                    ])}
                />
              }
            >
              {headcountWaterfall.length === 0 ? (
                <EmptyPlot>
                  Headcount by year needs join dates on the employee records.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart
                    data={headcountWaterfall}
                    margin={{ top: 16, right: 12, left: -18, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip
                      content={<WaterfallTooltip />}
                      cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
                    />
                    {/* The pedestal carries no meaning of its own — it exists
                        to lift the visible step to the running total. */}
                    <Bar
                      dataKey="base"
                      stackId="w"
                      fill="transparent"
                      isAnimationActive={false}
                    />
                    <Bar dataKey="rise" stackId="w" fill={palette[0]} maxBarSize={34}>
                      <LabelList
                        dataKey="net"
                        position="top"
                        formatter={(v: number) => (v > 0 ? `+${v}` : "")}
                        style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                      />
                    </Bar>
                    <Bar dataKey="fall" stackId="w" fill={palette[5]} maxBarSize={34}>
                      <LabelList
                        dataKey="net"
                        position="top"
                        formatter={(v: number) => (v < 0 ? String(v) : "")}
                        style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                      />
                    </Bar>
                    <Bar dataKey="total" stackId="w" fill={palette[2]} maxBarSize={34}>
                      <LabelList
                        dataKey="total"
                        position="top"
                        formatter={(v: number) => (v > 0 ? String(v) : "")}
                        style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            {/* Level, not discipline. Grouping the free-text field gave one
                bar per job title; the level is a ladder, so it is drawn in
                ladder order rather than sorted by count. */}
            <ChartCard
              title="Employee Education Level"
              height={CH}
              table={
                <DataTable
                  cols={["Education Level", "Count"]}
                  rows={data.demographics.byEducationLevel.map((r) => [
                    r.name,
                    r.value,
                  ])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart
                  data={data.demographics.byEducationLevel}
                  layout="vertical"
                  margin={{ top: 4, right: 24, left: 76, bottom: 4 }}
                >
                  <CartesianGrid {...gridStyle} horizontal={false} />
                  <XAxis type="number" tick={axisTick} allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    tick={{ ...axisTick, fontSize: 9 }}
                    width={74}
                  />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Bar dataKey="value" fill={palette[2]} radius={[0, 4, 4, 0]} maxBarSize={14}>
                    <LabelList
                      dataKey="value"
                      position="right"
                      style={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            {/* Stacked, not grouped: the month's intake is the bar height and
                the split says what kind of intake it was. Every month in the
                window is plotted, including the empty ones — dropping them
                would close the gaps and make a quiet quarter read as steady
                hiring. */}
            <ChartCard
              title="New Hires by Month"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Month", "FTE", "ICS", "Intern", "Total"]}
                  rows={hiresByMonth.map((r) => [
                    r.month,
                    r.FTE,
                    r.ICS,
                    r.Intern,
                    r.total,
                  ])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart
                  data={hiresByMonth}
                  margin={{ top: 14, right: 8, left: -18, bottom: 4 }}
                >
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ ...axisTick, fontSize: 9 }}
                    interval={1}
                    angle={-35}
                    textAnchor="end"
                    height={52}
                  />
                  <YAxis tick={axisTick} allowDecimals={false} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="FTE" stackId="hire" fill={palette[0]} maxBarSize={26} />
                  <Bar dataKey="ICS" stackId="hire" fill={palette[2]} maxBarSize={26} />
                  <Bar dataKey="Intern" stackId="hire" fill={palette[1]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            {/* Same intake as the chart on the left, cut by department. The
                palette holds six hues and is never cycled, so departments
                past the sixth are named in the table view rather than being
                given a colour that already means another team. */}
            <ChartCard
              title="Employee Onboarding by Month and Department"
              height={CH_LG}
              aside={
                onboardingByMonth.depts.length > 6 ? (
                  <p className="text-[10px] text-muted-foreground mb-1">
                    Showing the first 6 of {onboardingByMonth.depts.length}{" "}
                    departments — the rest are in the table view.
                  </p>
                ) : undefined
              }
              table={
                <DataTable
                  cols={["Month", ...onboardingByMonth.depts]}
                  rows={onboardingByMonth.rows.map((r) => [
                    r.month as string,
                    ...onboardingByMonth.depts.map((d) => r[d] as number),
                  ])}
                />
              }
            >
              {onboardingByMonth.depts.length === 0 ? (
                <EmptyPlot>
                  No one has been onboarded into a department in the last 24
                  months.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart
                    data={onboardingByMonth.rows}
                    margin={{ top: 14, right: 8, left: -18, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis
                      dataKey="month"
                      tick={{ ...axisTick, fontSize: 9 }}
                      interval={1}
                      angle={-35}
                      textAnchor="end"
                      height={52}
                    />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    {onboardingByMonth.depts.slice(0, 6).map((d, i) => (
                      <Bar
                        key={d}
                        dataKey={d}
                        stackId="dept"
                        fill={palette[i % palette.length]}
                        maxBarSize={26}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── Demographics ────────────────────────────────────────────── */}
        <TabsContent value="demographics" className="mt-5">
          <SectionHeader>Workforce Demographics</SectionHeader>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
            <ChartCard
              title="Gender Distribution"
              height={CH}
              table={
                <DataTable
                  cols={["Gender", "Count"]}
                  rows={data.demographics.byGender.map((r) => [r.name, r.value])}
                />
              }
            >
              <CategoryBar data={data.demographics.byGender} color={palette[4]} />
            </ChartCard>

            <ChartCard
              title="Age Distribution by Type"
              height={CH}
              table={
                <DataTable
                  cols={["Band", "FTE", "ICS", "Intern"]}
                  rows={ageByType.map((r) => [
                    r.band as string,
                    r.FTE as number,
                    r.ICS as number,
                    r.Intern as number,
                  ])}
                />
              }
            >
              {data.demographics.byAgeBand.length === 0 ? (
                <EmptyPlot>
                  No dates of birth recorded yet — this chart fills in as they're
                  entered in the Employee Directory.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart data={ageByType} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="band" tick={axisTick} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="FTE" fill={palette[0]} radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="ICS" fill={palette[1]} radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="Intern" fill={palette[2]} radius={[4, 4, 0, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Position Grade Distribution"
              height={CH}
              table={
                <DataTable
                  cols={["Grade", "Count"]}
                  rows={data.demographics.byGrade.map((r) => [r.name, r.value])}
                />
              }
            >
              <CategoryBar data={data.demographics.byGrade} color={palette[3]} />
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Employee Locality by State"
              height={CH_LG}
              table={
                <DataTable
                  cols={["State", "Count"]}
                  rows={data.demographics.byLocation.map((r) => [r.name, r.value])}
                />
              }
            >
              <CategoryBar data={data.demographics.byLocation} color={palette[1]} />
            </ChartCard>

            <ChartCard
              title="Grade Level by Department"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Department", ...gradeByDept.levels]}
                  rows={gradeByDept.rows.map((r) => [
                    r.department as string,
                    ...gradeByDept.levels.map((l) => r[l] as number),
                  ])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart data={gradeByDept.rows} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis dataKey="department" tick={axisTick} interval={0} angle={-18} textAnchor="end" height={52} />
                  <YAxis tick={axisTick} allowDecimals={false} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  {gradeByDept.levels.map((l, i) => (
                    <Bar
                      key={l}
                      dataKey={l}
                      stackId="grade"
                      fill={palette[i % palette.length]}
                      maxBarSize={38}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── Hiring ──────────────────────────────────────────────────── */}
        <TabsContent value="hiring" className="mt-5">
          <SectionHeader>Hiring Pipeline</SectionHeader>

          <div className="flex gap-2.5 flex-wrap mb-4">
            <Chip
              label="Total Requests"
              value={data.hiring.byStatus.reduce((s, r) => s + r.value, 0)}
              accent="teal"
            />
            {data.hiring.byStatus.map((s, i) => (
              <Chip
                key={s.name}
                label={s.name}
                value={s.value}
                accent={ACCENT_CYCLE[(i + 1) % ACCENT_CYCLE.length]}
              />
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <ChartCard
              title="Recruitment Status Overview"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Status", "Requests"]}
                  rows={data.hiring.byStatus.map((r) => [r.name, r.value])}
                />
              }
            >
              {data.hiring.byStatus.length === 0 ? (
                <EmptyPlot>
                  No recruitment requests raised yet — this fills in from the
                  Recruitment page.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart
                    data={data.hiring.byStatus}
                    margin={{ top: 14, right: 8, left: -18, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="name" tick={axisTick} />
                    <YAxis tick={axisTick} allowDecimals={false} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={44}>
                      {data.hiring.byStatus.map((_, i) => (
                        <Cell key={i} fill={palette[i % palette.length]} />
                      ))}
                      <LabelList
                        dataKey="value"
                        position="top"
                        style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Requests by Department"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Department", "Requests"]}
                  rows={data.hiring.byDepartment.map((r) => [r.name, r.value])}
                />
              }
            >
              <CategoryBar data={data.hiring.byDepartment} color={palette[2]} />
            </ChartCard>
          </div>
        </TabsContent>

        {/* ── Satisfaction ────────────────────────────────────────────── */}
        <TabsContent value="satisfaction" className="mt-5">
          <SectionHeader
            right={
              sat && (
                <span className="text-[11px] text-muted-foreground normal-case">
                  Latest round: {sat.period}
                </span>
              )
            }
          >
            Employee Satisfaction
          </SectionHeader>

          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <StatTile
              icon={<TrendingUp className="w-5 h-5" />}
              label="ENP Score"
              value={sat?.nps ?? "—"}
              sub="Net Promoter"
              accent="teal"
            />
            <StatTile
              icon={<ClipboardList className="w-5 h-5" />}
              label="ESI Score"
              value={sat?.esi?.toFixed(1) ?? "—"}
              sub="Satisfaction Index"
              accent="blue"
            />
            <StatTile
              icon={<Users className="w-5 h-5" />}
              label="Respondents"
              value={sat?.responses ?? "—"}
              sub="Total responses"
              accent="purple"
            />
            <StatTile
              icon={<Send className="w-5 h-5" />}
              label="Response Rate"
              value={
                sat && headcount > 0
                  ? `${Math.round((sat.responses / headcount) * 100)}%`
                  : "—"
              }
              sub="Of active workforce"
              accent="amber"
            />
            <StatTile
              icon={<Smile className="w-5 h-5" />}
              label="Promoters"
              value={sat?.promoters ?? "—"}
              sub="Scored 9–10"
              accent="green"
            />
            <StatTile
              icon={<Frown className="w-5 h-5" />}
              label="Detractors"
              value={sat?.detractors ?? "—"}
              sub="Scored 0–6"
              accent="orange"
            />
          </div>

          {sat && !sat.computed && (
            <p className="text-[10px] text-muted-foreground mt-2">
              The latest round carries a company-wide score only — individual
              responses were not captured for it, so the promoter and detractor
              split is unavailable.
            </p>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="ENP by Department"
              height={CH}
              table={
                <DataTable
                  cols={["Department", "Responses", "ENP"]}
                  rows={data.satisfaction.byDepartment.map((r) => [
                    r.department ?? "—",
                    r.responses,
                    r.reportable ? (r.nps ?? "—") : "withheld",
                  ])}
                />
              }
            >
              {data.satisfaction.byDepartment.length === 0 ? (
                <EmptyPlot>
                  No individual responses recorded yet. Historical rounds carry a
                  company-wide score only, so there is nothing to split by
                  department.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart
                    data={data.satisfaction.byDepartment.filter((r) => r.reportable)}
                    margin={{ top: 14, right: 8, left: -18, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="department" tick={axisTick} interval={0} angle={-18} textAnchor="end" height={52} />
                    <YAxis tick={axisTick} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Bar dataKey="nps" name="ENP" fill={palette[0]} radius={[4, 4, 0, 0]} maxBarSize={38}>
                      <LabelList dataKey="nps" position="top" style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="ESI by Department"
              height={CH}
              table={
                <DataTable
                  cols={["Department", "Responses", "ESI"]}
                  rows={data.satisfaction.byDepartment.map((r) => [
                    r.department ?? "—",
                    r.responses,
                    r.reportable ? (r.esi?.toFixed(1) ?? "—") : "withheld",
                  ])}
                />
              }
            >
              {data.satisfaction.byDepartment.length === 0 ? (
                <EmptyPlot>
                  Fills in once individual responses are recorded for a round.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart
                    data={data.satisfaction.byDepartment.filter((r) => r.reportable)}
                    margin={{ top: 14, right: 8, left: -18, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="department" tick={axisTick} interval={0} angle={-18} textAnchor="end" height={52} />
                    <YAxis domain={[0, 5]} tick={axisTick} />
                    <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Bar dataKey="esi" name="ESI" fill={palette[1]} radius={[4, 4, 0, 0]} maxBarSize={38}>
                      <LabelList dataKey="esi" position="top" style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <div className="mt-3.5">
            <ChartCard
              title="ENP and ESI Trend Over Time"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Period", "ENP", "ESI", "Source"]}
                  rows={data.satisfaction.trend.map((r) => [
                    r.period,
                    r.nps ?? "—",
                    r.esi ?? "—",
                    r.source,
                  ])}
                />
              }
            >
              <ResponsiveContainer>
                <LineChart data={satTrend} margin={{ top: 14, right: 16, left: -18, bottom: 4 }}>
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis dataKey="period" tick={axisTick} />
                  <YAxis domain={[50, 100]} tick={axisTick} />
                  <RTooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line
                    type="monotone"
                    dataKey="ENP"
                    stroke={palette[0]}
                    strokeWidth={2}
                    dot={{ r: 4 }}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="ESI ×20"
                    stroke={palette[1]}
                    strokeWidth={2}
                    dot={{ r: 4 }}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          {data.satisfaction.byDepartment.some((r) => !r.reportable) && (
            <p className="text-[10px] text-muted-foreground mt-2">
              Departments with fewer than 4 responses are omitted from these two
              charts and shown as "withheld" in the table — a team score from two
              or three answers identifies the individuals who gave it.
            </p>
          )}

          <p className="text-[10px] text-muted-foreground mt-2">
            ESI is 1–5, scaled ×20 to share the ENP axis. Rows marked "recorded"
            are historical aggregates carried over from the previous system;
            individual responses were not captured for those rounds.
          </p>
        </TabsContent>

        {/* ── Payroll ─────────────────────────────────────────────────── */}
        {data.payroll && (() => {
          const payroll = data.payroll!;
          return (
          <TabsContent value="payroll" className="mt-5">
            <SectionHeader>Payroll Overview</SectionHeader>
  
            <KpiRow>
              <KpiTile
                label="Total Monthly Cost"
                value={MYRk(payrollTotal)}
                sub={`${h.total} active employees`}
                accent="teal"
              />
              {payroll.byType.slice(0, 3).map((t, i) => (
                <KpiTile
                  key={t.name}
                  label={`${t.name} Payroll`}
                  value={MYRk(Number(t.monthly_cost))}
                  sub={`${t.headcount} people`}
                  accent={ACCENT_CYCLE[(i + 1) % ACCENT_CYCLE.length]}
                />
              ))}
              <KpiTile
                label="Avg Cost / Head"
                value={h.total > 0 ? MYRk(payrollTotal / h.total) : "—"}
                sub="Per employee"
                accent="purple"
              />
              <KpiTile
                label="Annual Projection"
                value={MYRk(payrollTotal * 12)}
                sub="× 12 months"
                accent="orange"
              />
            </KpiRow>
  
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
              <ChartCard
                title="Monthly Cost by Department"
                height={CH_LG}
                table={
                  <DataTable
                    cols={["Department", "Headcount", "Monthly", "Avg/Head"]}
                    rows={payroll.byDepartment.map((r) => [
                      r.name,
                      r.headcount,
                      MYR(Number(r.monthly_cost)),
                      MYR(Number(r.avg_per_head)),
                    ])}
                  />
                }
              >
                <ResponsiveContainer>
                  <BarChart
                    data={payroll.byDepartment.map((r) => ({
                      name: r.name,
                      value: Number(r.monthly_cost),
                    }))}
                    margin={{ top: 14, right: 8, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="name" tick={axisTick} interval={0} angle={-18} textAnchor="end" height={52} />
                    <YAxis tick={axisTick} tickFormatter={(v) => `${v / 1000}k`} />
                    <RTooltip
                      contentStyle={tooltipStyle}
                      formatter={(v: number) => MYR(v)}
                      cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
                    />
                    <Bar dataKey="value" fill={palette[0]} radius={[4, 4, 0, 0]} maxBarSize={38} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
  
              <ChartCard
                title="Payroll Split by Employment Type"
                height={CH_LG}
                table={
                  <DataTable
                    cols={["Type", "Headcount", "Monthly"]}
                    rows={payroll.byType.map((r) => [
                      r.name,
                      r.headcount,
                      MYR(Number(r.monthly_cost)),
                    ])}
                  />
                }
              >
                <ResponsiveContainer>
                  <BarChart
                    data={payroll.byType.map((r) => ({
                      name: r.name,
                      value: Number(r.monthly_cost),
                    }))}
                    margin={{ top: 14, right: 8, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="name" tick={axisTick} />
                    <YAxis tick={axisTick} tickFormatter={(v) => `${v / 1000}k`} />
                    <RTooltip
                      contentStyle={tooltipStyle}
                      formatter={(v: number) => MYR(v)}
                      cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
                    />
                    <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={44}>
                      {payroll.byType.map((_, i) => (
                        <Cell key={i} fill={palette[i % palette.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
            </div>
  
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
              <ChartCard
                title="Monthly Payroll Trend (last 24 months)"
                height={CH_LG}
                table={
                  <DataTable
                    cols={["Month", "Headcount", "Monthly Cost"]}
                    rows={payroll.trend.map((r) => [
                      r.month,
                      r.headcount,
                      MYR(Number(r.monthly_cost)),
                    ])}
                  />
                }
              >
                <ResponsiveContainer>
                  <LineChart
                    data={payroll.trend.map((r) => ({
                      month: r.month,
                      cost: Number(r.monthly_cost),
                    }))}
                    margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="month" tick={{ ...axisTick, fontSize: 9 }} interval={2} />
                    <YAxis tick={axisTick} tickFormatter={(v) => `${v / 1000}k`} />
                    <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => MYR(v)} />
                    <Line
                      type="monotone"
                      dataKey="cost"
                      name="Monthly payroll"
                      stroke={palette[0]}
                      strokeWidth={2}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </ChartCard>
  
              <ReportCard
                title="Cost by Department"
                bodyClassName="overflow-y-auto max-h-[255px] -mx-4 px-4"
              >
                <DataTable
                  cols={["Department", "Headcount", "Monthly Cost", "Avg / Head"]}
                  rows={payroll.byDepartment.map((r) => [
                    r.name,
                    r.headcount,
                    MYR(Number(r.monthly_cost)),
                    MYR(Number(r.avg_per_head)),
                  ])}
                  empty="No employees with a grade band yet."
                />
              </ReportCard>
            </div>
  
            <p className="text-[10px] text-muted-foreground mt-3 italic text-center">
              Payroll is derived from the grade band on each employee, not from
              individual salaries — no per-person pay is stored in this system. The
              trend is reconstructed from join and exit dates, so it is only as
              accurate as those dates.
            </p>
          </TabsContent>
          );
        })()}

        {/* ── Training ────────────────────────────────────────────────── */}
        <TabsContent value="training" className="mt-5">
          <SectionHeader>Training Management</SectionHeader>

          <KpiRow>
            <KpiTile
              label="Sessions This Year"
              value={ts?.sessions_this_year ?? 0}
              sub="Completed trainings"
              accent="teal"
            />
            <KpiTile
              label="Total Hours Delivered"
              value={Math.round(trainingHours)}
              sub="Across all programmes"
              accent="blue"
            />
            <KpiTile
              label="Budget Used"
              value={MYRk(trainingBudgetTotals.spent)}
              sub={
                trainingBudgetTotals.budget > 0
                  ? `of ${MYRk(trainingBudgetTotals.budget)} budgeted`
                  : "no budget set"
              }
              accent="amber"
            />
            <KpiTile
              label="Employees Trained"
              value={ts?.employees_trained ?? 0}
              sub="Unique participants"
              accent="green"
            />
            <KpiTile
              label="Avg Hours / Employee"
              value={
                ts?.employees_trained
                  ? (trainingHours / ts.employees_trained).toFixed(1)
                  : "—"
              }
              sub="Of those trained"
              accent="purple"
            />
            <KpiTile
              label="Completion Rate"
              value={
                ts?.assigned_records
                  ? `${Math.round((ts.completed_records / ts.assigned_records) * 100)}%`
                  : "—"
              }
              sub="Assigned courses done"
              accent="orange"
            />
          </KpiRow>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Budget Utilisation by Category"
              height={160}
              table={
                <DataTable
                  cols={["Category", "Budget", "Spent"]}
                  rows={data.training.budget.map((r) => [
                    r.name,
                    MYR(Number(r.budget)),
                    MYR(Number(r.spent)),
                  ])}
                />
              }
              aside={
                data.training.budget.length > 0 && (
                  <div className="mb-3.5">
                    {data.training.budget.map((b, i) => (
                      <ProgressRow
                        key={b.name}
                        label={b.name}
                        value={Number(b.spent)}
                        limit={Number(b.budget)}
                        format={MYR}
                        accent={ACCENT_CYCLE[i % ACCENT_CYCLE.length]}
                      />
                    ))}
                  </div>
                )
              }
            >
              {data.training.budget.length === 0 ? (
                <EmptyPlot>
                  No training sessions recorded yet — this fills in once sessions
                  with a budget or cost are created on the Training page.
                </EmptyPlot>
              ) : (
                <ResponsiveContainer>
                  <BarChart
                    data={data.training.budget.map((r) => ({
                      name: r.name,
                      Budget: Number(r.budget),
                      Spent: Number(r.spent),
                    }))}
                    margin={{ top: 14, right: 8, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid {...gridStyle} vertical={false} />
                    <XAxis dataKey="name" tick={axisTick} />
                    <YAxis tick={axisTick} tickFormatter={(v) => `${v / 1000}k`} />
                    <RTooltip contentStyle={tooltipStyle} formatter={(v: number) => MYR(v)} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="Budget" fill={palette[3]} radius={[4, 4, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="Spent" fill={palette[0]} radius={[4, 4, 0, 0]} maxBarSize={26} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard
              title="Target vs Actual Hours by Department"
              height={CH_LG}
              table={
                <DataTable
                  cols={["Department", "Target/head", "Target", "Actual"]}
                  rows={data.training.targets.map((r) => [
                    r.name,
                    r.target_per_head,
                    r.target_hours,
                    r.actual_hours,
                  ])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart data={data.training.targets} margin={{ top: 14, right: 8, left: -18, bottom: 4 }}>
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis dataKey="name" tick={axisTick} interval={0} angle={-18} textAnchor="end" height={52} />
                  <YAxis tick={axisTick} allowDecimals={false} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="target_hours" name="Target" fill={palette[3]} radius={[4, 4, 0, 0]} maxBarSize={22} />
                  <Bar dataKey="actual_hours" name="Actual" fill={palette[0]} radius={[4, 4, 0, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ChartCard
              title="Training Hours by Department"
              height={CH}
              table={
                <DataTable
                  cols={["Department", "Hours", "Completed", "Planned"]}
                  rows={data.training.byDepartment.map((r) => [
                    r.name,
                    r.actual_hours,
                    r.completed,
                    r.planned,
                  ])}
                />
              }
            >
              <CategoryBar
                data={data.training.byDepartment.map((r) => ({
                  name: r.name,
                  value: r.actual_hours,
                }))}
                color={palette[0]}
              />
            </ChartCard>

            <ChartCard
              title="Completed Training by Category"
              height={CH}
              table={
                <DataTable
                  cols={["Category", "Completed", "Hours"]}
                  rows={data.training.byCategory.map((r) => [
                    r.name,
                    r.completed,
                    r.hours,
                  ])}
                />
              }
            >
              <ResponsiveContainer>
                <BarChart
                  data={data.training.byCategory}
                  margin={{ top: 14, right: 8, left: -18, bottom: 4 }}
                >
                  <CartesianGrid {...gridStyle} vertical={false} />
                  <XAxis dataKey="name" tick={axisTick} />
                  <YAxis tick={axisTick} allowDecimals={false} />
                  <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="completed" name="Completed" fill={palette[0]} radius={[4, 4, 0, 0]} maxBarSize={26} />
                  <Bar dataKey="hours" name="Hours" fill={palette[3]} radius={[4, 4, 0, 0]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-3.5">
            <ReportCard
              title="Planned Training"
              bodyClassName="overflow-y-auto max-h-[290px] -mx-4 px-4"
            >
              <DataTable
                cols={["Programme", "Date", "Trainer", "Budget"]}
                rows={data.training.plannedSessions.map((r) => [
                  r.title,
                  r.session_date ?? "—",
                  r.trainer ?? "—",
                  r.budget ? MYR(Number(r.budget)) : "—",
                ])}
                empty="No sessions planned yet."
              />
            </ReportCard>

            <ReportCard
              title="Recent Training Sessions"
              bodyClassName="overflow-y-auto max-h-[290px] -mx-4 px-4"
            >
              <DataTable
                cols={["Programme", "Date", "Category", "Participants", "Cost"]}
                rows={data.training.recentSessions.map((r) => [
                  r.title,
                  r.session_date ?? "—",
                  r.category ?? "—",
                  r.attendees,
                  r.cost ? MYR(Number(r.cost)) : "—",
                ])}
                empty="No completed sessions yet."
              />
            </ReportCard>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
