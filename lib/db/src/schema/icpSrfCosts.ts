import {
  pgTable,
  integer,
  bigint,
  numeric,
  jsonb,
  timestamp,
} from "drizzle-orm/pg-core";

/** One HRMS payroll group (contract, reference, month) linked to an SRF. */
export type IcpSrfCostGroup = {
  /** HRMS's own group id. */
  groupId: number;
  reference: string;
  category: string;
  year: number;
  month: number;
  workers: number;
  /** Grand totals in RM, as 2 dp strings, split by where the entries are. */
  preparing: string;
  approved: string;
  paid: string;
  /** HR confirmed this group is an additional payment on an SRF that already had one. */
  additional: boolean;
};

/**
 * Independent Contractor Payroll (ICP) cost on an SRF, as HRMS last sent it.
 *
 * HRMS owns the figure: HR keys contractor payroll there, groups it under a
 * contract and an SRF, and it moves through Reviewed, Approved and Payment
 * Confirmed. HRMS sends the whole current total for the SRF every time it
 * changes (never a "plus RM 500"), signed like the external manpower push,
 * and ODOS keeps it here untouched. Nothing in ODOS edits this table.
 *
 * It sits next to the SRF's own Cost (the MCS estimate), it does not replace
 * it: Jason, 15 Dec 2026. The 10% Misc Cost is applied on top of it on read,
 * using the SRF's own Misc Cost rate, so a change of rate moves both figures.
 *
 * `seq` is HRMS's outbox id: a record is applied only when its seq is above
 * the stored one, so retries, out-of-order delivery and the periodic pull
 * are all harmless. A row whose totals have all gone back to zero is kept,
 * not deleted, so an older push that arrives late cannot bring a cost back.
 *
 * No foreign key to `contracts`: an SRF removed in ODOS keeps the record of
 * the payroll HRMS says was paid against it.
 */
export const icpSrfCostsTable = pgTable("icp_srf_costs", {
  srfId: integer("srf_id").primaryKey(),
  seq: bigint("seq", { mode: "number" }).notNull(),
  /** Keyed in HRMS, in a batch or not, not yet approved by Management. Not a cost yet. */
  preparingTotal: numeric("preparing_total", { precision: 16, scale: 2 })
    .notNull()
    .default("0"),
  /** Approved by Management, payment not yet confirmed. Counted as cost. */
  approvedTotal: numeric("approved_total", { precision: 16, scale: 2 })
    .notNull()
    .default("0"),
  /** HR confirmed the contractors were paid. Counted as cost. */
  paidTotal: numeric("paid_total", { precision: 16, scale: 2 })
    .notNull()
    .default("0"),
  workers: integer("workers").notNull().default(0),
  groups: jsonb("groups").$type<IcpSrfCostGroup[]>().notNull().default([]),
  receivedAt: timestamp("received_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type IcpSrfCost = typeof icpSrfCostsTable.$inferSelect;
