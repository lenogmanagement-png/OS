import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const ALIGNMENT_ITEM_STATUSES = [
  "Open",
  "Closed",
  "On Hold",
  "Cancelled",
] as const;

export const isAlignmentItemClosed = (status: string): boolean =>
  status === "Closed" || status === "Cancelled";

export const contractAlignmentItemsTable = pgTable(
  "contract_alignment_items",
  {
    id: serial("id").primaryKey(),
    actionItem: text("action_item").notNull(),
    description: text("description").notNull(),
    status: text("status").notNull().default("Open"),
    dueDate: date("due_date"),
    // Free text supports meeting participants who do not have an app account.
    assignedPersonnel: text("assigned_personnel").notNull(),
    isParkingLot: boolean("is_parking_lot").notNull().default(false),
    transferredAt: timestamp("transferred_at", { withTimezone: true }),
    revision: integer("revision").notNull().default(1),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "contract_alignment_item_status",
      sql`${t.status} IN ('Open', 'Closed', 'On Hold', 'Cancelled')`,
    ),
    check(
      "contract_alignment_item_closure",
      sql`(${t.status} IN ('Closed', 'Cancelled')) = (${t.closedAt} IS NOT NULL)`,
    ),
  ],
);

export const alignmentItemInputSchema = z
  .object({
    actionItem: z.string().trim().min(1, "Action item is required").max(250),
    description: z.string().trim().min(1, "Description is required").max(10000),
    status: z.enum(ALIGNMENT_ITEM_STATUSES),
    dueDate: z.iso.date().nullable(),
    assignedPersonnel: z
      .string()
      .trim()
      .min(1, "Assigned personnel is required")
      .max(500),
  })
  .strict();

export const alignmentItemUpdateSchema = alignmentItemInputSchema
  .partial()
  .extend({
    revision: z.number().int().positive(),
  })
  .refine((value) => Object.keys(value).some((key) => key !== "revision"), {
    message: "Provide at least one field to update",
  });

// Owners and deadlines can be decided during the meeting, after an agenda
// has been submitted. Transfer preserves blanks rather than inventing values.
const alignmentAgendaFields = z
  .object({
    actionItem: z.string().trim().min(1, "Agenda is required").max(250),
    description: z.string().trim().max(10000),
    dueDate: z.iso.date().nullable(),
    assignedPersonnel: z.string().trim().max(500),
  })
  .strict();

export const alignmentAgendaInputSchema = alignmentAgendaFields.extend({
  description: alignmentAgendaFields.shape.description.default(""),
  dueDate: alignmentAgendaFields.shape.dueDate.default(null),
  assignedPersonnel: alignmentAgendaFields.shape.assignedPersonnel.default(""),
});

export const alignmentAgendaUpdateSchema = alignmentAgendaFields
  .partial()
  .extend({ revision: z.number().int().positive() })
  .refine((value) => Object.keys(value).some((key) => key !== "revision"), {
    message: "Provide at least one field to update",
  });
