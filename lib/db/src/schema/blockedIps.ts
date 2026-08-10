import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";

// Existence of a row = blocked. Not time-limited — the only way off this
// list is a super admin deleting the row, per spec ("only superadmin can
// unblock"). failedAttemptCount is informational only, captured at the
// moment of blocking so the admin view can show why, it's not re-derived
// or updated afterward.
export const blockedIpsTable = pgTable("blocked_ips", {
  id: serial("id").primaryKey(),
  ipAddress: text("ip_address").notNull().unique(),
  failedAttemptCount: integer("failed_attempt_count").notNull(),
  lastEmailAttempted: text("last_email_attempted"),
  blockedAt: timestamp("blocked_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type BlockedIp = typeof blockedIpsTable.$inferSelect;
