import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  foreignKey,
} from "drizzle-orm/pg-core";
import { manpowerTimesheetPeriodsTable } from "./manpowerTimesheetPeriods";

// The signed timesheet a Manpower user uploads against their own
// timesheet period, mirroring manpowerLeaveAttachmentsTable's shape
// exactly — same reasoning: reached only through Manpower auth, with an
// ownership check on every route (see manpowerTimesheetAttachments.ts).
export const manpowerTimesheetAttachmentsTable = pgTable(
  "manpower_timesheet_attachments",
  {
    id: serial("id").primaryKey(),
    periodId: integer("period_id").notNull(),
    filename: text("filename").notNull(),
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type"),
    fileSize: integer("file_size"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  // Explicitly named for the same reason as the leave equivalent — see the
  // comment there; the auto-generated name overran Postgres's identifier
  // limit and made every push propose the same drop-and-re-add.
  (t) => ({
    periodFk: foreignKey({
      columns: [t.periodId],
      foreignColumns: [manpowerTimesheetPeriodsTable.id],
      name: "manpower_timesheet_attachments_period_fk",
    }).onDelete("cascade"),
  }),
);

export type ManpowerTimesheetAttachment =
  typeof manpowerTimesheetAttachmentsTable.$inferSelect;
