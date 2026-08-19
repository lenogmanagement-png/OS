import { pgTable, text, serial, integer, timestamp, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { usersTable } from "./users";
import { z } from "zod/v4";

/**
 * Who owns a module's process.
 *
 * `moduleKey` matches the server's MODULE_KEYS rather than being an enum
 * here — the grant list is already defined once in middlewares/auth.ts and
 * a second copy would drift. Rows for a retired key are simply ignored on
 * read, so removing a module never orphans a foreign key.
 *
 * A module can have several owners: real processes are covered by more than
 * one person, and the unique constraint is on the pair so the same person
 * can't be assigned twice to one module.
 */
export const processOwnersTable = pgTable(
  "process_owners",
  {
    id: serial("id").primaryKey(),
    moduleKey: text("module_key").notNull(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    /** users.id of the super admin who made the assignment — no FK, matching approvedBy. */
    assignedBy: integer("assigned_by"),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    moduleUser: unique("process_owners_module_user").on(t.moduleKey, t.userId),
  }),
);

export const insertProcessOwnerSchema = createInsertSchema(processOwnersTable)
  .omit({ id: true, assignedAt: true, assignedBy: true })
  .extend({ moduleKey: z.string().min(1), userId: z.number().int().positive() });

export type ProcessOwner = typeof processOwnersTable.$inferSelect;
export type InsertProcessOwner = z.infer<typeof insertProcessOwnerSchema>;
