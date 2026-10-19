import { integer, jsonb, pgTable, timestamp } from "drizzle-orm/pg-core";
import { contractsTable } from "./contracts";
import type { SupportCostCategories } from "../supportServicesCostPlans";

// Master-contract cost plan. SRF profitability reads its assigned costs without
// rewriting payroll, claims or invoices. Assignments snapshot roster identity.
export const supportServicesCostPlansTable = pgTable(
  "support_services_cost_plans",
  {
    contractId: integer("contract_id")
      .primaryKey()
      .references(() => contractsTable.id, { onDelete: "cascade" }),
    categories: jsonb("categories").$type<SupportCostCategories>().notNull(),
    revision: integer("revision").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);
