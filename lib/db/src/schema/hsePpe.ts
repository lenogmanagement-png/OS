import {
  pgTable,
  serial,
  text,
  integer,
  numeric,
  date,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { hseLocationsTable } from "./hseReference";
import { employeesTable } from "./employees";

/**
 * PPE catalogue — one row per item type, with the levels that drive the
 * reorder alerts. Cost is per unit, so spend is derived rather than typed in.
 */
export const hsePpeItemsTable = pgTable("hse_ppe_items", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  unit: text("unit").notNull().default("pcs"), // pcs | pairs
  /** Below this, the item is critical. */
  minStock: integer("min_stock").notNull().default(0),
  /** At or below this, it should be reordered — always >= minStock. */
  reorderLevel: integer("reorder_level").notNull().default(0),
  unitCost: numeric("unit_cost", { precision: 12, scale: 2 }),
  sortOrder: integer("sort_order").notNull().default(0),
  active: integer("active").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Stock coming in. Deliberately a movement log rather than a running total:
 * on-hand is derived as received minus issued, so the number on screen can
 * always be traced to the receipts and issuances that produced it, and no
 * edit can leave a stored total disagreeing with its own history.
 *
 * This is how the source report's figures actually reconcile — every item
 * there satisfies stock = received - used, so the totals were already a
 * derivation and are modelled as one here.
 */
export const hsePpeReceiptsTable = pgTable("hse_ppe_receipts", {
  id: serial("id").primaryKey(),
  itemId: integer("item_id")
    .notNull()
    .references(() => hsePpeItemsTable.id, { onDelete: "cascade" }),
  locationId: integer("location_id").references(() => hseLocationsTable.id, {
    onDelete: "set null",
  }),
  receivedDate: date("received_date"),
  quantity: integer("quantity").notNull(),
  /** Actual paid cost where it differs from the catalogue unit cost. */
  totalCost: numeric("total_cost", { precision: 12, scale: 2 }),
  supplier: text("supplier"),
  remark: text("remark"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Stock going out, as a holding record: who has which item, since when, and
 * what condition it is in now. One row per person-item holding.
 *
 * `employeeId` links to the HRMS employee master where the person is known
 * there; `holderName` is kept alongside because PPE is issued to site crew who
 * may not be on the payroll. Same additive pattern as the other cross-module
 * links — prefer the joined employee where set, fall back to the text.
 */
export const hsePpeIssuanceTable = pgTable("hse_ppe_issuance", {
  id: serial("id").primaryKey(),
  itemId: integer("item_id")
    .notNull()
    .references(() => hsePpeItemsTable.id, { onDelete: "cascade" }),
  locationId: integer("location_id").references(() => hseLocationsTable.id, {
    onDelete: "set null",
  }),
  employeeId: integer("employee_id").references(() => employeesTable.id, {
    onDelete: "set null",
  }),
  holderName: text("holder_name").notNull(),
  role: text("role"),
  brand: text("brand"),
  size: text("size"),
  issuedDate: date("issued_date"),
  quantity: integer("quantity").notNull().default(1),
  /** Good | Fair | Poor — drives the replacement-due view. */
  condition: text("condition"),
  remark: text("remark"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertHsePpeItemSchema = createInsertSchema(hsePpeItemsTable);
export const insertHsePpeReceiptSchema = createInsertSchema(hsePpeReceiptsTable);
export const insertHsePpeIssuanceSchema = createInsertSchema(hsePpeIssuanceTable);

export type HsePpeItem = typeof hsePpeItemsTable.$inferSelect;
export type HsePpeReceipt = typeof hsePpeReceiptsTable.$inferSelect;
export type HsePpeIssuance = typeof hsePpeIssuanceTable.$inferSelect;
