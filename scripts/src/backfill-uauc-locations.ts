/**
 * One-off backfill: split UAUC's free-text `location` into a registered site
 * plus a free-text sub-location.
 *
 * Every report was recorded before the Location Register backed that field,
 * so the site and the spot within it ended up in one string — "PLANT 1, UNIT
 * 700", "NON-PLANT 1,WORKSHOP". This maps each distinct value onto the
 * register (Plant 1 / Plant 2), writes `location_id` beside the name, and
 * moves whatever was left into `sub_location`.
 *
 * Mapping is by exact string, not by pattern: nine distinct values covering
 * 230 rows is small enough to enumerate, and enumerating means a value nobody
 * anticipated is reported as unmatched rather than guessed at.
 *
 * Safe to re-run — after a row is converted its `location` is the register
 * name, which matches no `from` below.
 *
 *   pnpm --filter @workspace/scripts exec tsx src/backfill-uauc-locations.ts \
 *     --backup /path/to/backup.json          # dry run, writes a backup
 *   pnpm --filter @workspace/scripts exec tsx src/backfill-uauc-locations.ts --apply
 */
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { writeFileSync } from "fs";

const PLANT_1 = "Petronas Chemical Methanol Labuan Plant 1";
const PLANT_2 = "Petronas Chemical Methanol Labuan Plant 2";

/** Old free-text value → the registered site it means, and what was left over. */
const MAP: { from: string; to: string; sub: string | null }[] = [
  { from: "PCMSB Plant 2", to: PLANT_2, sub: null },
  { from: "PCMSB Plant 1", to: PLANT_1, sub: null },
  { from: "Plant 2, PCMSB, LABUAN ", to: PLANT_2, sub: null },
  { from: "Plant 1, PCMSB, LABUAN ", to: PLANT_1, sub: null },
  { from: "PLANT 1, UNIT 150", to: PLANT_1, sub: "UNIT 150" },
  { from: "PLANT 1, UNIT 700", to: PLANT_1, sub: "UNIT 700" },
  { from: "NON-PLANT 1,WORKSHOP", to: PLANT_1, sub: "NON-PLANT 1, WORKSHOP" },
  { from: "NON-PLANT 1,SATELLITE WAREHOUSE", to: PLANT_1, sub: "NON-PLANT 1, SATELLITE WAREHOUSE" },
  { from: "NON-PLANT 1,WAREHOUSE", to: PLANT_1, sub: "NON-PLANT 1, WAREHOUSE" },
];

const APPLY = process.argv.includes("--apply");

async function main() {
  const rows: any = await db.execute(sql`SELECT id, location, sub_location, location_id FROM uauc_reports ORDER BY id`);
  const all = rows.rows ?? rows;

  // `indexOf` returns -1 when the flag is absent, and argv[-1 + 1] is argv[0]
  // — the node binary. Read the value only once the flag is known to be there.
  const flagAt = process.argv.indexOf("--backup");
  const backup =
    flagAt >= 0 && process.argv[flagAt + 1] && !process.argv[flagAt + 1].startsWith("--")
      ? process.argv[flagAt + 1]
      : undefined;
  if (backup) {
    writeFileSync(backup, JSON.stringify(all, null, 2));
    console.log(`backup: ${all.length} rows → ${backup}`);
  }

  const ids: any = await db.execute(sql`SELECT id, name FROM hse_locations WHERE name IN (${PLANT_1}, ${PLANT_2})`);
  const byName = new Map<string, number>((ids.rows ?? ids).map((r: any) => [r.name, r.id]));
  if (byName.size !== 2) throw new Error(`register lookup failed: ${JSON.stringify([...byName])}`);

  let touched = 0;
  const unmatched = new Map<string, number>();
  for (const r of all) {
    const m = MAP.find((x) => x.from === r.location);
    if (!m) {
      unmatched.set(r.location, (unmatched.get(r.location) ?? 0) + 1);
      continue;
    }
    touched++;
  }

  for (const m of MAP) {
    const target = byName.get(m.to)!;
    if (APPLY) {
      const res: any = await db.execute(sql`
        UPDATE uauc_reports
           SET location = ${m.to}, location_id = ${target}, sub_location = ${m.sub}
         WHERE location = ${m.from}`);
      console.log(`  ${String(res.rowCount ?? "?").padStart(4)}  ${JSON.stringify(m.from)} → ${m.to}${m.sub ? ` / ${m.sub}` : ""}`);
    } else {
      const c: any = await db.execute(sql`SELECT count(*)::int AS n FROM uauc_reports WHERE location = ${m.from}`);
      console.log(`  ${String((c.rows ?? c)[0].n).padStart(4)}  ${JSON.stringify(m.from)} → ${m.to}${m.sub ? ` / ${m.sub}` : ""}`);
    }
  }

  console.log(APPLY ? `APPLIED to ${touched} of ${all.length} rows` : `DRY RUN: would touch ${touched} of ${all.length} rows`);
  if (unmatched.size) console.log("UNMATCHED (left alone):", JSON.stringify([...unmatched]));
  process.exit(0);
}
main();
