// Only bundled by test-offer-references.mjs against its newly created private cluster.
import express from "express";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getTableConfig } from "drizzle-orm/pg-core";
import { db, pool, contractsTable, hrOfferLettersTable } from "@workspace/db";
import router from "../src/routes/hrOfferLetters";
import { requireAuth } from "../src/middlewares/auth";
import { parseManualOurRef } from "../src/lib/offerLetterReference";

for (const value of [undefined, null, "", "   "])
  assert.equal(parseManualOurRef(value), null);
assert.equal(
  parseManualOurRef(" LENOG/HR-OL-ECS/2026-141 "),
  "LENOG/HR-OL-ECS/2026-141",
);
for (const value of [
  7,
  {},
  "abc",
  "LENOG/HR-OL-FRE/2026-001",
  "LENOG/HR-OL-ECS/2026-000",
  "LENOG/HR-OL-ECS/2026-01",
  "LENOG/HR-OL-ECS/2026-0001",
  "LENOG/HR-OL-ECS/2026-9007199254740992",
]) {
  assert.throws(() => parseManualOurRef(value));
}

// Build the PRE-migration fixture schema, then apply the exact proposed SQL.
for (const table of [contractsTable, hrOfferLettersTable]) {
  const config = getTableConfig(table);
  const columns = config.columns.filter((c) => c.name !== "manual_our_ref");
  await pool.query(
    `CREATE TABLE "${config.name}" (${columns
      .map((c) => {
        const type = c.getSQLType();
        const defaults =
          c.name === "created_at" || c.name === "updated_at"
            ? " DEFAULT now()"
            : "";
        return `"${c.name}" ${type}${defaults}`;
      })
      .join(", ")})`,
  );
}
await pool.query(
  `ALTER TABLE hr_offer_letters ADD CONSTRAINT hr_offer_letters_ref_year_ref_series_running_number_unique UNIQUE(ref_year, ref_series, running_number)`,
);
const legacy = {
  letterType: "fixed_sor",
  refSeries: "ECS",
  refYear: 2026,
  runningNumber: 1,
  letterDate: "2026-01-01",
  employeeName: "Previously Issued Fixture",
  nric: "fixture",
  address: "Fixture Address",
  position: "Technician",
  monthlySalary: "3000.00",
  employmentStartDate: "2026-01-01",
  employmentEndDate: "2026-12-31",
  placeOfWork: "Fixture Site",
  reportingTo: "Fixture Manager",
};
// Insert using raw SQL because the new ORM schema already includes the additive column.
const keys = Object.keys(legacy);
const config = getTableConfig(hrOfferLettersTable);
const names: Record<string, string> = Object.fromEntries(
  config.columns.map((c) => [
    Object.entries(hrOfferLettersTable).find(([, v]) => v === c)?.[0],
    c.name,
  ]),
);
await pool.query(
  `INSERT INTO hr_offer_letters (${keys.map((k) => `"${names[k]}"`).join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`,
  Object.values(legacy),
);
const before = (await pool.query("SELECT * FROM hr_offer_letters")).rows[0];
await pool.query(
  readFileSync(
    "lib/db/migrations/0057_offer_letter_manual_reference.sql.template",
    "utf8",
  ),
);
const migrated = (await pool.query("SELECT * FROM hr_offer_letters")).rows[0];
const { manual_our_ref, ...preserved } = migrated;
assert.equal(manual_our_ref, null);
assert.deepEqual(preserved, before);
// Check an isolated unrelated sentinel table stays untouched throughout tests.
await pool.query(
  "CREATE TABLE unrelated_sentinel(id integer, payload text); INSERT INTO unrelated_sentinel VALUES (1, 'unchanged')",
);
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  const role = req.headers["x-test-role"] ?? "user";
  if (role !== "anonymous")
    req.user = {
      id: 11,
      role: role === "viewer" || role === "no-access" ? "user" : role,
      status: role === "pending" ? "pending" : "approved",
      moduleAccess: role === "no-access" ? [] : ["hr_administration"],
      moduleViewOnly: role === "viewer" ? ["hr_administration"] : [],
    } as any;
  next();
});
app.get("/test/integrity", async (_req, res) => {
  const legacyNow = (
    await pool.query("SELECT * FROM hr_offer_letters WHERE id = 1")
  ).rows[0];
  const sentinel = (await pool.query("SELECT * FROM unrelated_sentinel")).rows;
  assert.deepEqual(legacyNow, migrated);
  assert.deepEqual(sentinel, [{ id: 1, payload: "unchanged" }]);
  res.json({ ok: true });
});
app.use("/api", requireAuth, router);
app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => res.status(500).json({ error: err.message }),
);
const server = app.listen(0, "127.0.0.1", () =>
  console.log(JSON.stringify({ port: (server.address() as any).port })),
);
process.on("SIGTERM", () => {
  server.close();
  void pool.end().then(() => process.exit(0));
});
