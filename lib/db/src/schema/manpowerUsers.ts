import {
  pgTable,
  serial,
  integer,
  text,
  numeric,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Deliberately a separate table and separate login system from `users` —
// Manpower accounts log in with idName + password (not email), are
// created only by a super admin (never self-register), and have exactly
// one function available to them once logged in: timesheet. Nothing here
// shares a session, a role, or a permission check with staff accounts.
//
// attachedContractId references the real contracts table (the parent
// contract this person works under) — per spec, this must be real
// contract data, not a free-text field, so the timesheet and everything
// downstream reflects an actual contract, not a disconnected label.
export const manpowerUsersTable = pgTable("manpower_users", {
  id: serial("id").primaryKey(),

  name: text("name").notNull(),
  nric: text("nric").notNull(),
  idName: text("id_name").notNull().unique(), // login identifier, not an email
  passwordHash: text("password_hash").notNull(),
  position: text("position"),

  attachedContractId: integer("attached_contract_id").notNull(),

  // Set by HR (a super admin) when the account is created. Leave BALANCE
  // is never stored directly — it's always computed as entitlement minus
  // the sum of that person's active leave applications for that type
  // (see the /manpower/leave-balance route). This means cancelling a
  // leave application (once HR approves it) restores the balance
  // automatically just by the application row going away, nothing needs
  // to be separately incremented back.
  annualLeaveEntitlement: numeric("annual_leave_entitlement", {
    precision: 5,
    scale: 1,
  })
    .notNull()
    .default("0"),
  compassionateLeaveEntitlement: numeric("compassionate_leave_entitlement", {
    precision: 5,
    scale: 1,
  })
    .notNull()
    .default("0"),
  maternityPaternityLeaveEntitlement: numeric(
    "maternity_paternity_leave_entitlement",
    { precision: 5, scale: 1 },
  )
    .notNull()
    .default("0"),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

// Insert schema deliberately takes a plain `password` field, not
// `passwordHash` — the route hashes it before writing, same convention
// as the staff users table's registration flow.
export const insertManpowerUserSchema = createInsertSchema(manpowerUsersTable)
  .omit({ id: true, passwordHash: true, createdAt: true, updatedAt: true })
  .extend({
    password: z.string().min(6, "Password must be at least 6 characters"),
  });

export type InsertManpowerUser = z.infer<typeof insertManpowerUserSchema>;
export type ManpowerUser = typeof manpowerUsersTable.$inferSelect;
