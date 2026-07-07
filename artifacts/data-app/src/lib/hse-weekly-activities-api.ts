export interface HseWeeklyActivity {
  id: number;
  activityDate: string;
  activity: string;
  createdAt: string;
  updatedAt: string;
}

export type InsertHseWeeklyActivity = Omit<HseWeeklyActivity, "id" | "createdAt" | "updatedAt">;

class WeeklyActivityApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json" },
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new WeeklyActivityApiError(res.status, body?.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export function listWeeklyActivities() {
  return request<HseWeeklyActivity[]>("/api/hse/weekly-activities");
}

export function createWeeklyActivity(input: InsertHseWeeklyActivity) {
  return request<HseWeeklyActivity>("/api/hse/weekly-activities", { method: "POST", body: JSON.stringify(input) });
}

export function updateWeeklyActivity(id: number, input: Partial<InsertHseWeeklyActivity>) {
  return request<HseWeeklyActivity>(`/api/hse/weekly-activities/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function deleteWeeklyActivity(id: number) {
  return request<void>(`/api/hse/weekly-activities/${id}`, { method: "DELETE" });
}

export { WeeklyActivityApiError };
