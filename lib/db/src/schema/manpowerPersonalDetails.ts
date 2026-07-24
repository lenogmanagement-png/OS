import {
  pgTable,
  serial,
  integer,
  text,
  numeric,
  timestamp,
} from "drizzle-orm/pg-core";

// Personal / HR details for a manpower entry — deliberately a separate
// table from `manpower` rather than more columns bolted onto it: this is
// sensitive personal information (IC number, bank details, emergency
// contacts) that the main Active Manpower table/list should never need to
// fetch just to show names and rates. One row per manpower entry (1:1).
export const manpowerPersonalDetailsTable = pgTable(
  "manpower_personal_details",
  {
    id: serial("id").primaryKey(),
    manpowerId: integer("manpower_id").notNull().unique(),

    fullName: text("full_name"),
    icPassportNo: text("ic_passport_no"),
    currentAddress: text("current_address"),
    telephoneNumber: text("telephone_number"),
    dateOfBirth: text("date_of_birth"), // YYYY-MM-DD — age is derived from icPassportNo, not stored
    placeOfBirth: text("place_of_birth"),
    emailAddress: text("email_address"),
    epfAccountNo: text("epf_account_no"),
    sex: text("sex"), // "Male" | "Female"
    socsoNo: text("socso_no"),
    maritalStatus: text("marital_status"),
    incomeTaxNo: text("income_tax_no"),
    race: text("race"),
    ogspNo: text("ogsp_no"),
    cidbNo: text("cidb_no"),
    religion: text("religion"),
    nationality: text("nationality"),
    bankAccNumber: text("bank_acc_number"),
    bankAccName: text("bank_acc_name"),
    educationDetails: text("education_details"),
    heightCm: numeric("height_cm", { precision: 5, scale: 1 }),
    weightKg: numeric("weight_kg", { precision: 5, scale: 1 }),

    // Two emergency contacts, each with the same 4 fields.
    emergency1Name: text("emergency1_name"),
    emergency1Address: text("emergency1_address"),
    emergency1Relationship: text("emergency1_relationship"),
    emergency1Telephone: text("emergency1_telephone"),
    emergency2Name: text("emergency2_name"),
    emergency2Address: text("emergency2_address"),
    emergency2Relationship: text("emergency2_relationship"),
    emergency2Telephone: text("emergency2_telephone"),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
);

export type ManpowerPersonalDetails =
  typeof manpowerPersonalDetailsTable.$inferSelect;
