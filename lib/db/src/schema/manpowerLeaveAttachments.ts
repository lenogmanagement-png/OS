import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  foreignKey,
} from "drizzle-orm/pg-core";
import { manpowerLeaveApplicationsTable } from "./manpowerLeaveApplications";

// The signed leave form (and later possibly other supporting documents,
// e.g. death certificates for Compassionate Leave) a Manpower user
// uploads against their own leave application. Deliberately a separate
// table from attachmentsTable — that one is keyed to a contract and
// reached only through staff auth; this one is keyed to a leave
// application and reached only through Manpower auth, with an ownership
// check on every route (see manpowerLeaveAttachments.ts).
export const manpowerLeaveAttachmentsTable = pgTable(
  "manpower_leave_attachments",
  {
    id: serial("id").primaryKey(),
    leaveApplicationId: integer("leave_application_id").notNull(),
    filename: text("filename").notNull(),
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type"),
    fileSize: integer("file_size"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    // Named explicitly rather than left to drizzle's auto-naming. The
    // generated name (table + column + referenced table + column + "_fk")
    // came to 81 characters, past Postgres's 63-character identifier limit,
    // so the server stored a truncated version — which no longer matched
    // what drizzle expected to find. Every `drizzle-kit push` therefore
    // proposed dropping and re-adding this constraint, forever, and the
    // re-add would have been truncated to the same thing again. A short
    // explicit name is the only thing that makes push converge.
    leaveApplicationFk: foreignKey({
      columns: [t.leaveApplicationId],
      foreignColumns: [manpowerLeaveApplicationsTable.id],
      name: "manpower_leave_attachments_application_fk",
    }).onDelete("cascade"),
  }),
);

export type ManpowerLeaveAttachment =
  typeof manpowerLeaveAttachmentsTable.$inferSelect;
