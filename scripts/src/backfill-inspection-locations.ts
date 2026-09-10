/**
 * One-off backfill: split Site Reporting Register's free-text `location` into
 * a registered site plus a free-text sub-location.
 *
 * Same job as backfill-uauc-locations.ts, on a messier column: 39 rows across
 * 30 spellings, nearly all of the form "<plant prefix> <spot>" — "Plant 1
 * U-500 F-551", "PLANT 2/U300/E-3011A-13", "PCMSB Plant 1 Workshop". The
 * prefix names the site; whatever follows is the sub-location.
 *
 * Mapping is by exact string rather than by regex. A pattern that strips
 * "Plant 1" from the front looks clean until it meets "P1 U-1300 XT-152" or
 * "PLANT 2 , U-100/ATR-E1003B", and a near-miss here silently mislabels a
 * real inspection. Enumerating means anything unanticipated is reported as
 * unmatched instead of guessed at.
 *
 * Safe to re-run — a converted row's `location` is the register name, which
 * matches no `from` below.
 *
 *   pnpm --filter @workspace/scripts exec tsx src/backfill-inspection-locations.ts
 *   pnpm --filter @workspace/scripts exec tsx src/backfill-inspection-locations.ts --apply
 */
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { writeFileSync } from "fs";

const PLANT_1 = "Petronas Chemical Methanol Labuan Plant 1";
const PLANT_2 = "Petronas Chemical Methanol Labuan Plant 2";

/** Old free-text value → the registered site it means, and what was left over. */
const MAP: { from: string; to: string; sub: string | null }[] = [
  // ── Plant 1 ──
  { from: "Plant 1 Maintenance Workshop", to: PLANT_1, sub: "Maintenance Workshop" },
  { from: "PCMSB Plant 1 Workshop", to: PLANT_1, sub: "Workshop" },
  { from: "Plant 1 Satellite Warehouse", to: PLANT_1, sub: "Satellite Warehouse" },
  { from: "Plant 1 Maint. Workshop", to: PLANT_1, sub: "Maint. Workshop" },
  { from: "P1 U-1300 XT-152", to: PLANT_1, sub: "U-1300 XT-152" },
  { from: "PCMSB Plant 1", to: PLANT_1, sub: null },
  { from: "PCMSB Plant 1 U-1000", to: PLANT_1, sub: "U-1000" },
  { from: "Plant 1 Maintenance Building Area", to: PLANT_1, sub: "Maintenance Building Area" },
  { from: "Plant 1 Maintenance Workshop Area", to: PLANT_1, sub: "Maintenance Workshop Area" },
  { from: "Plant 1 Maintenance Workshop Fabrication Bay", to: PLANT_1, sub: "Maintenance Workshop Fabrication Bay" },
  { from: "Plant 1 U-100 (R-101)", to: PLANT_1, sub: "U-100 (R-101)" },
  { from: "Plant 1 U-1000", to: PLANT_1, sub: "U-1000" },
  { from: "Plant 1 U-1300 Compressor House", to: PLANT_1, sub: "U-1300 Compressor House" },
  { from: "Plant 1 U-150", to: PLANT_1, sub: "U-150" },
  { from: "Plant 1 U-200", to: PLANT_1, sub: "U-200" },
  { from: "Plant 1 U-200 in front of CCR", to: PLANT_1, sub: "U-200 in front of CCR" },
  { from: "Plant 1 U-500", to: PLANT_1, sub: "U-500" },
  { from: "Plant 1 U-500 F-551", to: PLANT_1, sub: "U-500 F-551" },
  { from: "Plant 1 U-700 (Substation)", to: PLANT_1, sub: "U-700 (Substation)" },
  { from: "Plant 1 Warehouse", to: PLANT_1, sub: "Warehouse" },
  { from: "Plant 1 Warehouse Area", to: PLANT_1, sub: "Warehouse Area" },
  { from: "Plant 1 Workshop", to: PLANT_1, sub: "Workshop" },
  // Names no plant. Read as Plant 1 on the strength of the row above it —
  // "Plant 1 U-200 in front of CCR" is the same unit and the same landmark,
  // which is a good deal more evidence than the prefix being absent.
  { from: "U-200 in front of CCR Building", to: PLANT_1, sub: "U-200 in front of CCR Building" },

  // ── Plant 2 ──
  { from: "PLANT 2 (U-300/030 US 001 A)", to: PLANT_2, sub: "U-300/030 US 001 A" },
  { from: "PLANT 2 , U-100/ATR-E1003B", to: PLANT_2, sub: "U-100/ATR-E1003B" },
  { from: "PLANT 2 ,WORKSHOP", to: PLANT_2, sub: "WORKSHOP" },
  { from: "PLANT 2,  UNIT 250", to: PLANT_2, sub: "UNIT 250" },
  { from: "PLANT 2, U-500/G-5023A", to: PLANT_2, sub: "U-500/G-5023A" },
  { from: "PLANT 2,WORKSHOP", to: PLANT_2, sub: "WORKSHOP" },
  { from: "PLANT 2/U300/E-3011A-13", to: PLANT_2, sub: "U300/E-3011A-13" },
];

const APPLY = process.argv.includes("--apply");

async function main() {
  const res: any = await db.execute(
    sql`SELECT id, location, sub_location, location_id FROM inspection_schedule ORDER BY id`,
  );
  const all = res.rows ?? res;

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

  const ids: any = await db.execute(
    sql`SELECT id, name FROM hse_locations WHERE name IN (${PLANT_1}, ${PLANT_2})`,
  );
  const byName = new Map<string, number>((ids.rows ?? ids).map((r: any) => [r.name, r.id]));
  if (byName.size !== 2) throw new Error(`register lookup failed: ${JSON.stringify([...byName])}`);

  const unmatched = new Map<string, number>();
  let touched = 0;
  for (const r of all) {
    if (MAP.some((m) => m.from === r.location)) touched++;
    else unmatched.set(String(r.location), (unmatched.get(String(r.location)) ?? 0) + 1);
  }

  for (const m of MAP) {
    const target = byName.get(m.to)!;
    let n: number;
    if (APPLY) {
      const u: any = await db.execute(sql`
        UPDATE inspection_schedule
           SET location = ${m.to}, location_id = ${target}, sub_location = ${m.sub}
         WHERE location = ${m.from}`);
      n = u.rowCount ?? 0;
    } else {
      const c: any = await db.execute(
        sql`SELECT count(*)::int AS n FROM inspection_schedule WHERE location = ${m.from}`,
      );
      n = (c.rows ?? c)[0].n;
    }
    if (n > 0) {
      console.log(`  ${String(n).padStart(3)}  ${JSON.stringify(m.from)} → ${m.to.slice(-7)}${m.sub ? ` / ${m.sub}` : ""}`);
    }
  }

  console.log(APPLY ? `APPLIED to ${touched} of ${all.length} rows` : `DRY RUN: would touch ${touched} of ${all.length} rows`);
  if (unmatched.size) console.log("UNMATCHED (left alone):", JSON.stringify([...unmatched]));
  process.exit(0);
}
main();
