/**
 * Register the return date and protect the first closure. Optional COPY-format
 * SQL backups are read oldest first to recover the earliest recorded dates.
 * Run: pnpm --filter @workspace/scripts run db:srf-closure [backup.sql ...]
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pool } from "@workspace/db";

type HistoricalClosure = {
  id: number;
  parentId: number;
  reference: string | null;
  date: string;
};

function readClosures(path: string): HistoricalClosure[] {
  const lines = readFileSync(path, "utf8").split("\n");
  const start = lines.findIndex((line) => line.startsWith("COPY public.contracts ("));
  if (start < 0) throw new Error(`No contracts COPY data in ${path}`);
  const columns = lines[start].split("(")[1].split(")")[0].split(", ");
  if (!columns.includes("srf_closure_date")) return [];
  const rows: HistoricalClosure[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line === "\\.") break;
    const values = line.split("\t");
    const field = (key: string) => {
      const value = values[columns.indexOf(key)];
      return value === "\\N" || value === undefined ? null : value;
    };
    const date = field("srf_closure_date");
    const parent = field("parent_contract_id");
    if (!parent || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    rows.push({ id: Number(field("id")), parentId: Number(parent), reference: field("srf_reference"), date });
  }
  return rows;
}

const history = new Map<number, HistoricalClosure>();
for (const path of process.argv.slice(2)) {
  for (const row of readClosures(path)) {
    if (!history.has(row.id)) history.set(row.id, row);
  }
}
const migration = readFileSync(new URL("../../lib/db/migrations/20261123_srf_return_close_date.sql", import.meta.url), "utf8");
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout = '5s'");
  await client.query("ALTER TABLE contracts ADD COLUMN IF NOT EXISTS return_close_date text");
  // Restoring historical originals happens only once, before locking them.
  const installed = await client.query("SELECT 1 FROM pg_trigger WHERE tgname = 'preserve_srf_first_closure' AND tgrelid = 'contracts'::regclass");
  let restored = 0;
  let matched = 0;
  if (history.size && !installed.rowCount) {
    const current = await client.query("SELECT id, parent_contract_id, srf_reference, srf_closure_date, return_close_date FROM contracts WHERE parent_contract_id IS NOT NULL FOR UPDATE");
    const changes = current.rows.filter((row) => {
      const old = history.get(row.id);
      if (!old || old.parentId !== row.parent_contract_id || old.reference !== row.srf_reference) return false;
      matched++;
      return old.date !== row.srf_closure_date;
    });
    if (changes.length) {
      const directory = fileURLToPath(new URL("../../tmp/", import.meta.url));
      mkdirSync(directory, { recursive: true });
      writeFileSync(`${directory}srf-closure-before-${Date.now()}.json`, JSON.stringify(changes, null, 2), { mode: 0o600 });
    }
    for (const row of changes) {
      const original = history.get(row.id)!;
      await client.query(
        "UPDATE contracts SET srf_closure_date = $1, return_close_date = COALESCE(NULLIF(return_close_date, ''), NULLIF(srf_closure_date, '')) WHERE id = $2",
        [original.date, row.id],
      );
      await client.query(
        "INSERT INTO activity_log (entity_type, entity_id, action, summary) VALUES ('srf', $1, 'updated', $2)",
        [row.id, `Restored original Closure Date from backup: ${original.date}; previous date: ${row.srf_closure_date || "empty"}.`],
      );
      restored++;
    }
  }
  await client.query(migration);
  await client.query("COMMIT");
  console.log(JSON.stringify({ registered: true, historicalRecordsMatched: matched, originalDatesRestored: restored }));
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}
