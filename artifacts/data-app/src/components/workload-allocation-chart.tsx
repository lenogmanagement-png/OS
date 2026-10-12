import { useMemo, useState } from "react";
import {
  WORKLOAD_FREQUENCIES,
  type WorkloadRow,
  type WorkloadCalendarActivity,
  type WorkloadStaff,
} from "@/lib/workload-api";
import { dailyEstimatedHours, formatHours } from "@/lib/workload-summary";

// Colors and department order follow LENOG_Workload_Visual_Chart.png.
const FREQUENCY_COLORS = {
  Daily: "#148885",
  Weekly: "#7787bd",
  Monthly: "#f3b362",
  "Ad hoc": "#b9b8c2",
};
const DEPARTMENTS = [
  "Contract Management",
  "OEBT",
  "HSE",
  "Administrative",
  "Warehouse",
];
const DEPARTMENT_COLORS: Record<string, string> = {
  "Contract Management": "#dc9254",
  OEBT: "#3d9eaf",
  HSE: "#8571b3",
  Administrative: "#a1b96b",
  Warehouse: "#ca7779",
};
const numberLabel = (value: number) => String(Number(value.toFixed(2)));

export function WorkloadAllocationChart({
  staff,
  rows,
  calendarEvents = [],
  onEmployeeSelect,
}: {
  staff: WorkloadStaff[];
  rows: WorkloadRow[];
  calendarEvents?: WorkloadCalendarActivity[];
  onEmployeeSelect: (staffId: number) => void;
}) {
  const [mode, setMode] = useState<"estimated" | "actual">("estimated");
  const actual = mode === "actual";
  const groups = useMemo(() => {
    const names = [...new Set(staff.map((person) => person.department))].sort(
      (a, b) => {
        const aIndex = DEPARTMENTS.indexOf(a),
          bIndex = DEPARTMENTS.indexOf(b);
        return (
          (aIndex < 0 ? 99 : aIndex) - (bIndex < 0 ? 99 : bIndex) ||
          a.localeCompare(b)
        );
      },
    );
    return names.map((department) => ({
      department,
      people: staff
        .filter((person) => person.department === department)
        .sort((a, b) => a.id - b.id)
        .map((person) => {
          const assignments = [
            ...rows.filter((row) => row.staffId === person.id),
            ...calendarEvents
              .filter((e) => e.staffId === person.id)
              .map((e) => ({ ...e, frequency: "Ad hoc" as const })),
          ];
          const loggedCount = assignments.filter(
            (row) => row.actualHours !== null,
          ).length;
          const frequencies = WORKLOAD_FREQUENCIES.map((frequency) => ({
            frequency,
            hours: assignments
              .filter((row) => row.frequency === frequency)
              .reduce(
                (sum, row) =>
                  sum +
                  (actual ? (row.actualHours ?? 0) : dailyEstimatedHours(row)),
                0,
              ),
          }));
          const total =
            actual && !loggedCount
              ? null
              : frequencies.reduce((sum, item) => sum + item.hours, 0);
          return {
            ...person,
            frequencies,
            total,
            loggedCount,
            activityCount: assignments.length,
          };
        }),
    }));
  }, [staff, rows, calendarEvents, actual]);

  // Keep the reference's spacious grouped rows and 0–10 h axis. Larger
  // workloads extend the axis rather than clipping or shrinking the hours.
  const width = 1280,
    plotLeft = 275,
    plotRight = 1180,
    top = 28,
    rowHeight = 35,
    groupGap = 28;
  const people = groups.flatMap((group) => group.people);
  const maxHours = Math.max(
    10,
    Math.ceil(
      Math.max(
        ...people.map((person) =>
          Math.max(person.total ?? 0, person.dailyCapacity),
        ),
        0,
      ) / 2,
    ) * 2,
  );
  const tickStep = Math.max(2, Math.ceil(maxHours / 10 / 2) * 2);
  const ticks = Array.from(
    { length: Math.floor(maxHours / tickStep) + 1 },
    (_, i) => i * tickStep,
  );
  const scale = (value: number) => (value / maxHours) * (plotRight - plotLeft);
  const plotHeight =
    staff.length * rowHeight + Math.max(0, groups.length - 1) * groupGap;
  const height = top + plotHeight + 65;
  const commonCapacity =
    staff.length &&
    staff.every((person) => person.dailyCapacity === staff[0].dailyCapacity)
      ? staff[0].dailyCapacity
      : null;
  const visibleActivities = [...rows, ...calendarEvents].filter((row) =>
    staff.some((person) => person.id === row.staffId),
  );
  const loggedCount = visibleActivities.filter(
    (row) => row.actualHours !== null,
  ).length;
  let rowIndex = 0;

  return (
    <section
      aria-labelledby="workload-allocation-title"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-800"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-[#148885]">
            Lenog / Daily workload mapping
          </p>
          <h2
            id="workload-allocation-title"
            className="mt-1 text-lg font-bold tracking-tight text-[#20374b] md:text-xl"
          >
            {actual ? "Recorded" : "Planned"} task-hour allocation by employee
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {actual
              ? "Actual hours recorded"
              : "Daily estimated hours · Weekly ÷ 5 · Monthly ÷ 20"}{" "}
            · Grouped by task frequency · Ad hoc includes calendar activities
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span>
            {visibleActivities.length} tasks · {staff.length} employees ·{" "}
            {groups.length} departments
          </span>
          <div
            className="flex rounded-md border border-slate-200 p-0.5"
            aria-label="Chart hours"
          >
            {(["estimated", "actual"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className={`rounded px-2.5 py-1 text-xs font-medium ${mode === value ? "bg-[#148885] text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                {value === "estimated" ? "Estimated" : "Actual"}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div
        className="mt-5 flex flex-wrap justify-center gap-x-6 gap-y-2 px-5 text-xs text-slate-700"
        aria-label="Task frequency legend"
      >
        {WORKLOAD_FREQUENCIES.map((frequency) => (
          <span key={frequency} className="flex items-center gap-2">
            <span
              className="h-2.5 w-4"
              style={{ backgroundColor: FREQUENCY_COLORS[frequency] }}
            />
            {frequency}
          </span>
        ))}
      </div>
      {!staff.length ? (
        <p className="py-16 text-center text-sm text-slate-500">
          No employees match these filters.
        </p>
      ) : (
        <div className="relative mt-2 overflow-x-auto px-3">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="block w-full min-w-[760px]"
            role="img"
            aria-label={`${actual ? "Actual" : "Estimated"} task-hour allocation by employee, stacked by Daily, Weekly, Monthly and Ad hoc frequency`}
          >
            <title>
              {actual ? "Recorded" : "Planned"} task-hour allocation by employee
            </title>
            <desc>
              Employees are grouped by department. Bar lengths show hours,
              colors show task frequency, and red totals exceed the employee’s
              daily capacity. Select an employee to review their workload.
            </desc>
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={plotLeft + scale(tick)}
                  x2={plotLeft + scale(tick)}
                  y1={top - 10}
                  y2={top + plotHeight}
                  stroke="#e5ebef"
                />
                <text
                  x={plotLeft + scale(tick)}
                  y={top + plotHeight + 24}
                  textAnchor="middle"
                  fill="#71808e"
                  fontSize={12}
                >
                  {tick}
                </text>
              </g>
            ))}
            {commonCapacity !== null && (
              <g>
                <line
                  x1={plotLeft + scale(commonCapacity)}
                  x2={plotLeft + scale(commonCapacity)}
                  y1={top - 10}
                  y2={top + plotHeight}
                  stroke="#a8b2bc"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
                <title>Daily capacity: {formatHours(commonCapacity)}</title>
              </g>
            )}
            {groups.map((group, groupIndex) => {
              const groupStart =
                top + rowIndex * rowHeight + groupIndex * groupGap;
              return (
                <g key={group.department}>
                  <rect
                    x={9}
                    y={groupStart - 1}
                    width={7}
                    height={21}
                    fill={DEPARTMENT_COLORS[group.department] ?? "#648d9e"}
                  />
                  <text
                    x={24}
                    y={groupStart + 14}
                    fill={DEPARTMENT_COLORS[group.department] ?? "#648d9e"}
                    fontSize={11}
                    fontWeight={700}
                  >
                    {group.department.length > 28
                      ? group.department.slice(0, 27) + "…"
                      : group.department.toUpperCase()}
                    <title>{group.department}</title>
                  </text>
                  {group.people.map((person) => {
                    const y =
                      top + rowIndex++ * rowHeight + groupIndex * groupGap;
                    let stacked = 0;
                    const overloaded =
                      person.total !== null &&
                      person.total > person.dailyCapacity + 0.000001;
                    const tooltip = `${person.employee} · ${person.position}\n${actual ? "Actual" : "Estimated"}: ${formatHours(person.total)} / ${formatHours(person.dailyCapacity)} capacity${actual ? `\n${person.loggedCount}/${person.activityCount} activities logged` : ""}\n${person.frequencies.map((item) => `${item.frequency}: ${formatHours(item.hours)}`).join("\n")}\nSelect to review workload`;
                    return (
                      <g
                        key={person.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Review ${person.employee}: ${actual ? "actual" : "estimated"} ${formatHours(person.total)}, capacity ${formatHours(person.dailyCapacity)}`}
                        className="cursor-pointer outline-none [&:focus>rect]:stroke-[#148885] [&:focus>rect]:stroke-2"
                        onClick={() => onEmployeeSelect(person.id)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onEmployeeSelect(person.id);
                          }
                        }}
                      >
                        <title>{tooltip}</title>
                        <rect
                          x={plotLeft - 102}
                          y={y - 3}
                          width={plotRight - plotLeft + 180}
                          height={rowHeight - 2}
                          fill={rowIndex % 2 ? "#ffffff" : "#f5f8f9"}
                        />
                        <text
                          x={plotLeft - 12}
                          y={y + 14}
                          textAnchor="end"
                          fill="#34465b"
                          fontSize={14}
                        >
                          {person.employee.length > 17
                            ? person.employee.slice(0, 16) + "…"
                            : person.employee}
                        </text>
                        {person.frequencies.map(({ frequency, hours }) => {
                          if (!hours) return null;
                          const x = plotLeft + scale(stacked);
                          stacked += hours;
                          const barWidth = scale(hours);
                          return (
                            <g key={frequency}>
                              <rect
                                x={x}
                                y={y}
                                width={barWidth}
                                height={21}
                                fill={FREQUENCY_COLORS[frequency]}
                                stroke="#ffffff"
                                strokeWidth={0.8}
                              />
                              {barWidth >= 18 && (
                                <text
                                  x={x + barWidth / 2}
                                  y={y + 14.5}
                                  textAnchor="middle"
                                  fill="#ffffff"
                                  fontWeight={700}
                                  fontSize={barWidth < 28 ? 9 : 12}
                                >
                                  {numberLabel(hours)}
                                </text>
                              )}
                            </g>
                          );
                        })}
                        <text
                          x={plotLeft + scale(person.total ?? 0) + 14}
                          y={y + 14}
                          fill={
                            overloaded
                              ? "#c54639"
                              : person.total === null
                                ? "#94a3b8"
                                : "#263d4e"
                          }
                          fontWeight={700}
                          fontSize={13}
                        >
                          {person.total === null
                            ? "Not logged"
                            : `${person.total.toLocaleString("en", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}h`}
                          {actual &&
                            person.total !== null &&
                            person.loggedCount < person.activityCount && (
                              <tspan fontWeight={400} fontSize={10}>
                                {" "}
                                *
                              </tspan>
                            )}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })}
            <text
              x={(plotLeft + plotRight) / 2}
              y={height - 12}
              textAnchor="middle"
              fill="#64748b"
              fontSize={12}
            >
              {actual
                ? "Actual hours recorded for the selected date"
                : "Estimated hours per day (weekly ÷ 5, monthly ÷ 20 working days)"}
            </text>
          </svg>
        </div>
      )}
      <div className="mx-5 mb-4 border-t border-slate-200 pt-3 text-[11px] leading-relaxed text-slate-500">
        <p>
          <span className="mr-3 font-semibold uppercase text-[#c47e38]">
            Reading note
          </span>
          {actual
            ? "Actual hours are shown as logged for the selected date."
            : "Weekly estimates are divided by 5 working days and monthly estimates by 20; daily and ad hoc estimates are shown as entered."}{" "}
          Red totals exceed the employee’s capacity
          {commonCapacity !== null
            ? ` (${formatHours(commonCapacity)} per day)`
            : ""}
          . Select a bar to review workload.
        </p>
        <p className="mt-1">
          {actual
            ? `Actual hours recorded for ${loggedCount} of ${visibleActivities.length} activities. * Partial log; blank actual hours are excluded.`
            : `This chart shows planned estimates. Actual hours are recorded for ${loggedCount} of ${visibleActivities.length} activities.`}
        </p>
      </div>
    </section>
  );
}
