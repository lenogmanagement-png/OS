import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * A row of the Safe Manhours grid.
 *
 * Two things share this table, because to the grid they are the same thing —
 * a line you enter manhours against:
 *
 *  - `contractId` set  → the row mirrors a master contract from Contract
 *    Management. The contract's own name, term and cancellation still come
 *    from `contracts`; this row only carries the HSE-side annotations, so
 *    nothing here can contradict the Operation module's record of the
 *    contract. One row per contract, enforced by the unique below.
 *  - `contractId` null → a contract HSE added here directly, for work that
 *    has no Contract Management record (HQ, shared facilities, ad-hoc jobs).
 *    `name` is what identifies it, and is required in that case.
 *
 * projectStatus is deliberately separate from `contracts.cancelled`: this is
 * HSE's view of whether the work is running, and is editable only by an HSE
 * super admin (enforced in routes/safeManhours.ts). Postgres allows many
 * NULLs in a unique index, so the unique constrains linked rows only and
 * leaves HSE-added rows free to repeat.
 */

export const SAFE_MANHOURS_PROJECT_STATUSES = [
  "ongoing",
  "onhold",
  "cancelled",
  "completed",
] as const;

export const safeManhoursProjectsTable = pgTable(
  "safe_manhours_projects",
  {
    id: serial("id").primaryKey(),

    contractId: integer("contract_id"),
    name: text("name"),

    location: text("location"),
    subLocation: text("sub_location"),
    projectStatus: text("project_status").notNull().default("ongoing"),
    remark: text("remark"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    oneRowPerContract: unique().on(table.contractId),
  }),
);

export const insertSafeManhoursProjectSchema = createInsertSchema(
  safeManhoursProjectsTable,
)
  .omit({ id: true, createdAt: true, updatedAt: true })
  .extend({
    projectStatus: z.enum(SAFE_MANHOURS_PROJECT_STATUSES).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.contractId == null && !val.name?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["name"],
        message: "Name is required for a contract not linked to Contract Management",
      });
    }
  });

export type InsertSafeManhoursProject = z.infer<
  typeof insertSafeManhoursProjectSchema
>;
export type SafeManhoursProject =
  typeof safeManhoursProjectsTable.$inferSelect;
