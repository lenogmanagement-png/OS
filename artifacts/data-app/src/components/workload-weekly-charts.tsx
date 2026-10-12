import { useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { WorkloadWeek } from "@/lib/workload-api";
import { weeklyWorkload, workloadDateLabel } from "@/lib/workload-calendar";
import {
  departmentColor,
  employeeColors,
  mixColor,
  sortWorkloadDepartments,
} from "@/lib/workload-colors";
import { formatHours } from "@/lib/workload-summary";

type WeeklyStaff = ReturnType<typeof weeklyWorkload>;
type HoursMode = "planned" | "actual";
type ChartDay = { date: string; index: number } & Record<
  string,
  number | string | null
>;
const seriesKey = (id: number) => `staff_${id}`;

export function WeeklyWorkloadCharts({
  week,
  weekly,
}: {
  week: WorkloadWeek;
  weekly: WeeklyStaff;
}) {
  const [mode, setMode] = useState<HoursMode>("planned");
  const departments = [
    ...new Set(weekly.map((person) => person.department)),
  ].sort(sortWorkloadDepartments);
  // Use one scale for every department and both views to make comparisons fair.
  const maxHours = Math.max(
    10,
    Math.ceil(
      Math.max(
        0,
        ...weekly.flatMap((person) => [
          person.dailyCapacity,
          ...person.days.flatMap((day) => [
            day.estimatedHours,
            day.actualHours ?? 0,
          ]),
        ]),
      ) / 2,
    ) * 2,
  );
  return (
    <div className="px-4 pb-4" aria-label="All staff weekly line charts">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Daily hours by employee · Department colors and employee shades match
          the Kanban board.
        </p>
        <div
          role="group"
          aria-label="Weekly chart hours"
          className="flex rounded-lg border bg-muted/30 p-1"
        >
          {(["planned", "actual"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${mode === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {value === "planned" ? "Planned hours" : "Actual hours"}
            </button>
          ))}
        </div>
      </div>
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
        {departments.map((department) => (
          <DepartmentChart
            key={`${week.start}:${department}`}
            department={department}
            week={week}
            people={weekly
              .filter((person) => person.department === department)
              .sort((a, b) => a.id - b.id)}
            mode={mode}
            maxHours={maxHours}
          />
        ))}
      </div>
      {!departments.length && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          No staff are available for this week.
        </p>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Dashed lines show daily capacity. Select an employee below a chart to
        highlight their line.{" "}
        {mode === "actual"
          ? "Blank actual hours appear as gaps; recorded 0 hours remain visible. Partial logs show recorded hours only."
          : "Planned hours include routine work and activities from the calendar."}
      </p>
    </div>
  );
}

function DepartmentChart({
  department,
  week,
  people,
  mode,
  maxHours,
}: {
  department: string;
  week: WorkloadWeek;
  people: WeeklyStaff;
  mode: HoursMode;
  maxHours: number;
}) {
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const color = departmentColor(department);
  const data: ChartDay[] = week.days.map((day, index) => ({
    date: day.date,
    index,
    ...Object.fromEntries(
      people.map((person) => [
        seriesKey(person.id),
        mode === "planned"
          ? person.days[index].estimatedHours
          : person.days[index].actualHours,
      ]),
    ),
  }));
  const capacities = [
    ...new Set(people.map((person) => person.dailyCapacity)),
  ].sort((a, b) => a - b);
  const unlogged =
    mode === "actual" && people.every((person) => person.actualHours === null);
  return (
    <section
      aria-label={`${department} weekly workload line chart`}
      data-department={department}
      className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900"
      style={{ borderTop: `4px solid ${color}` }}
    >
      <div
        className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3"
        style={{ backgroundColor: mixColor(color, "white", 0.95) }}
      >
        <div>
          <h3 className="text-sm font-semibold">{department}</h3>
          <p className="mt-0.5 text-[11px] text-slate-600">
            {mode === "planned" ? "Planned" : "Recorded actual"} hours per day
          </p>
        </div>
        <span className="rounded-full bg-white px-2 py-1 text-[11px] text-slate-600">
          {people.length} staff
        </span>
      </div>
      <div
        className="relative h-[275px] min-w-0 px-2 pt-3"
        role="group"
        aria-label={`${department} ${mode} daily hours plot`}
      >
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart
            data={data}
            accessibilityLayer
            margin={{ top: 22, right: 18, left: 0, bottom: 5 }}
          >
            <CartesianGrid
              vertical={false}
              stroke="#e2e8f0"
              strokeDasharray="3 3"
            />
            <XAxis
              dataKey="date"
              interval={0}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10, fill: "#64748b" }}
              tickFormatter={(date) =>
                workloadDateLabel(String(date), { weekday: "short" })
              }
              padding={{ left: 8, right: 8 }}
            />
            <YAxis
              domain={[0, maxHours]}
              width={38}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10, fill: "#64748b" }}
              tickFormatter={(hours) => `${hours} h`}
              allowDecimals={false}
            />
            {capacities.map((capacity) => (
              <ReferenceLine
                key={capacity}
                y={capacity}
                stroke="#64748b"
                strokeDasharray="6 4"
                label={{
                  value:
                    capacities.length === 1
                      ? `Capacity · ${formatHours(capacity)}`
                      : `${people
                          .filter((person) => person.dailyCapacity === capacity)
                          .map((person) => person.employee)
                          .join(", ")} · ${formatHours(capacity)}`,
                  position: "insideTopRight",
                  fill: "#475569",
                  fontSize: 10,
                }}
              />
            ))}
            <Tooltip
              isAnimationActive={false}
              filterNull={false}
              cursor={{ stroke: "#94a3b8", strokeDasharray: "3 3" }}
              content={({ active, label }) => {
                const point = data.find((day) => day.date === label);
                return active && point ? (
                  <DailyTooltip
                    point={point}
                    people={people}
                    week={week}
                    mode={mode}
                  />
                ) : null;
              }}
            />
            {people.map((person) => {
              const shade = employeeColors(person, week.staff);
              const faded = highlighted !== null && highlighted !== person.id;
              return (
                <Line
                  key={person.id}
                  className={`workload-employee-${person.id}`}
                  dataKey={seriesKey(person.id)}
                  name={person.employee}
                  type="linear"
                  stroke={shade.accent}
                  strokeWidth={highlighted === person.id ? 3.5 : 2.5}
                  strokeOpacity={faded ? 0.18 : 1}
                  dot={{
                    r: 3,
                    stroke: shade.accent,
                    fill: "white",
                    strokeWidth: 2,
                    opacity: faded ? 0.18 : 1,
                  }}
                  activeDot={{
                    r: 5,
                    fill: shade.accent,
                    stroke: "white",
                    strokeWidth: 2,
                  }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              );
            })}
          </LineChart>
        </ResponsiveContainer>
        {unlogged && (
          <p className="pointer-events-none absolute inset-x-8 top-1/2 rounded-lg bg-white/95 px-3 py-2 text-center text-xs text-slate-500">
            No actual hours recorded for this department.
          </p>
        )}
      </div>
      <div className="flex justify-between px-4 pb-2 text-[10px] text-slate-500">
        <span>
          {workloadDateLabel(week.start, {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
        </span>
        <span>
          {workloadDateLabel(week.end, {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
        </span>
      </div>
      <div
        className="space-y-1 border-t border-slate-100 p-3"
        role="group"
        aria-label={`${department} employee lines`}
      >
        {people.map((person) => {
          const shade = employeeColors(person, week.staff);
          const total =
            mode === "planned" ? person.estimatedHours : person.actualHours;
          return (
            <button
              key={person.id}
              type="button"
              aria-label={`Highlight ${person.employee}'s workload line`}
              aria-pressed={highlighted === person.id}
              data-chart-staff={person.id}
              data-line-color={shade.accent}
              onClick={() =>
                setHighlighted(highlighted === person.id ? null : person.id)
              }
              className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border px-2.5 py-2 text-left text-xs transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-600"
              style={{
                backgroundColor: shade.background,
                borderColor: shade.border,
                opacity:
                  highlighted !== null && highlighted !== person.id ? 0.5 : 1,
              }}
            >
              <span className="flex items-center gap-2">
                <span
                  className="h-0.5 w-5 rounded"
                  style={{ backgroundColor: shade.accent }}
                />
                <span className="font-semibold">{person.employee}</span>
                {person.overloaded && (
                  <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[9px] font-semibold text-red-800">
                    Overloaded
                  </span>
                )}
              </span>
              <span className="text-right text-[11px] tabular-nums">
                <strong>{formatHours(total)}</strong>
                <span className="text-slate-600">
                  {" "}
                  / {formatHours(person.capacity)} week
                </span>
                {mode === "actual" && total !== null && (
                  <span className="ml-1 text-[10px] text-slate-500">
                    ({person.loggedActivities}/{person.activities} logged)
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function DailyTooltip({
  point,
  people,
  week,
  mode,
}: {
  point: ChartDay;
  people: WeeklyStaff;
  week: WorkloadWeek;
  mode: HoursMode;
}) {
  return (
    <div
      className="w-56 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-900 shadow-lg"
      role="status"
    >
      <p className="mb-2 font-semibold">
        {workloadDateLabel(point.date, {
          weekday: "long",
          day: "numeric",
          month: "short",
        })}
      </p>
      {people.map((person) => {
        const day = person.days[point.index];
        const hours = mode === "planned" ? day.estimatedHours : day.actualHours;
        const additional = week.days[point.index].calendarEvents
          .filter((event) => event.staffId === person.id)
          .reduce((total, event) => total + event.estimatedHours, 0);
        return (
          <div
            key={person.id}
            className="mt-2"
            style={{
              borderLeft: `3px solid ${employeeColors(person, week.staff).accent}`,
              paddingLeft: 8,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{person.employee}</span>
              <strong
                className={
                  (hours ?? 0) > person.dailyCapacity ? "text-red-700" : ""
                }
              >
                {hours === null ? "Not logged" : formatHours(hours)}
              </strong>
            </div>
            <p className="mt-0.5 text-[10px] text-slate-500">
              Capacity {formatHours(person.dailyCapacity)}
              {mode === "planned"
                ? ` · Additional ${formatHours(additional)}`
                : hours !== null
                  ? ` · ${day.loggedActivities}/${day.activities} logged`
                  : ""}
            </p>
          </div>
        );
      })}
    </div>
  );
}
