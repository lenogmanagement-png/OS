import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
import { contractsTable } from "./contracts";

export const attachmentsTable = pgTable("attachments", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id")
    .references(() => contractsTable.id, { onDelete: "cascade" })
    .notNull(),
  filename: text("filename").notNull(),
  originalName: text("original_name").notNull(),
  mimeType: text("mime_type"),
  fileSize: integer("file_size"),
  category: text("category").default("srf"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
