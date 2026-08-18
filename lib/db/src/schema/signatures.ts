import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";

// One signature image per registered user — used later to auto-place
// signatures on SRF documents (Quotation, CWC, Invoice) instead of the
// single hardcoded signature image currently baked into those templates.
export const signaturesTable = pgTable("signatures", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().unique(),

  // Stored on disk (same pattern as contract attachments) — fileName is the
  // name on disk, originalName is what the admin actually uploaded, kept
  // for display purposes.
  fileName: text("file_name").notNull(),
  originalName: text("original_name").notNull(),
  mimeType: text("mime_type"),

  // The image itself, base64. Uploads are still written to disk (fileName
  // above stays the on-disk name), but the disk is not where a signature can
  // safely live: deployments run on an ephemeral filesystem that is reset to
  // the build image on every release, so a file uploaded through the app is
  // gone by the next deploy while its row here survives. The signature then
  // rendered as a broken-image icon until someone re-uploaded it — every
  // release, forever. Serving from this column instead makes a signature
  // outlive the disk it was uploaded to.
  //
  // Nullable because rows predate it; the file route backfills a row from
  // disk the first time it serves one, so old signatures rescue themselves
  // as long as their file is still there.
  data: text("data"),

  uploadedBy: integer("uploaded_by"), // users.id of the super admin who uploaded it

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type Signature = typeof signaturesTable.$inferSelect;
