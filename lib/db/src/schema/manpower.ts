import { pgTable, text, serial, integer, timestamp, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const manpowerTable = pgTable("manpower", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),

  position: text("position").notNull(),
  reportingSection: text("reporting_section"),
  reportingDepartment: text("reporting_department"),
  contractDuration: text("contract_duration"),

  contractItem: text("contract_item"),
  contractItemRate: numeric("contract_item_rate", { precision: 18, scale: 2 }),
  salary: numeric("salary", { precision: 18, scale: 2 }),
  basicCosting: numeric("basic_costing", { precision: 18, scale: 2 }),
  profitMargin: numeric("profit_margin", { precision: 10, scale: 4 }),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertManpowerSchema = createInsertSchema(manpowerTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertManpower = z.infer<typeof insertManpowerSchema>;
export type Manpower = typeof manpowerTable.$inferSelect;
