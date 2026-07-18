export interface Contact {
  id: number;
  fullName: string;
  position: string | null;
  phoneNumber: string | null;
  email: string | null;
  department: string | null;
  section: string | null;
  claimResponsibility: string | null;
  createdAt: string;
  updatedAt: string;
}

export type InsertContact = Omit<Contact, "id" | "createdAt" | "updatedAt">;

class ContactsApiError extends Error {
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
    throw new ContactsApiError(
      res.status,
      body?.error || `Request failed (${res.status})`,
    );
  }
  return body as T;
}

export function listContacts(search?: string) {
  const qs = search?.trim()
    ? `?search=${encodeURIComponent(search.trim())}`
    : "";
  return request<Contact[]>(`/api/contacts${qs}`);
}

export function createContact(input: Partial<InsertContact>) {
  return request<Contact>("/api/contacts", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateContact(id: number, input: Partial<InsertContact>) {
  return request<Contact>(`/api/contacts/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteContact(id: number) {
  return request<void>(`/api/contacts/${id}`, { method: "DELETE" });
}

export { ContactsApiError };
