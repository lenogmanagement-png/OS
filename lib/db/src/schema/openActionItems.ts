import {
  pgTable,
  serial,
  integer,
  text,
  date,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// sourceType "inspection": auto-created when an inspection is saved
// with result "fail" — corrective/preventive fields are copied in from
// the inspection at creation time, editing here does not write back to
// the inspection record, only closing does (cascade, see routes).
//
// sourceType "boc": created manually from a BOC report via an explicit
// action, not automatically — a BOC record does not carry corrective/
// preventive fields itself, those are entered here at creation time.
//
// sourceType "toolbox_meeting": issues raised during a toolbox meeting.
// Same as "boc" — created manually, not automatically, since a meeting
// doesn't carry corrective/preventive fields itself either. This is what
// the Toolbox Meeting dashboard's "Pending" count is drawn from, rather
// than a separate issues table.
//
// sourceType "manual": no source record at all, entered directly.
//
// Closing is always manual — "someone manually close it" — there is no
// automatic close condition based on due dates passing.
export const openActionItemsTable = pgTable("open_action_items", {
  id: serial("id").primaryKey(),

  sourceType: text("source_type").notNull(), // "inspection" | "boc" | "toolbox_meeting" | "manual"
  sourceInspectionId: integer("source_inspection_id"),
  sourceBocId: integer("source_boc_id"),
  sourceToolboxMeetingId: integer("source_toolbox_meeting_id"),

  title: text("title").notNull(),
  description: text("description"),

  /**
   * What has to be done, who owns it, and by when — the three fields an
   * action item actually turns on. `itemAction` and `dueDate` supersede the
   * corrective/preventive pair below, which the form no longer asks for.
   *
   * The old columns are kept and still filled by the inspection and BOC
   * creation paths (those records carry corrective and preventive actions of
   * their own, and the dashboards read them), so nothing already written is
   * lost — but they are no longer required, which is why their NOT NULL is
   * gone. Read `dueDate ?? correctiveActionDueDate` for the effective date.
   */
  itemAction: text("item_action"),
  pic: text("pic"),
  dueDate: date("due_date"),

  correctiveAction: text("corrective_action"),
  correctiveActionDueDate: date("corrective_action_due_date"),
  preventiveAction: text("preventive_action"),
  preventiveActionDueDate: date("preventive_action_due_date"),

  status: text("status").notNull().default("open"), // "open" | "closed"
  closedAt: timestamp("closed_at", { withTimezone: true }),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertOpenActionItemSchema = createInsertSchema(
  openActionItemsTable,
)
  .omit({
    id: true,
    status: true,
    closedAt: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    sourceType: z.enum(["inspection", "boc", "toolbox_meeting", "manual"]),
  })
  .superRefine((val, ctx) => {
    if (val.sourceType === "inspection" && !val.sourceInspectionId) {
      ctx.addIssue({
        code: "custom",
        path: ["sourceInspectionId"],
        message: "Required when source type is inspection",
      });
    }
    if (val.sourceType === "boc" && !val.sourceBocId) {
      ctx.addIssue({
        code: "custom",
        path: ["sourceBocId"],
        message: "Required when source type is boc",
      });
    }
    if (val.sourceType === "toolbox_meeting" && !val.sourceToolboxMeetingId) {
      ctx.addIssue({
        code: "custom",
        path: ["sourceToolboxMeetingId"],
        message: "Required when source type is toolbox_meeting",
      });
    }
  });

export type InsertOpenActionItem = z.infer<typeof insertOpenActionItemSchema>;
export type OpenActionItem = typeof openActionItemsTable.$inferSelect;
