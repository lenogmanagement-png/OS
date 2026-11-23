import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { pool } from "@workspace/db";

test("database protects first closures against stale clients and clearing", async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("CREATE TEMP TABLE contracts (id integer, parent_contract_id integer, srf_closure_date text, srf_closed_at timestamptz) ON COMMIT DROP");
    const migration = readFileSync(new URL("../../lib/db/migrations/20261123_srf_return_close_date.sql", import.meta.url), "utf8");
    await client.query(migration);
    await client.query("INSERT INTO contracts VALUES (1, 10, NULL, NULL, NULL)");
    await client.query("UPDATE contracts SET srf_closure_date = '2026-08-13', srf_closed_at = '2026-08-13T01:00:00Z'");
    await client.query("UPDATE contracts SET srf_closure_date = '2026-09-01'");
    let row = (await client.query("SELECT * FROM contracts")).rows[0];
    assert.equal(row.srf_closure_date, "2026-08-13");
    assert.equal(row.return_close_date, "2026-09-01");
    await client.query("UPDATE contracts SET srf_closure_date = NULL, srf_closed_at = NULL");
    row = (await client.query("SELECT * FROM contracts")).rows[0];
    assert.equal(row.srf_closure_date, "2026-08-13");
    assert.equal(row.return_close_date, "2026-09-01");
    assert.equal(row.srf_closed_at.toISOString(), "2026-08-13T01:00:00.000Z");
    await client.query("UPDATE contracts SET return_close_date = NULL");
    assert.equal((await client.query("SELECT return_close_date FROM contracts")).rows[0].return_close_date, null);
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});
