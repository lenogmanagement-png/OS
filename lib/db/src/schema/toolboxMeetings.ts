import {
  pgTable,
  serial,
  text,
  date,
  boolean,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Toolbox meeting header record. Attendance and Pending (issues) shown on
// the dashboard are counts, not fields here — they come from
// toolboxAttendeesTable (one row per attendee) and openActionItemsTable
// (sourceType "toolbox_meeting", same pattern already used for
// inspection findings) respectively, not stored on this row directly.
//
// status: "open" | "done" — done once the meeting itself has taken
// place. approved is a separate flag from status (see the dashboard's
// "Pending Approval" KPI and the checkmark action button) — a meeting
// can be "done" and still waiting on approval.
export const toolboxMeetingsTable = pgTable("toolbox_meetings", {
  id: serial("id").primaryKey(),

  referenceNo: text("reference_no"),
  meetingDate: date("meeting_date").notNull(),
  meetingTime: text("meeting_time"), // "HH:MM", same convention as boc_reports.boc_time
  location: text("location").notNull(),
  chair: text("chair").notNull(),
  topic: text("topic"),

  status: text("status").notNull().default("open"), // "open" | "done"
  approved: boolean("approved").notNull().default(false),
  approvedAt: timestamp("approved_at", { withTimezone: true }),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertToolboxMeetingSchema = createInsertSchema(
  toolboxMeetingsTable,
).omit({
  id: true,
  status: true,
  approved: true,
  approvedAt: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertToolboxMeeting = z.infer<typeof insertToolboxMeetingSchema>;
export type ToolboxMeeting = typeof toolboxMeetingsTable.$inferSelect;
