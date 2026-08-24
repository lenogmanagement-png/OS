/**
 * Facility Management — e-form templates (the digital form tool) and the
 * booking system for facilities, transport and equipment.
 *
 * Hand-written client, like every module added since the OpenAPI spec stopped
 * being the source of truth: a local `request<T>()`, `credentials: "include"`,
 * interfaces mirroring the server.
 */

// ── E-form templates ──────────────────────────────────────────────────────

export const FORM_CATEGORIES = [
  "transport",
  "logistics",
  "office",
  "facility_booking",
] as const;
export type FormCategory = (typeof FORM_CATEGORIES)[number];

export const FORM_CATEGORY_LABELS: Record<FormCategory, string> = {
  transport: "Transport",
  logistics: "Logistics",
  office: "Office",
  facility_booking: "Facility Booking",
};

export const FORM_FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "date",
  "time",
  "select",
  "checkbox",
  "email",
  "phone",
] as const;
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];

export const FORM_FIELD_TYPE_LABELS: Record<FormFieldType, string> = {
  text: "Short text",
  textarea: "Paragraph",
  number: "Number",
  date: "Date",
  time: "Time",
  select: "Dropdown",
  checkbox: "Checkbox",
  email: "Email",
  phone: "Phone",
};

export interface FormFieldDef {
  key: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  options?: string[];
}

export const FORM_TEMPLATE_STATUSES = [
  "Draft",
  "Published",
  "Archived",
] as const;
export type FormTemplateStatus = (typeof FORM_TEMPLATE_STATUSES)[number];

export interface FormTemplate {
  id: number;
  name: string;
  category: FormCategory;
  description: string | null;
  status: FormTemplateStatus;
  fields: FormFieldDef[];
  isBookingForm: boolean;
  createdBy: string | null;
  createdById: number | null;
  createdAt: string;
  updatedAt: string;
  /** Derived server-side per read; never stored. */
  submissionCount: number;
}

export type InsertFormTemplate = Pick<
  FormTemplate,
  "name" | "category" | "description" | "status" | "fields" | "isBookingForm"
>;

export interface FormSubmission {
  id: number;
  templateId: number;
  values: Record<string, unknown>;
  /** The questions as they stood when this was filled in. */
  fieldSnapshot: FormFieldDef[] | null;
  remark: string | null;
  submittedBy: string | null;
  submittedById: number | null;
  createdAt: string;
}

// ── Booking system ────────────────────────────────────────────────────────

export const RESOURCE_TYPES = ["facility", "transport", "equipment"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
  facility: "Facility",
  transport: "Transport",
  equipment: "Equipment",
};

