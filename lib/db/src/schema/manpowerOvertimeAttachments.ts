import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
import { manpowerOvertimeRequestsTable } from "./manpowerOvertimeRequests";

// The signed OT form a Manpower user uploads against their own OT
// request, mirroring manpowerLeaveAttachmentsTable's shape exactly.
export const manpowerOvertimeAttachmentsTable = pgTable(
  "manpower_overtime_attachments",
  {
    id: serial("id").primaryKey(),
    overtimeRequestId: integer("overtime_request_id")
      .references(() => manpowerOvertimeRequestsTable.id, {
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

export type ManpowerOvertimeAttachment =
  typeof manpowerOvertimeAttachmentsTable.$inferSelect;
