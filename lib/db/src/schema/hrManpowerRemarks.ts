import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
import { manpowerTable } from "./manpower";

/**
 * HR Contract Administration's free-text remark on a worker, written from the
 * Overall Manpower Database's Expiring Soon tab ("renewal offer sent",
 * "not extending", …). One per worker.
 *
 * Its own table rather than a column on `manpower`, the same call as
 * `manpower_personal_details`: the remark is HR's note, written through the
 * HR module's gate, and the contract-side manpower record has no business
 * carrying it. Purely additive.
 *
 * Not tied to a contract period. A renewal leaves the remark in place, so the
 * writer's name and date are stored beside it and shown with it — an old
 * remark reads as old rather than silently vanishing.
 */
export const hrManpowerRemarksTable = pgTable("hr_manpower_remarks", {
  id: serial("id").primaryKey(),
  manpowerId: integer("manpower_id")
    .notNull()
    .unique()
    .references(() => manpowerTable.id, { onDelete: "cascade" }),
  remark: text("remark").notNull(),
  /** Snapshotted at writing, like a signature's name — no FK to users. */
  updatedByName: text("updated_by_name"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type HrManpowerRemark = typeof hrManpowerRemarksTable.$inferSelect;
