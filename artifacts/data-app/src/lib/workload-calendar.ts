import type { WorkloadWeek } from "./workload-api";
import { summarizeWorkload } from "./workload-summary";

export function shiftWorkloadDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function workloadWeekStart(date: string) {
  return shiftWorkloadDate(
    date,
    -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7),
  );
}
export function calendarGrid(month: string) {
  const first = `${month}-01`;
  const start = workloadWeekStart(first);
  return Array.from({ length: 42 }, (_, index) =>
    shiftWorkloadDate(start, index),
  );
}
export function workloadDateLabel(
  date: string,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" },
) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    ...options,
    timeZone: "UTC",
  });
}
export function weeklyWorkload(data: WorkloadWeek) {
  const daily = data.days.map((day, index) =>
    summarizeWorkload(
      data.staff,
      index < 5 ? day.rows : day.rows.filter((row) => row.revision !== null),
      day.calendarEvents,
    ),
  );
  const round = (value: number) => Math.round(value * 100) / 100;
  return data.staff.map((person) => {
    const days = daily.map((day) => day.find((p) => p.id === person.id)!);
    const estimatedHours = round(
      days.reduce((sum, day) => sum + day.estimatedHours, 0),
    );
    const actualHours = days.some((day) => day.actualHours !== null)
      ? round(days.reduce((sum, day) => sum + (day.actualHours ?? 0), 0))
      : null;
    const additionalHours = round(
      data.days.reduce(
        (sum, day) =>
          sum +
          day.calendarEvents
            .filter((event) => event.staffId === person.id)
            .reduce((total, event) => total + event.estimatedHours, 0),
        0,
      ),
    );
    const capacity = round(person.dailyCapacity * 5);
    const overloaded =
      estimatedHours > capacity ||
      (actualHours ?? 0) > capacity ||
      days.some((day) => day.estimatedOverload > 0 || day.actualOverload > 0);
    return {
      ...person,
      days,
      estimatedHours,
      actualHours,
      additionalHours,
      routineHours: round(estimatedHours - additionalHours),
      capacity,
      overloaded,
      loggedActivities: days.reduce(
        (sum, day) => sum + day.loggedActivities,
        0,
      ),
      activities: days.reduce((sum, day) => sum + day.activities, 0),
    };
  });
}