export interface FacilityResource {
  id: number;
  name: string;
  resourceType: ResourceType;
  identifier: string | null;
  location: string | null;
  capacity: number | null;
  description: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type InsertResource = Pick<
  FacilityResource,
  | "name"
  | "resourceType"
  | "identifier"
  | "location"
  | "capacity"
  | "description"
  | "active"
>;

export const BOOKING_STATUSES = [
  "Pending",
  "Approved",
  "Rejected",
  "Cancelled",
  "Completed",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export interface Booking {
  id: number;
  resourceId: number;
  purpose: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  pickupLocation: string | null;
  dropoffLocation: string | null;
  passengers: number | null;
  department: string | null;
  status: BookingStatus;
  remark: string | null;
  formSubmissionId: number | null;
  requestedBy: string | null;
  requestedById: number | null;
  decidedBy: string | null;
  decidedById: number | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type InsertBooking = Pick<
  Booking,
  | "resourceId"
  | "purpose"
  | "startDate"
  | "startTime"
  | "endDate"
  | "endTime"
  | "pickupLocation"
  | "dropoffLocation"
  | "passengers"
  | "department"
  | "status"
  | "remark"
  | "formSubmissionId"
>;

// ── Transport ─────────────────────────────────────────────────────────────

class FacilityApiError extends Error {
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
    throw new FacilityApiError(
      res.status,
      body?.error || `Request failed (${res.status})`,
    );
  }
  return body as T;
}

export function listFormTemplates() {
  return request<FormTemplate[]>("/api/facility/form-templates");
}

export function createFormTemplate(input: InsertFormTemplate) {
  return request<FormTemplate>("/api/facility/form-templates", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateFormTemplate(
  id: number,
  input: Partial<InsertFormTemplate>,
) {
  return request<FormTemplate>(`/api/facility/form-templates/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteFormTemplate(id: number) {
  return request<{ ok: true }>(`/api/facility/form-templates/${id}`, {
    method: "DELETE",
  });
}

export function listFormSubmissions(templateId?: number) {
  const qs = templateId ? `?templateId=${templateId}` : "";
  return request<FormSubmission[]>(`/api/facility/form-submissions${qs}`);
}

export function createFormSubmission(input: {
  templateId: number;
  values: Record<string, unknown>;
  remark?: string | null;
}) {
  return request<FormSubmission>("/api/facility/form-submissions", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function deleteFormSubmission(id: number) {
  return request<{ ok: true }>(`/api/facility/form-submissions/${id}`, {
    method: "DELETE",
  });
}

export function listResources() {
  return request<FacilityResource[]>("/api/facility/resources");
}

export function createResource(input: InsertResource) {
  return request<FacilityResource>("/api/facility/resources", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateResource(id: number, input: Partial<InsertResource>) {
  return request<FacilityResource>(`/api/facility/resources/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteResource(id: number) {
  return request<{ ok: true }>(`/api/facility/resources/${id}`, {
    method: "DELETE",
  });
}

export function listBookings() {
  return request<Booking[]>("/api/facility/bookings");
}

export function createBooking(input: InsertBooking) {
  return request<Booking>("/api/facility/bookings", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateBooking(id: number, input: Partial<InsertBooking>) {
  return request<Booking>(`/api/facility/bookings/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteBooking(id: number) {
  return request<{ ok: true }>(`/api/facility/bookings/${id}`, {
    method: "DELETE",
  });
}

// ── Shared derivations ────────────────────────────────────────────────────

interface BookingInterval {
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}

/** Sortable "YYYY-MM-DDTHH:MM" — string compare orders these correctly. */
export const bookingStart = (b: BookingInterval) =>
  `${b.startDate}T${b.startTime}`;
export const bookingEnd = (b: BookingInterval) => `${b.endDate}T${b.endTime}`;

/**
 * Half-open intervals: a booking ending at 10:00 and one starting at 10:00 do
 * not clash. Mirrors `bookingsOverlap` in the Drizzle schema so the warning
 * the form shows while you type is the same rule the server enforces on save.
 */
export function bookingsOverlap(
  a: BookingInterval,
  b: BookingInterval,
): boolean {
  return bookingStart(a) < bookingEnd(b) && bookingStart(b) < bookingEnd(a);
}

/** Rejected, Cancelled and Completed bookings have released the resource. */
export function bookingBlocks(status: string): boolean {
  return status === "Pending" || status === "Approved";
}

/**
 * Where a booking sits relative to now: bookings that have not started, are
 * running, or are done. Derived, never stored — "Completed" is a decision
 * somebody makes, "past" is just the clock.
 */
export function bookingPhase(
  b: BookingInterval,
  nowIso: string,
): "upcoming" | "active" | "past" {
  if (bookingEnd(b) <= nowIso) return "past";
  if (bookingStart(b) > nowIso) return "upcoming";
  return "active";
}

/** "YYYY-MM-DDTHH:MM" for right now, in the same shape bookings compare in. */
export function nowStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * A field key derived from its label — "Pickup Location" becomes
 * "pickup_location". Suffixed if that key is taken, since two fields sharing
 * a key would overwrite each other's answers (and the schema rejects it).
 */
export function fieldKeyFor(label: string, taken: string[]): string {
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "field";
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

export { FacilityApiError };
