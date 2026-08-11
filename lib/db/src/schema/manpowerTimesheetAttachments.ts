import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
import { manpowerTimesheetPeriodsTable } from "./manpowerTimesheetPeriods";

// The signed timesheet a Manpower user uploads against their own
// timesheet period, mirroring manpowerLeaveAttachmentsTable's shape
// exactly — same reasoning: reached only through Manpower auth, with an
// ownership check on every route (see manpowerTimesheetAttachments.ts).
export const manpowerTimesheetAttachmentsTable = pgTable(
  "manpower_timesheet_attachments",
  {
    id: serial("id").primaryKey(),
    periodId: integer("period_id")
      .references(() => manpowerTimesheetPeriodsTable.id, {
        onDelete: "cascade",
      })
      .notNull(),
    filename: text("filename").notNull(),
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type"),
    fileSize: integer("file_size"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

export type ManpowerTimesheetAttachment =
  typeof manpowerTimesheetAttachmentsTable.$inferSelect;
