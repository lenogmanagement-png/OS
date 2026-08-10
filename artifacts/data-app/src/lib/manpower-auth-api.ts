export interface ManpowerUser {
  id: number;
  name: string;
  nric: string;
  idName: string;
  position: string | null;
  attachedContractId: number;
  createdAt: string;
  updatedAt: string;
}

export class ManpowerAuthApiError extends Error {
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
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new ManpowerAuthApiError(
      res.status,
      body?.error || `Request failed (${res.status})`,
    );
  }
  return body as T;
}

export function manpowerLogin(idName: string, password: string) {
  return request<{ user: ManpowerUser }>("/api/manpower-auth/login", {
    method: "POST",
    body: JSON.stringify({ idName, password }),
  });
}

export function manpowerLogout() {
  return request<{ ok: true }>("/api/manpower-auth/logout", { method: "POST" });
}

export function fetchCurrentManpowerUser() {
  return request<{ user: ManpowerUser }>("/api/manpower-auth/me");
}
