/** Add optional source dates without modifying existing invoice amounts or status. */
import { pool } from "@workspace/db";
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout = '5s'");
  await client.query("ALTER TABLE manpower_proposals ADD COLUMN IF NOT EXISTS service_date_from text, ADD COLUMN IF NOT EXISTS service_date_to text");
  await client.query("COMMIT");
  console.log("Invoice MCS source-date columns registered.");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}
