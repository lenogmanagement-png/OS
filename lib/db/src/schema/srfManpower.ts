import { pgTable, text, serial, integer, timestamp, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const srfManpowerTable = pgTable("srf_manpower", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),
  srfId: integer("srf_id").notNull(),
  workerName: text("worker_name").notNull(),
  position: text("position"),
  hourlyRate: numeric("hourly_rate", { precision: 18, scale: 2 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertSrfManpowerSchema = createInsertSchema(srfManpowerTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSrfManpower = z.infer<typeof insertSrfManpowerSchema>;
export type SrfManpower = typeof srfManpowerTable.$inferSelect;
