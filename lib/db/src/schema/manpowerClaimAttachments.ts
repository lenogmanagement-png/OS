import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  foreignKey,
} from "drizzle-orm/pg-core";
import { manpowerClaimSubmissionsTable } from "./manpowerClaimSubmissions";

// Receipts and supporting documents a Manpower user uploads against their
// own claim, mirroring manpowerOvertimeAttachmentsTable's shape exactly.
//
// Attached to the claim as a whole rather than to an individual line: a
// single receipt often covers several lines (one hotel folio carrying room
// and meals), and HR reviews the claim as one document anyway.
export const manpowerClaimAttachmentsTable = pgTable(
  "manpower_claim_attachments",
  {
    id: serial("id").primaryKey(),
    claimId: integer("claim_id").notNull(),
    filename: text("filename").notNull(),
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type"),
    fileSize: integer("file_size"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  // Explicitly named — see the comment on the leave equivalent.
  (t) => ({
    claimFk: foreignKey({
      columns: [t.claimId],
      foreignColumns: [manpowerClaimSubmissionsTable.id],
      name: "manpower_claim_attachments_claim_fk",
    }).onDelete("cascade"),
  }),
);

export type ManpowerClaimAttachment =
  typeof manpowerClaimAttachmentsTable.$inferSelect;
