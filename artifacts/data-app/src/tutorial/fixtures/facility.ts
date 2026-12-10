/**
 * Facility Management: rooms and vehicles, their bookings, e-form templates
 * and the learner's own requests. Every name and plate number is invented.
 */
import { created, notFound, nowIso, ok, type Json, type Routes, type SandboxContext } from "../sandbox-kit";

const at = "2026-06-01T02:00:00.000Z";

/** A date `n` days from today, in local time: "tomorrow" means the learner's tomorrow. */
function inDays(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const RESOURCES: Json[] = [
  { id: 900701, name: "Demo Meeting Room A", resourceType: "facility", identifier: "MR-A", location: "Level 2, Demo Office", capacity: 10, description: "Screen and video call kit.", active: true, createdAt: at, updatedAt: at },
  { id: 900702, name: "Demo Toyota Hilux", resourceType: "transport", identifier: "VDM 1001", location: "Office car park", capacity: 4, description: "Site visits.", active: true, createdAt: at, updatedAt: at },
  { id: 900703, name: "Demo Nissan Urvan", resourceType: "transport", identifier: "VDM 2002", location: "Office car park", capacity: 12, description: "Crew transport.", active: true, createdAt: at, updatedAt: at },
  { id: 900704, name: "Demo Projector", resourceType: "equipment", identifier: "EQ-07", location: "Admin store", capacity: null, description: null, active: true, createdAt: at, updatedAt: at },
];

function bookings(): Json[] {
  const b = (id: number, resourceId: number, purpose: string, day: number, startTime: string, endTime: string, status: string, extra: Json = {}) => ({
    id, resourceId, purpose, startDate: inDays(day), startTime, endDate: inDays(day), endTime,
    pickupLocation: null, dropoffLocation: null, passengers: null, department: "Operation", status, remark: null,
    formSubmissionId: null, requestedBy: "Demo Zarina", requestedById: null,
    decidedBy: status === "Pending" ? null : "Demo Facility Admin", decidedById: null, decidedAt: status === "Pending" ? null : at,
    createdAt: at, updatedAt: at, ...extra,
  });
  return [
    b(900711, 900701, "DEMO Weekly contract review", 1, "10:00", "11:30", "Approved"),
    b(900712, 900703, "DEMO Crew transfer to Plant P2", 1, "07:00", "09:00", "Approved", { pickupLocation: "Demo Office", dropoffLocation: "Plant P2 gate", passengers: 9 }),
    b(900713, 900702, "DEMO Client meeting, Kuantan", 3, "14:00", "17:00", "Pending", { pickupLocation: "Demo Office", dropoffLocation: "Client HQ", passengers: 2 }),
  ];
}

const VEHICLE_FIELDS = [
  { key: "purpose", label: "Purpose", type: "text", required: true },
  { key: "passengers", label: "Passengers", type: "number", required: true, validation: { min: 1, max: 12 } },
  { key: "pickup", label: "Pick-up location", type: "text", required: true },
  { key: "dropoff", label: "Drop-off location", type: "text", required: true },
];

const TEMPLATES: Json[] = [
  { id: 900721, name: "Vehicle Booking", category: "transport", description: "Book a company vehicle.", status: "Published", fields: VEHICLE_FIELDS, isBookingForm: true, createdBy: "Demo Facility Admin", createdById: null, createdAt: at, updatedAt: at, submissionCount: 12 },
  { id: 900722, name: "Stationery Request", category: "office", description: "Pens, paper and printer toner.", status: "Published", fields: [{ key: "items", label: "Items needed", type: "textarea", required: true }], isBookingForm: false, createdBy: "Demo Facility Admin", createdById: null, createdAt: at, updatedAt: at, submissionCount: 5 },
  { id: 900723, name: "Courier Pickup", category: "logistics", description: null, status: "Draft", fields: [{ key: "address", label: "Pickup address", type: "textarea", required: true }], isBookingForm: false, createdBy: "Demo Facility Admin", createdById: null, createdAt: at, updatedAt: at, submissionCount: 0 },
];

function request(id: number, tpl: Json, values: Json, status: string, day: number, who: string, remark: string | null = null): Json {
  const createdAt = day === 0 ? nowIso() : `${inDays(day)}T02:00:00.000Z`;
  return {
    id, reference: `FM-${String(id).padStart(6, "0")}`, templateId: tpl.id, formName: tpl.name, category: tpl.category,
    createdAt, status, values, fieldSnapshot: tpl.fields, currentFields: tpl.fields, remark,
    workflow: {
      submissionId: id, formName: tpl.name, category: tpl.category, approvalRequired: false, status,
      intakeChannel: "request", approvalDecision: null, decidedById: null, decidedAt: null, decisionRemarks: null,
      assigneeId: null, primaryBookingId: null, revision: 1, completionRemarks: null, closureRemarks: null, rejectionRemarks: null,
      createdAt, updatedAt: createdAt,
    },
    history: [{ id: id * 10, actorName: who, type: "submitted", visibility: "employee", remarks: "Request submitted.", createdAt }],
  };
}

/** Same rule as the real server: a confirmed or waiting booking blocks its slot. */
function overlaps(a: Json, b: Json): boolean {
  const start = (x: Json) => `${x.startDate}T${x.startTime}`;
  const end = (x: Json) => `${x.endDate}T${x.endTime}`;
  return a.resourceId === b.resourceId && start(a) < end(b) && start(b) < end(a);
}

export function registerFacility(r: Routes, ctx: SandboxContext): void {
  r.collection("/api/facility/resources", RESOURCES, { firstNewId: 990701, newestFirst: false, without: ["create", "update", "delete"] });
  r.collection("/api/facility/bookings", bookings(), {
    firstNewId: 990711,
    newestFirst: false,
    defaults: () => ({
      pickupLocation: null, dropoffLocation: null, passengers: null, department: null, status: "Pending", remark: null,
      formSubmissionId: null, requestedBy: ctx.userName, requestedById: null, decidedBy: null, decidedById: null, decidedAt: null,
    }),
    derive: (row) => ({ resourceId: Number(row.resourceId) }),
    validate: (row, _req, store) => {
      for (const k of ["purpose", "startDate", "startTime", "endDate", "endTime"])
        if (!String(row[k] ?? "").trim()) return "Fill in every required field.";
      if (`${row.endDate}T${row.endTime}` <= `${row.startDate}T${row.startTime}`) return "The booking must end after it starts.";
      const clash = store.rows.find(
        (b) => b !== row && ["Pending", "Approved"].includes(String(b.status)) && overlaps(b, row),
      );
      return clash ? `That slot is taken: ${clash.purpose} (${clash.startTime} to ${clash.endTime}).` : null;
    },
  });
  r.collection("/api/facility/form-templates", TEMPLATES, { firstNewId: 990721, newestFirst: false, without: ["create", "update", "delete"] });
  r.json("/api/facility/form-submissions", []);

  // My Requests: the learner's own submissions, kept for this lesson run only.
  const mine: Json[] = [
    request(900731, TEMPLATES[1], { items: "DEMO A4 paper, 5 reams" }, "Completed", -6, ctx.userName),
  ];
  let nextRequest = 990731;
  const summary = (item: Json): Json => {
    const { values, fieldSnapshot, currentFields, remark, history, ...rest } = item;
    return rest;
  };
  r.get("/api/facility/my-requests/templates", () =>
    TEMPLATES.filter((tpl) => tpl.status === "Published").map(({ id, name, description, category, status, fields, updatedAt, isBookingForm }) => ({
      id, name, description, category, status, fields, updatedAt, isBookingForm,
    })),
  );
  r.get("/api/facility/my-requests", (req) => {
    const page = Number(req.query.get("page") ?? 1);
    const pageSize = Number(req.query.get("pageSize") ?? 10);
    const term = (req.query.get("search") ?? "").toLowerCase();
    const rows = mine
      .filter((m) => !term || `${m.reference} ${m.formName}`.toLowerCase().includes(term))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const count = (...st: string[]) => mine.filter((m) => st.includes(String(m.status))).length;
    return {
      items: rows.slice((page - 1) * pageSize, page * pageSize).map(summary),
      total: rows.length,
      page,
      pageSize,
      lifecycleEnabled: true,
      summary: {
        total: mine.length,
        pending: count("Submitted", "Under Review", "Awaiting Approval"),
        inProgress: count("In Progress"),
        completed: count("Completed"),
        closed: count("Closed"),
        rejected: count("Rejected"),
      },
    };
  });
  r.add("GET", "/api/facility/my-requests/:id", (_req, m) => {
    const item = mine.find((x) => x.id === Number(m[1]));
    return item ? ok(item) : notFound();
  });
  r.add("POST", "/api/facility/my-requests/:id/comments", (req, m) => {
    const item = mine.find((x) => x.id === Number(m[1]));
    if (!item) return notFound();
    (item.history as Json[]).push({
      id: Date.now(), actorName: ctx.userName, type: "comment", visibility: "employee",
      remarks: String((req.body as Json)?.remarks ?? ""), createdAt: nowIso(),
    });
    return created({ ok: true });
  });
  r.add("POST", "/api/facility/my-requests", (req) => {
    const body = (req.body ?? {}) as Json;
    const tpl = TEMPLATES.find((x) => x.id === Number(body.templateId) && x.status === "Published");
    if (!tpl) return { status: 400, body: { error: "That form is not available." } };
    const missing = (tpl.fields as Json[]).filter((f) => f.required && !String((body.values as Json)?.[String(f.key)] ?? "").trim());
    if (missing.length) return { status: 400, body: { error: `Answer: ${missing.map((f) => f.label).join(", ")}.` } };
    const item = request(nextRequest++, tpl, (body.values as Json) ?? {}, "Submitted", 0, ctx.userName, (body.remark as string) ?? null);
    mine.push(item);
    return created({
      submission: { id: item.id, templateId: tpl.id, values: item.values, fieldSnapshot: tpl.fields, remark: item.remark, submittedBy: ctx.userName, submittedById: null, createdAt: item.createdAt, reference: item.reference },
      duplicate: false,
    });
  });
  r.json("/api/facility/request-management/access", {
    canDelete: false, deletionSchemaReady: true, staff: null, canConfigure: false, approver: null,
    canApprove: false, canManageApprovers: false,
    approvalNotice: "Only explicitly designated Facility approvers may decide requests in their configured categories.",
  });
}
