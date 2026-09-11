/**
 * One-off backfill: point the incident register's free-text `location` at a
 * registered site, and its `project_name` at a registered project.
 *
 * Every case was recorded before either field was a dropdown, so the site was
 * transcribed as it reads on the alert — "Plant 1, PCMSB, LABUAN " — and had no
 * `location_id` beside it. That link is what the dashboard's site filter and
 * the occurrence rate join on, so a record without it falls back to
 * company-wide manhours for its month.
 *
 * Mapping is by exact string, the same choice backfill-uauc-locations.ts made
 * for the same values: a value nobody anticipated is reported as unmatched
 * rather than guessed at. Safe to re-run — a converted row's `location` is the
 * register name, which matches no `from` below.
 *
 * The project named on these rows is registered under the site if it is not
 * there already, so the new Project dropdown can offer it instead of showing
 * the record's own value as unregistered.
 *
 *   pnpm --filter @workspace/scripts exec tsx src/backfill-incident-locations.ts \
 *     --backup /tmp/incidents-before.json      # dry run, writes a backup
 *   pnpm --filter @workspace/scripts exec tsx src/backfill-incident-locations.ts --apply
 */
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { writeFileSync } from "fs";

const PLANT_1 = "Petronas Chemical Methanol Labuan Plant 1";
const PLANT_2 = "Petronas Chemical Methanol Labuan Plant 2";

/** Old free-text site → the registered site it means. */
const LOCATIONS: { from: string; to: string }[] = [
  { from: "Plant 1, PCMSB, LABUAN ", to: PLANT_1 },
  { from: "Plant 1, PCMSB, LABUAN", to: PLANT_1 },
  { from: "PCMSB Plant 1", to: PLANT_1 },
  { from: "Plant 2, PCMSB, LABUAN ", to: PLANT_2 },
  { from: "Plant 2, PCMSB, LABUAN", to: PLANT_2 },
  { from: "PCMSB Plant 2", to: PLANT_2 },
];

/** Projects these records name, and the site they belong to. */
const PROJECTS: { name: string; site: string }[] = [
  { name: "META Pipe Support 2026", site: PLANT_1 },
];

const APPLY = process.argv.includes("--apply");

async function main() {
  const rows: any = await db.execute(
    sql`SELECT id, reference_no, location, location_id, project_name
        FROM incident_register ORDER BY id`,
  );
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

  const ids: any = await db.execute(
    sql`SELECT id, name FROM hse_locations WHERE name IN (${PLANT_1}, ${PLANT_2})`,
  );
  const byName = new Map<string, number>(
    (ids.rows ?? ids).map((r: any) => [r.name, r.id]),
  );
  if (byName.size !== 2) {
    throw new Error(`register lookup failed: ${JSON.stringify([...byName])}`);
  }

  for (const p of PROJECTS) {
    const site = byName.get(p.site)!;
    const found: any = await db.execute(
      sql`SELECT id FROM hse_projects WHERE location_id = ${site} AND name = ${p.name}`,
    );
    if ((found.rows ?? found).length > 0) {
      console.log(`  project present: ${p.name} @ ${p.site}`);
      continue;
    }
    if (APPLY) {
      await db.execute(
        sql`INSERT INTO hse_projects (location_id, name, active)
            VALUES (${site}, ${p.name}, 1)`,
      );
      console.log(`  project added:   ${p.name} @ ${p.site}`);
    } else {
      console.log(`  project missing: ${p.name} @ ${p.site} (would add)`);
    }
  }

  let touched = 0;
  const unmatched = new Map<string, number>();
  for (const r of all) {
    if (LOCATIONS.some((x) => x.from === r.location)) touched++;
    else unmatched.set(r.location, (unmatched.get(r.location) ?? 0) + 1);
  }

  for (const m of LOCATIONS) {
    const target = byName.get(m.to)!;
    if (APPLY) {
      const res: any = await db.execute(sql`
        UPDATE incident_register
           SET location = ${m.to}, location_id = ${target}, updated_at = now()
         WHERE location = ${m.from}`);
      console.log(`  ${String(res.rowCount ?? "?").padStart(4)}  ${JSON.stringify(m.from)} → ${m.to}`);
    } else {
      const c: any = await db.execute(
        sql`SELECT count(*)::int AS n FROM incident_register WHERE location = ${m.from}`,
      );
      console.log(`  ${String((c.rows ?? c)[0].n).padStart(4)}  ${JSON.stringify(m.from)} → ${m.to}`);
    }
  }

  console.log(
    APPLY
      ? `APPLIED to ${touched} of ${all.length} rows`
      : `DRY RUN: would touch ${touched} of ${all.length} rows`,
  );
  if (unmatched.size) console.log("UNMATCHED (left alone):", JSON.stringify([...unmatched]));
  process.exit(0);
}
main();
