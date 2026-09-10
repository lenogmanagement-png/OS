/**
 * One-off: move a month's inspections forward by one day.
 *
 * Scoped to a single year and month by the constants below rather than taking
 * them from the command line — this edits real records, and a mistyped
 * argument is a silent way to move the wrong month. Changing the target means
 * editing this file, which leaves the change in the diff.
 *
 * `inspection_date` only. Corrective and preventive due dates, case closure
 * timestamps and everything else stay exactly where they are.
 *
 *   pnpm --filter @workspace/scripts exec tsx src/shift-inspection-dates.ts
 *   pnpm --filter @workspace/scripts exec tsx src/shift-inspection-dates.ts --apply
 */
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

const YEAR = 2026;
const MONTH = 9; // September
const DAYS = 1;

const APPLY = process.argv.includes("--apply");

async function main() {
  const before: any = await db.execute(sql`
    SELECT id, inspection_date, inspection_type, work_activity
    FROM inspection_schedule
    WHERE EXTRACT(YEAR FROM inspection_date) = ${YEAR}
      AND EXTRACT(MONTH FROM inspection_date) = ${MONTH}
    ORDER BY inspection_date, id`);
  const rows = before.rows ?? before;

  for (const r of rows) {
    const next = new Date(`${r.inspection_date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + DAYS);
    console.log(`  #${r.id}  ${r.inspection_date} → ${next.toISOString().slice(0, 10)}  ${r.inspection_type ?? ""}`);
  }

  if (!APPLY) {
    console.log(`DRY RUN: would move ${rows.length} inspection(s) forward ${DAYS} day(s)`);
    process.exit(0);
  }

  // `date + integer` is date arithmetic in Postgres, so this stays a date
  // rather than becoming a timestamp the column would have to round back.
  // The cast is required: a bound parameter arrives untyped, and `date +
  // unknown` matches both the integer and the interval operator, so Postgres
  // refuses it as ambiguous rather than picking one.
  const res: any = await db.execute(sql`
    UPDATE inspection_schedule
       SET inspection_date = inspection_date + ${DAYS}::int
     WHERE EXTRACT(YEAR FROM inspection_date) = ${YEAR}
       AND EXTRACT(MONTH FROM inspection_date) = ${MONTH}`);
  console.log(`APPLIED to ${res.rowCount ?? rows.length} inspection(s)`);
  process.exit(0);
}
main();
