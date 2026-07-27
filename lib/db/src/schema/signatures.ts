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
