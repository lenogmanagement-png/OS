export const WORKLOAD_FREQUENCIES = [
  "Daily",
  "Weekly",
  "Monthly",
  "Ad hoc",
] as const;
export type WorkloadFrequency = (typeof WORKLOAD_FREQUENCIES)[number];

export interface WorkloadStaff {
  id: number;
  employee: string;
  position: string;
  department: string;
  dailyCapacity: number;
}

export interface WorkloadRow {
  activityId: number;
  staffId: number;
  activity: string;
  frequency: WorkloadFrequency;
  referenceHours: number;
  estimatedHours: number;
  actualHours: number | null;
  remarks: string | null;
  revision: number | null;
  updatedAt: string | null;
  recordedBy: string | null;
}

export interface WorkloadDay {
  date: string;
  staff: WorkloadStaff[];
  rows: WorkloadRow[];
  calendarEvents: WorkloadCalendarActivity[];
}

export interface WorkloadCalendarActivity {
  id: number;
  staffId: number;
  workDate: string;
  activity: string;
  estimatedHours: number;
  actualHours: number | null;
  remarks: string | null;
  revision: number;
  recordedBy: string;
  updatedAt: string;
}
export type CalendarActivityInput = Pick<
  WorkloadCalendarActivity,
  | "staffId"
  | "workDate"
  | "activity"
  | "estimatedHours"
  | "actualHours"
  | "remarks"
>;
export interface WorkloadWeek {
  start: string;
  end: string;
  staff: WorkloadStaff[];
  days: WorkloadDay[];
}
export const getWorkloadCalendar = (from: string, to: string) =>
  request<{ staff: WorkloadStaff[]; events: WorkloadCalendarActivity[] }>(
    `/api/oebt/workload/calendar?from=${from}&to=${to}`,
  );
export const getWorkloadWeek = (date: string) =>
  request<WorkloadWeek>(`/api/oebt/workload/weekly?date=${date}`);
export const createCalendarActivity = (value: CalendarActivityInput) =>
  request<WorkloadCalendarActivity>("/api/oebt/workload/calendar", {
    method: "POST",
    body: JSON.stringify(value),
  });
export const editCalendarActivity = (
  id: number,
  value: CalendarActivityInput,
  revision: number,
) =>
  request<WorkloadCalendarActivity>(`/api/oebt/workload/calendar/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ ...value, revision }),
  });
export const removeCalendarActivity = (id: number, revision: number) =>
  request<{ ok: true }>(`/api/oebt/workload/calendar/${id}`, {
    method: "DELETE",
    body: JSON.stringify({ revision }),
  });

export interface WorkloadEntryInput {
  activityId: number;
  estimatedHours: number;
  actualHours: number | null;
  remarks: string | null;
  revision: number | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null)
    throw new Error(body?.error || `Request failed (${response.status})`);
  return body as T;
}

export const getWorkloadDay = (date: string) =>
  request<WorkloadDay>(`/api/oebt/workload?date=${encodeURIComponent(date)}`);

export const saveWorkloadEntries = (date: string, rows: WorkloadEntryInput[]) =>
  request<{ ok: true; saved: number }>("/api/oebt/workload/entries", {
    method: "PUT",
    body: JSON.stringify({ date, rows }),
  });

export const updateWorkloadCapacity = (id: number, dailyCapacity: number) =>
  request<WorkloadStaff>(`/api/oebt/workload/staff/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ dailyCapacity }),
  });

export const addWorkloadActivity = (value: {
  staffId?: number;
  newStaff?: Pick<
    WorkloadStaff,
    "employee" | "department" | "position" | "dailyCapacity"
  >;
  activity: string;
  frequency: WorkloadFrequency;
  estimatedHours: number;
  startDate: string;
}) =>
  request<{ id: number; staffId: number }>("/api/oebt/workload/activities", {
    method: "POST",
    body: JSON.stringify(value),
  });
