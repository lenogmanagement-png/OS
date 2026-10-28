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
  office: "Office Procurement",
  facility_booking: "Facility Booking",
};

export {
  FORM_FIELD_TYPES,
  type FormFieldDef,
  type FormFieldType,
} from "../../../../lib/db/src/facility-form-rules";
import type {
  FormFieldDef,
  FormFieldType,
} from "../../../../lib/db/src/facility-form-rules";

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
  radio: "Multiple choice (one answer)",
  multiselect: "Multiple choice (several answers)",
};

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

// My Requests uses the existing submissions. No independent request lifecycle.
export type AvailableFacilityForm = Pick<FormTemplate, "id" | "name" | "description" | "category" | "status" | "fields" | "updatedAt" | "isBookingForm">;
export interface MyFacilityRequest {
  workflow?: FacilityWorkflow | null;
  id: number;
  reference: string;
  templateId: number;
  formName: string;
  category: FormCategory;
  createdAt: string;
  status: BookingStatus | import("../../../../lib/db/src/facility-workflow-rules").FacilityRequestStatus | null;
}
export interface MyFacilityRequestDetails extends MyFacilityRequest {
  history?: FacilityWorkflowEvent[];
  values: Record<string, unknown>;
  fieldSnapshot: FormFieldDef[] | null;
  currentFields: FormFieldDef[];
  remark: string | null;
}
export interface MyFacilityRequestDirectory {
  items: MyFacilityRequest[];
  total: number;
  page: number;
  pageSize: number;
  lifecycleEnabled?: boolean;
  summary: { total: number; pending: number; inProgress: number | null; completed: number; closed?:number; rejected?:number };
}
export function listMyFacilityForms() {
  return request<AvailableFacilityForm[]>("/api/facility/my-requests/templates");
}
export function listMyFacilityRequests(filters: {
  page: number; pageSize: number; search: string; category: string; status: string; sort: string; direction: string;
}, signal?: AbortSignal) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value !== "") query.set(key, String(value));
  return request<MyFacilityRequestDirectory>(`/api/facility/my-requests?${query}`, { signal });
}
export function getMyFacilityRequest(id: number) {
  return request<MyFacilityRequestDetails>(`/api/facility/my-requests/${id}`);
}
export function submitMyFacilityRequest(input: { templateId: number; templateUpdatedAt: string; values: Record<string, unknown>; remark?: string | null }) {
  return request<{ submission: FormSubmission & { reference: string }; duplicate: boolean }>("/api/facility/my-requests", {
    method: "POST", body: JSON.stringify(input),
  });
}

// Workflow status is authoritative; legacy rows retain their booking status.
export interface FacilityWorkflow {
  submissionId: number; formName: string; category: FormCategory;
  approvalRequired: boolean; status: import('../../../../lib/db/src/facility-workflow-rules').FacilityRequestStatus;
  intakeChannel: "request" | "booking"; approvalDecision: "approved" | "rejected" | null; decidedById: number | null; decidedAt: string | null; decisionRemarks: string | null;
  assigneeId: number | null; primaryBookingId: number | null; revision: number;
  completionRemarks: string | null; closureRemarks: string | null; rejectionRemarks: string | null;
  createdAt: string; updatedAt: string;
}
export interface FacilityWorkflowEvent { id:number; actorName:string; type:string; visibility:'employee'|'internal'; remarks:string; createdAt:string }
export interface FacilityStaffMapping { userId:number; categories:FormCategory[]; coordinate:boolean; process:boolean; close:boolean }
export interface FacilityApproverMapping { userId:number;categories:FormCategory[];enabled:boolean;updatedAt:string }
export interface FacilityManagementAccess { canDelete:boolean; deletionSchemaReady:boolean; staff:FacilityStaffMapping|null; canConfigure:boolean; canApprove:boolean; approver:FacilityApproverMapping|null; canManageApprovers:boolean; approvalNotice:string }
export interface FacilityManagementDirectory { items:{workflow:FacilityWorkflow;reference:string;submittedBy:string|null;submittedAt:string;assigneeName:string|null}[];total:number;page:number;pageSize:number;summary:{status:string;count:number}[];filterOptions?:{templates:{id:number;name:string}[];requesters:{id:number;name:string}[];assignees:{id:number;name:string}[]} }
export interface FacilityManagementDetails { archive:{deletedById:number;deletedAt:string;reason:string}|null; workflow:FacilityWorkflow;submission:FormSubmission;history:FacilityWorkflowEvent[];reference:string;assignees:{id:number;name:string}[] }
export interface FacilityManagementConfiguration { approvers:FacilityApproverMapping[];staff:FacilityStaffMapping[];policies:{templateId:number;approvalRequired:boolean}[];templates:{id:number;name:string;category:FormCategory}[];users:{id:number;name:string;canWrite:boolean}[] }
export const facilityManagementAccess = () => request<FacilityManagementAccess>('/api/facility/request-management/access');
export function listFacilityManagedRequests(filters:Record<string,string|number>,signal?:AbortSignal){const q=new URLSearchParams();for(const [k,v]of Object.entries(filters))if(v!=='')q.set(k,String(v));return request<FacilityManagementDirectory>('/api/facility/request-management?'+q,{signal});}
export const facilityManagedRequest = (id:number) => request<FacilityManagementDetails>(`/api/facility/request-management/${id}`);
export const facilityManagementConfiguration = () => request<FacilityManagementConfiguration>('/api/facility/request-management/configuration');
export const updateFacilityStaff = (id:number,body:Omit<FacilityStaffMapping,'userId'>) => request(`/api/facility/request-management/configuration/staff/${id}`,{method:'PATCH',body:JSON.stringify(body)});
export const updateFacilityFormPolicy = (id:number,approvalRequired:boolean) => request(`/api/facility/request-management/configuration/forms/${id}`,{method:'PATCH',body:JSON.stringify({approvalRequired})});
export const facilityRequestAction = (id:number,action:'assignment'|'transition'|'comments'|'soft-delete'|'restore',body:unknown) => request(`/api/facility/request-management/${id}/${action}`,{method:'POST',body:JSON.stringify(body)});
export const commentOnMyFacilityRequest = (id:number,remarks:string) => request(`/api/facility/my-requests/${id}/comments`,{method:'POST',body:JSON.stringify({remarks})});

export const updateFacilityApprover = (id:number, body:{categories:FormCategory[];enabled:boolean;remarks:string;expectedUpdatedAt?:string|null}) => request(`/api/facility/request-management/configuration/approvers/${id}`,{method:"PATCH",body:JSON.stringify(body)});

export interface FacilityApproverHistory {
  items:{id:number;actorId:number;actorName:string;type:string;targetId:number;metadata:Record<string,unknown>;createdAt:string}[];
  total:number;page:number;pageSize:number;
}
export const facilityApproverHistory=(page:number)=>request<FacilityApproverHistory>(`/api/facility/request-management/configuration/approvers/history?page=${page}`);
export const replaceFacilityApprover=(body:{fromUserId:number;toUserId:number;categories:FormCategory[];remarks:string;expectedUpdatedAt:string;expectedTargetUpdatedAt:string|null})=>request('/api/facility/request-management/configuration/approvers/replace',{method:'POST',body:JSON.stringify(body)});
