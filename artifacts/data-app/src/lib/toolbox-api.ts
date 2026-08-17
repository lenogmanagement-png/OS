/**
 * Fetch client for HSE toolbox meetings.
 *
 * Two audiences share this file. Everything under `/api/hse/toolbox` needs a
 * staff session; the three `public*` calls at the bottom are what the QR
 * sign-in page uses and deliberately work with no session at all.
 */

export type ManpowerType = "contract" | "freelance";
export const MANPOWER_TYPE_LABELS: Record<ManpowerType, string> = {
  contract: "Contract Manpower",
  freelance: "Freelance",
};

export interface ToolboxAttendee {
  id: number;
  meetingId: number;
  name: string;
  nric: string;
  position: string | null;
  company: string | null;
  manpowerType: ManpowerType;
  registeredAt: string;
}

export interface ToolboxPhoto {
  id: number;
  meetingId: number;
  fileName: string;
  originalName: string;
  mimeType: string | null;
  fileSize: number | null;
  createdAt: string;
}

export interface ToolboxMeeting {
  id: number;
  meetingDate: string;
  meetingTime: string | null;
  location: string | null;
  topics: string[];
  ledBy: string | null;
  wlWs: string | null;
  checklist: string[];
  otherTopics: string | null;
  attendanceToken: string;
  attendanceOpen: boolean;
  createdAt: string;
  updatedAt: string;
  attendees: ToolboxAttendee[];
  photos: ToolboxPhoto[];
}

export type NewToolboxMeeting = {
  meetingDate: string;
  meetingTime?: string | null;
  location?: string | null;
  topics: string[];
  ledBy?: string | null;
  wlWs?: string | null;
  checklist?: string[];
  otherTopics?: string | null;
};

class ToolboxApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: init?.body ? { "content-type": "application/json" } : undefined,
    ...init,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new ToolboxApiError(
      res.status,
      body?.error || `Request failed (${res.status})`,
    );
  }
  return body as T;
}

export const listToolboxMeetings = () =>
  request<ToolboxMeeting[]>("/api/hse/toolbox");

export const createToolboxMeeting = (input: NewToolboxMeeting) =>
  request<ToolboxMeeting>("/api/hse/toolbox", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const updateToolboxMeeting = (
  id: number,
  input: Partial<NewToolboxMeeting> & { attendanceOpen?: boolean },
) =>
  request<ToolboxMeeting>(`/api/hse/toolbox/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });

export const deleteToolboxMeeting = (id: number) =>
  request<{ ok: true }>(`/api/hse/toolbox/${id}`, { method: "DELETE" });

export const deleteToolboxAttendee = (id: number) =>
  request<{ ok: true }>(`/api/hse/toolbox/attendees/${id}`, {
    method: "DELETE",
  });

export async function uploadToolboxPhotos(meetingId: number, files: File[]) {
  const form = new FormData();
  files.forEach((f) => form.append("files", f));
  // No content-type header — the browser sets the multipart boundary itself.
  const res = await fetch(`/api/hse/toolbox/${meetingId}/photos`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ToolboxApiError(res.status, body?.error || "Upload failed");
  }
  return body as ToolboxPhoto[];
}

export const deleteToolboxPhoto = (id: number) =>
  request<{ ok: true }>(`/api/hse/toolbox/photos/${id}`, { method: "DELETE" });

export const toolboxPhotoUrl = (id: number) =>
  `/api/hse/toolbox/photos/${id}/file`;

/** The URL the QR code encodes — an absolute one, since it is scanned from a phone. */
export const attendanceUrl = (token: string) =>
  `${window.location.origin}/toolbox-attendance/${token}`;

/* ── Public, no session ─────────────────────────────────────────────────── */

export interface PublicToolboxMeeting {
  topics: string[];
  meetingDate: string;
  meetingTime: string | null;
  location: string | null;
  ledBy: string | null;
  attendanceOpen: boolean;
}

export const getPublicToolboxMeeting = (token: string) =>
  request<PublicToolboxMeeting>(`/api/public/toolbox/${token}`);

export const submitToolboxAttendance = (
  token: string,
  input: {
    name: string;
    nric: string;
    position?: string;
    company?: string;
    manpowerType: ManpowerType;
  },
) =>
  request<{ ok: true; name: string }>(`/api/public/toolbox/${token}/attend`, {
    method: "POST",
    body: JSON.stringify(input),
  });

export { ToolboxApiError };
