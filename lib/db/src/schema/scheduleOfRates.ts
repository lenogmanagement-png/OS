import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  numeric,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const scheduleOfRatesTable = pgTable("schedule_of_rates", {
  id: serial("id").primaryKey(),
  contractId: integer("contract_id").notNull(),

  itemDescription: text("item_description").notNull(),
  hourlyNormal: numeric("hourly_normal", { precision: 18, scale: 2 }),
  hourlyNormalCode: text("hourly_normal_code"),
  dailyNormal: numeric("daily_normal", { precision: 18, scale: 2 }),
  dailyNormalCode: text("daily_normal_code"),
  monthlyRate: numeric("monthly_rate", { precision: 18, scale: 2 }),
  monthlyRateCode: text("monthly_rate_code"),
  otHourlyNormal: numeric("ot_hourly_normal", { precision: 18, scale: 2 }),
  otHourlyNormalCode: text("ot_hourly_normal_code"),
  otHourlySunday: numeric("ot_hourly_sunday", { precision: 18, scale: 2 }),
  otHourlySundayCode: text("ot_hourly_sunday_code"),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertScheduleOfRatesSchema = createInsertSchema(
  scheduleOfRatesTable,
).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertScheduleOfRates = z.infer<typeof insertScheduleOfRatesSchema>;
export type ScheduleOfRate = typeof scheduleOfRatesTable.$inferSelect;
