/** Add Samur's optional hour mapping, PH hours and display-only entries without altering records. */
import { pool } from "@workspace/db";

const apply = process.argv.includes("--apply");
const client = await pool.connect();
try {
  await client.query(apply ? "BEGIN" : "BEGIN READ ONLY");
  await client.query("SET LOCAL lock_timeout = '5s'");
  const wanted = [
    { table: "direct_sor_lines", column: "mcs_hour_type", type: "text" },
    { table: "timesheet_entries", column: "samur_day_values", type: "jsonb" },
    ...Array.from({ length: 31 }, (_, index) => ({ table: "timesheet_entries", column: `day${index + 1}_ph`, type: "numeric(5,2)" })),
  ];
  const { rows } = await client.query<{ table_name: string; column_name: string }>("SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('direct_sor_lines','timesheet_entries')");
  const missing = wanted.filter((field) => !rows.some((row) => row.table_name === field.table && row.column_name === field.column));
  if (apply) for (const table of new Set(missing.map((field) => field.table))) {
    const additions = missing.filter((field) => field.table === table).map((field) => `ADD COLUMN IF NOT EXISTS ${field.column} ${field.type}`).join(", ");
    await client.query(`ALTER TABLE ${table} ${additions}`);
  }
  await client.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(JSON.stringify({ apply, columns: missing.map((field) => `${field.table}.${field.column}`), result: !missing.length ? "Already registered" : apply ? "Registered; existing hours and rates preserved" : "Add nullable columns" }));
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}
