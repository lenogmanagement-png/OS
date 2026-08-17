export const ATTENDANCE_STATUSES = [
  { value: "present", label: "Present" },
  { value: "late", label: "Late" },
  { value: "absent", label: "Absent" },
];
export const ATTENDANCE_LABEL: Record<string, string> = Object.fromEntries(
  ATTENDANCE_STATUSES.map((s) => [s.value, s.label]),
);

/** Anyone who can be picked as an attendee or an assignee. */
export interface MeetingPerson {
  id: number;
  name: string;
  position: string | null;
  department: string | null;
}

export interface MeetingAttendance {
  id: number;
  meetingId: number;
  userId: number | null;
  name: string;
  position: string | null;
  attendanceStatus: string;
}

export interface ParkingLotItem {
  id: number;
  meetingId: number;
  description: string;
  assigneeUserId: number | null;
  assignedBy: string | null;
  priority: string;
  dueDate: string | null;
  discussed: boolean;
  /** Set once the meeting is closed and the item becomes an action item. */
  promotedActionItemId: number | null;
}

export interface HseMeeting {
  id: number;
  meetingDate: string;
  meetingTime: string | null;
  title: string | null;
  status: "open" | "closed";
  closedAt: string | null;
  createdAt: string;
  attendance: MeetingAttendance[];
  items: ParkingLotItem[];
}

class MeetingApiError extends Error {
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
    throw new MeetingApiError(res.status, body?.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export function listMeetingPeople() {
  return request<MeetingPerson[]>("/api/hse/meetings/people");
}

export function listMeetings() {
  return request<HseMeeting[]>("/api/hse/meetings");
}

export function createMeeting(input: {
  meetingDate: string;
  meetingTime?: string | null;
  title?: string | null;
}) {
  return request<HseMeeting>("/api/hse/meetings", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** Replaces the whole attendance list — it is edited as a table. */
export function saveAttendance(
  meetingId: number,
  attendance: {
    userId?: number | null;
    name: string;
    position?: string | null;
    attendanceStatus: string;
  }[],
) {
  return request<MeetingAttendance[]>(`/api/hse/meetings/${meetingId}/attendance`, {
    method: "PUT",
    body: JSON.stringify({ attendance }),
  });
}

export function addParkingLotItem(
  meetingId: number,
  input: {
    description: string;
    assigneeUserId?: number | null;
    assignedBy?: string | null;
    priority: string;
    dueDate?: string | null;
    discussed?: boolean;
  },
) {
  return request<ParkingLotItem>(`/api/hse/meetings/${meetingId}/items`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateParkingLotItem(
  itemId: number,
  input: Partial<{
    description: string;
    assigneeUserId: number | null;
    assignedBy: string | null;
    priority: string;
    dueDate: string | null;
    discussed: boolean;
  }>,
) {
  return request<ParkingLotItem>(`/api/hse/meetings/items/${itemId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteParkingLotItem(itemId: number) {
  return request<void>(`/api/hse/meetings/items/${itemId}`, { method: "DELETE" });
}

/** Promotes every discussed item into the master list and closes the meeting. */
export function closeMeeting(meetingId: number) {
  return request<HseMeeting & { promoted: number }>(
    `/api/hse/meetings/${meetingId}/close`,
    { method: "POST" },
  );
}

export { MeetingApiError };
