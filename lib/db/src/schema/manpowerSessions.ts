import { pgTable, text, integer, timestamp } from "drizzle-orm/pg-core";

// Mirrors sessionsTable's shape (7-day absolute cap via expiresAt,
// 12-hour inactivity window via lastActiveAt) but is a genuinely separate
// table — a Manpower session token is checked against this table only,
// never the staff one, and vice versa. This is what "separate login
// system" actually means at the data layer, not just a different login
// form in front of the same session store.
export const manpowerSessionsTable = pgTable("manpower_sessions", {
  token: text("token").primaryKey(),
  manpowerUserId: integer("manpower_user_id").notNull(),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lastActiveAt: timestamp("last_active_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type ManpowerSession = typeof manpowerSessionsTable.$inferSelect;
