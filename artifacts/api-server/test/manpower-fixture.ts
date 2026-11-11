// Only bundled by test-manpower-browser.mjs, against its disposable loopback DB.
import express from "express";
import { getTableConfig } from "drizzle-orm/pg-core";
import {
  db,
  pool,
  manpowerTable,
  employeesTable,
  manpowerPersonalDetailsTable,
  hrmsExternalManpowerTable,
} from "@workspace/db";
import router from "../src/routes/manpower";
import { requireAuth, requireModule } from "../src/middlewares/auth";

for (const table of [
  manpowerTable,
  employeesTable,
  manpowerPersonalDetailsTable,
  hrmsExternalManpowerTable,
]) {
  const config = getTableConfig(table);
  // Fixture tables only: no migration or connection to an existing database.
  await pool.query(
    `CREATE TABLE "${config.name}" (${config.columns.map((c) => `"${c.name}" ${c.getSQLType()}`).join(", ")})`,
  );
}
await db
  .insert(hrmsExternalManpowerTable)
  .values({ id: 71, hrmsId: 71, seq: 1 });
await db.insert(manpowerTable).values(
  [true, false].map((linked, i) => ({
    id: i + 1,
    contractId: 987654,
    name: linked ? "Linked Fixture" : "Local Fixture",
    position: "Technician",
    attachedTo: "Test Site",
    reportingSection: "Test Section",
    contractOwner: "Test Owner",
    hrmsId: linked ? 71 : null,
    contractStartDate: "2026-01-01",
    contractEndDate: "2026-12-31",
    salary: "2500.00",
    basicCosting: "0.10",
    contractItem: "Technician",
    contractItemRate: "4000.00",
    claimMarkup: "100.00",
    profitMargin: "1350.0000",
    status: "Active",
    createdAt: new Date(),
    updatedAt: new Date(),
  })),
);
const app = express();
app.use(express.json());
// Fixture identities exercise the real authentication/module/role guards.
app.use((req, _res, next) => {
  if (req.headers["x-test-role"] !== "anonymous")
    req.user = {
      id: 11,
      role: req.headers["x-test-role"] || "super_admin",
      status: "approved",
      moduleAccess: ["contract_management"],
      moduleViewOnly: [],
    } as any;
  next();
});
app.use("/api", requireAuth, requireModule("contract_management"), router);
const server = app.listen(0, "127.0.0.1", () => {
  console.log(JSON.stringify({ port: (server.address() as any).port }));
});
process.on("SIGTERM", () => {
  server.close();
  void pool.end().then(() => process.exit(0));
});
