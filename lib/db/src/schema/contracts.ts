import { pgTable, text, serial, timestamp, numeric, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const contractsTable = pgTable("contracts", {
  id: serial("id").primaryKey(),
  contractNumber: text("contract_number").notNull(),
  contractName: text("contract_name").notNull(),
  clientVendor: text("client_vendor").notNull(),
  contractType: text("contract_type").notNull().default("cost"), // revenue | cost | internal
  status: text("status").notNull().default("active"), // active | pending | completed | cancelled | on_hold
  startDate: text("start_date"),
  endDate: text("end_date"),
  contractValue: numeric("contract_value", { precision: 18, scale: 2 }).notNull().default("0"),
  budgetAmount: numeric("budget_amount", { precision: 18, scale: 2 }).notNull().default("0"),
  actualSpend: numeric("actual_spend", { precision: 18, scale: 2 }).notNull().default("0"),
  committedSpend: numeric("committed_spend", { precision: 18, scale: 2 }).notNull().default("0"),
  forecastedSpend: numeric("forecasted_spend", { precision: 18, scale: 2 }).notNull().default("0"),
  currency: text("currency").notNull().default("USD"),
  department: text("department"),
  projectCode: text("project_code"),
  description: text("description"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertContractSchema = createInsertSchema(contractsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertContract = z.infer<typeof insertContractSchema>;
export type Contract = typeof contractsTable.$inferSelect;
