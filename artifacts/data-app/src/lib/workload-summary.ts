import type {
  WorkloadRow,
  WorkloadStaff,
  WorkloadCalendarActivity,
} from "./workload-api";

export interface EmployeeWorkload extends WorkloadStaff {
  estimatedHours: number;
  actualHours: number | null;
  activities: number;
  loggedActivities: number;
  estimatedOverload: number;
  actualOverload: number;
  utilization: number | null;
  status: "Overloaded" | "At capacity" | "Within capacity" | "Not logged";
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Weekly/monthly estimates are totals allocated over 5/20 working days.
 * Actual hours are already recorded for the selected date and stay as entered.
 */
export function dailyEstimatedHours(
  row: Pick<WorkloadRow, "estimatedHours" | "frequency">,
): number {
  return row.frequency === "Weekly"
    ? row.estimatedHours / 5
    : row.frequency === "Monthly"
      ? row.estimatedHours / 20
      : row.estimatedHours;
}

export function summarizeWorkload(
  staff: WorkloadStaff[],
  rows: WorkloadRow[],
  calendarEvents: WorkloadCalendarActivity[] = [],
): EmployeeWorkload[] {
  return staff.map((person) => {
    const assignments = [
      ...rows.filter((row) => row.staffId === person.id),
      ...calendarEvents
        .filter((e) => e.staffId === person.id)
        .map((e) => ({ ...e, frequency: "Ad hoc" as const })),
    ];
    const logged = assignments.filter((row) => row.actualHours !== null);
    const estimatedHours = round(
      assignments.reduce((sum, row) => sum + dailyEstimatedHours(row), 0),
    );
    const actualHours = logged.length
      ? round(logged.reduce((sum, row) => sum + row.actualHours!, 0))
      : null;
    const estimatedOverload = round(
      Math.max(0, estimatedHours - person.dailyCapacity),
    );
    const actualOverload = round(
      Math.max(0, (actualHours ?? 0) - person.dailyCapacity),
    );
    const highest = Math.max(estimatedHours, actualHours ?? 0);
    const status =
      estimatedOverload > 0 || actualOverload > 0
        ? "Overloaded"
        : highest >= person.dailyCapacity
          ? "At capacity"
          : actualHours === null
            ? "Not logged"
            : "Within capacity";
    return {
      ...person,
      estimatedHours,
      actualHours,
      activities: assignments.length,
      loggedActivities: logged.length,
      estimatedOverload,
      actualOverload,
      utilization:
        actualHours === null
          ? null
          : round((actualHours / person.dailyCapacity) * 100),
      status,
    };
  });
}

export const formatHours = (value: number | null) =>
  value === null ? "—" : `${Number(value.toFixed(2))} h`;

export const localWorkloadDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
