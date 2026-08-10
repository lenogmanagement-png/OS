import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

// One row per failed login attempt (wrong email or wrong password —
// deliberately not distinguished, matching the login route's own
// generic "invalid email or password" response, so this log can't be
// used to enumerate which emails exist either). Used to decide when an
// IP crosses the block threshold, and to show a super admin what led to
// a given block.
export const loginFailedAttemptsTable = pgTable("login_failed_attempts", {
  id: serial("id").primaryKey(),
  ipAddress: text("ip_address").notNull(),
  emailAttempted: text("email_attempted").notNull(),
  attemptedAt: timestamp("attempted_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type LoginFailedAttempt = typeof loginFailedAttemptsTable.$inferSelect;
