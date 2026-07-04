import { pgTable, text, serial, integer, timestamp } from "drizzle-orm/pg-core";

export const activityLogTable = pgTable("activity_log", {
  id: serial("id").primaryKey(),

  entityType: text("entity_type").notNull(), // "contract" | "srf"
  entityId: integer("entity_id"),
  entityLabel: text("entity_label"), // CTR number or quotation no for display

  action: text("action").notNull(), // "created" | "updated" | "deleted"
  summary: text("summary"), // human readable description
  actor: text("actor"), // reserved for future auth; null = system

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ActivityLog = typeof activityLogTable.$inferSelect;
export type InsertActivityLog = typeof activityLogTable.$inferInsert;
