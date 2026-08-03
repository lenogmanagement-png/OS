import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// One row per attendee per meeting. The dashboard's "Attendance" column
// is a count of these rows for a given meetingId, not a stored number on
// toolbox_meetings — the same reasoning as leaving score/riskLevel
// computed on risk_register instead of stored.
export const toolboxAttendeesTable = pgTable("toolbox_attendees", {
  id: serial("id").primaryKey(),
  meetingId: integer("meeting_id").notNull(),

  name: text("name").notNull(),
  company: text("company"),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertToolboxAttendeeSchema = createInsertSchema(
  toolboxAttendeesTable,
).omit({
  id: true,
  createdAt: true,
});

export type InsertToolboxAttendee = z.infer<typeof insertToolboxAttendeeSchema>;
export type ToolboxAttendee = typeof toolboxAttendeesTable.$inferSelect;
