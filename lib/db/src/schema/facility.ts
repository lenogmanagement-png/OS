import {
  pgTable,
  serial,
  integer,
  text,
  date,
  boolean,
  jsonb,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * Facility Management — a top-level module alongside Contract Management and
 * OEBT, holding two halves that lean on each other:
 *
 *  - **E-form templates**: the digital form tool. A template is a list of
 *    field definitions; filling one in produces a submission. Transport,
 *    logistics, office and facility-booking forms are all the same machinery
 *    with a different `category`.
 *  - **The booking system**: bookable resources (meeting rooms, vehicles,
 *    equipment) and the bookings made against them.
 *
 * The link between the halves is `facility_bookings.form_submission_id`: a
 * booking raised through a form keeps the filled-in form beside it, so the
 * extra questions a department asks ("how many passengers", "cost centre")
 * live on the template rather than as columns nobody else uses.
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

/** Field kinds the builder offers and the renderer knows how to draw. */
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

export interface FormFieldDef {
  /** Stable within the template; the key a submission's values are stored under. */
  key: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  /** Only meaningful for `select`. */
  options?: string[];
}

export const FORM_TEMPLATE_STATUSES = ["Draft", "Published", "Archived"] as const;
export type FormTemplateStatus = (typeof FORM_TEMPLATE_STATUSES)[number];

/**
 * One e-form template.
 *
 * The fields are a single JSON column rather than a child table on purpose:
 * a template is edited as a whole in the builder and read as a whole by the
 * renderer, never queried field by field, and keeping the definition atomic
 * means a submission can be replayed against the exact shape it was filled
 * against without a join.
 *
 * Only a `Published` template can be filled in — the route enforces it, so a
 * half-built form cannot collect real answers.
 */
export const facilityFormTemplatesTable = pgTable("facility_form_templates", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** One of FORM_CATEGORIES — transport, logistics, office, facility booking. */
  category: text("category").notNull(),
  description: text("description"),
  status: text("status").notNull().default("Draft"),
  fields: jsonb("fields").$type<FormFieldDef[]>().notNull().default([]),

  /**
   * Marks the template as the one used to raise bookings for its category.
   * A booking form collects its own extra questions on top of the resource,
   * date and time the booking table already holds.
   */
  isBookingForm: boolean("is_booking_form").notNull().default(false),

  createdBy: text("created_by"),
  createdById: integer("created_by_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/**
 * A filled-in form.
 *
 * `values` is keyed by `FormFieldDef.key`. `fieldSnapshot` is the template's
 * field list as it stood when this was submitted: templates get edited, and
 * without the snapshot a submission from March would be re-read against
 * September's questions and silently mislabelled.
 */
export const facilityFormSubmissionsTable = pgTable(
  "facility_form_submissions",
  {
    id: serial("id").primaryKey(),
    templateId: integer("template_id")
      .notNull()
      .references(() => facilityFormTemplatesTable.id, { onDelete: "cascade" }),
    values: jsonb("values").$type<Record<string, unknown>>().notNull(),
    fieldSnapshot: jsonb("field_snapshot").$type<FormFieldDef[]>(),
    remark: text("remark"),
    submittedBy: text("submitted_by"),
    submittedById: integer("submitted_by_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    byTemplate: index("facility_form_submissions_template_idx").on(
      table.templateId,
    ),
  }),
);

// ── Booking system ────────────────────────────────────────────────────────

export const RESOURCE_TYPES = ["facility", "transport", "equipment"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
  facility: "Facility",
  transport: "Transport",
  equipment: "Equipment",
};

/**
 * Something that can be booked — a meeting room, a vehicle, a projector.
 *
 * One table for all three kinds rather than three: every one of them is
 * "a named thing that can only be in one place at a time", the clash check is
 * identical, and a combined calendar is the view people actually want.
 * `identifier` is the vehicle's plate number or the room's code; `capacity` is
 * seats for a room and for a vehicle alike.
 *
 * Retiring a resource sets `active = false` rather than deleting it: its past
 * bookings are a record of who had it and when.
 */
export const facilityResourcesTable = pgTable("facility_resources", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** One of RESOURCE_TYPES. */
  resourceType: text("resource_type").notNull(),
  identifier: text("identifier"),
  location: text("location"),
  capacity: integer("capacity"),
  description: text("description"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const BOOKING_STATUSES = [
  "Pending",
  "Approved",
  "Rejected",
  "Cancelled",
  "Completed",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** The statuses that hold the resource — anything else frees the slot. */
export const BLOCKING_BOOKING_STATUSES: readonly BookingStatus[] = [
  "Pending",
  "Approved",
];

/**
 * One booking of one resource.
 *
 * Start and end are a date plus a `HH:MM` time rather than two timestamps.
 * The whole app is single-timezone and every other date column here is a
 * `date`; storing an instant would mean every read had to pick a zone to
 * render it back in, and a 09:00 meeting room booking would drift.
 *
 * A clash is two blocking bookings of the same resource whose intervals
 * overlap. The route checks it on write — see `bookingsOverlap`, which is the
 * one definition of "overlap" shared by the server's guard and the client's
 * warning.
 */
export const facilityBookingsTable = pgTable(
  "facility_bookings",
  {
    id: serial("id").primaryKey(),
    resourceId: integer("resource_id")
      .notNull()
      .references(() => facilityResourcesTable.id, { onDelete: "restrict" }),

    purpose: text("purpose").notNull(),
    startDate: date("start_date").notNull(),
    startTime: text("start_time").notNull(),
    endDate: date("end_date").notNull(),
    endTime: text("end_time").notNull(),

    /** Transport bookings: where from, where to, how many going. */
    pickupLocation: text("pickup_location"),
    dropoffLocation: text("dropoff_location"),
    passengers: integer("passengers"),

    department: text("department"),
    status: text("status").notNull().default("Pending"),
    remark: text("remark"),

    /**
     * The e-form this booking was raised through, if any — the extra
     * questions a department asks live there rather than as columns here.
     */
    formSubmissionId: integer("form_submission_id").references(
      () => facilityFormSubmissionsTable.id,
      { onDelete: "set null" },
    ),

    requestedBy: text("requested_by"),
    requestedById: integer("requested_by_id"),
    /** Who approved or rejected it, and when — set by the route, not the form. */
    decidedBy: text("decided_by"),
    decidedById: integer("decided_by_id"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    byResource: index("facility_bookings_resource_idx").on(table.resourceId),
    byStart: index("facility_bookings_start_idx").on(table.startDate),
  }),
);

// ── Insert schemas ────────────────────────────────────────────────────────

const required = (label: string) =>
  z.string().trim().min(1, `${label} is required`);

/** "HH:MM", 24-hour. The `<input type="time">` the form uses emits exactly this. */
const timeString = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be in HH:MM format");

export const formFieldDefSchema = z.object({
  key: required("Field key"),
  label: required("Field label"),
  type: z.enum(FORM_FIELD_TYPES),
  required: z.boolean().default(false),
  placeholder: z.string().optional(),
  helpText: z.string().optional(),
  options: z.array(z.string()).optional(),
});

export const insertFacilityFormTemplateSchema = createInsertSchema(
  facilityFormTemplatesTable,
)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    name: required("Template name"),
    category: z.enum(FORM_CATEGORIES),
    description: z.string().nullable().optional(),
    status: z.enum(FORM_TEMPLATE_STATUSES),
    fields: z.array(formFieldDefSchema).default([]),
    isBookingForm: z.boolean().optional(),
    createdBy: z.string().trim().nullable().optional(),
    createdById: z.number().int().nullable().optional(),
  })
  .refine(
    (v) => new Set(v.fields.map((f) => f.key)).size === v.fields.length,
    { path: ["fields"], message: "Two fields cannot share the same key" },
  )
  .refine(
    // A select with nothing to select from renders as a dead control, and the
    // builder has no other way to catch it.
    (v) =>
      v.fields.every((f) => f.type !== "select" || (f.options?.length ?? 0) > 0),
    { path: ["fields"], message: "A dropdown field needs at least one option" },
  );

export const insertFacilityFormSubmissionSchema = createInsertSchema(
  facilityFormSubmissionsTable,
)
  .omit({ id: true, createdAt: true })
  .extend({
    templateId: z.number().int(),
    values: z.record(z.string(), z.unknown()),
    remark: z.string().nullable().optional(),
    submittedBy: z.string().trim().nullable().optional(),
    submittedById: z.number().int().nullable().optional(),
  });

export const insertFacilityResourceSchema = createInsertSchema(
  facilityResourcesTable,
)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    name: required("Name"),
    resourceType: z.enum(RESOURCE_TYPES),
    identifier: z.string().nullable().optional(),
    location: z.string().nullable().optional(),
    capacity: z
      .union([z.number(), z.string()])
      .nullable()
      .optional()
      .transform((v) =>
        v === null || v === undefined || v === "" ? null : Number(v),
      )
      .refine((v) => v === null || (Number.isInteger(v) && v > 0), {
        message: "Capacity must be a whole number above zero",
      }),
    description: z.string().nullable().optional(),
    active: z.boolean().optional(),
  });

export const insertFacilityBookingSchema = createInsertSchema(
  facilityBookingsTable,
)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    resourceId: z.number().int(),
    purpose: required("Purpose"),
    startDate: required("Start date"),
    startTime: timeString,
    endDate: required("End date"),
    endTime: timeString,
    pickupLocation: z.string().nullable().optional(),
    dropoffLocation: z.string().nullable().optional(),
    passengers: z
      .union([z.number(), z.string()])
      .nullable()
      .optional()
      .transform((v) =>
        v === null || v === undefined || v === "" ? null : Number(v),
      )
      .refine((v) => v === null || (Number.isInteger(v) && v > 0), {
        message: "Passengers must be a whole number above zero",
      }),
    department: z.string().nullable().optional(),
    status: z.enum(BOOKING_STATUSES),
    remark: z.string().nullable().optional(),
    formSubmissionId: z.number().int().nullable().optional(),
    requestedBy: z.string().trim().nullable().optional(),
    requestedById: z.number().int().nullable().optional(),
    decidedBy: z.string().trim().nullable().optional(),
    decidedById: z.number().int().nullable().optional(),
    decidedAt: z.union([z.string(), z.date()]).nullable().optional(),
  })
  .refine((v) => bookingEnd(v) > bookingStart(v), {
    path: ["endTime"],
    message: "A booking must end after it starts",
  });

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
 * Do two bookings collide?
 *
 * Half-open intervals: a booking ending at 10:00 and one starting at 10:00 do
 * not clash. Rooms and vehicles are handed straight over, and treating the
 * boundary as a collision would make back-to-back bookings impossible — which
 * is the normal case, not the edge case.
 */
export function bookingsOverlap(
  a: BookingInterval,
  b: BookingInterval,
): boolean {
  return bookingStart(a) < bookingEnd(b) && bookingStart(b) < bookingEnd(a);
}

/**
 * Whether a booking is currently holding its resource. Rejected, Cancelled
 * and Completed bookings have released it, so they never cause a clash.
 */
export function bookingBlocks(status: string): boolean {
  return (BLOCKING_BOOKING_STATUSES as readonly string[]).includes(status);
}

export type FacilityFormTemplate =
  typeof facilityFormTemplatesTable.$inferSelect;
export type FacilityFormSubmission =
  typeof facilityFormSubmissionsTable.$inferSelect;
export type FacilityResource = typeof facilityResourcesTable.$inferSelect;
export type FacilityBooking = typeof facilityBookingsTable.$inferSelect;
