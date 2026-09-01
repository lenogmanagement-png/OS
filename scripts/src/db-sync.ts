/**
 * Applies pending schema changes to the database, but only the ones that
 * cannot lose data.
 *
 * Why this exists: this repo has no migration files. A new table or column
 * only reaches the database through `drizzle-kit push`, which normally runs
 * from `scripts/post-merge.sh` after a merge. During development nothing runs
 * it, so a feature built against a new table fails at runtime with
 * `relation "..." does not exist` — which surfaces in the UI as nothing more
 * useful than "Failed to save".
 *
 * Why it is not simply `drizzle-kit push`: push applies the whole diff,
 * including drops. `drizzle-kit` sees a renamed column as one column removed
 * and another added, and a retyped column as a drop and recreate — against
 * the deployed database that holds real staff records, HSE manpower NRICs and
 * contract financials, with no staging copy to catch it. So this script
 * classifies the diff first and pushes only when every change is additive.
 * Anything that could destroy a column or a table stops here and is reported
 * for a human to decide, which is the confirmation rule in CLAUDE.md kept
 * intact rather than automated away.
 *
 * Exit codes: 0 = nothing to do, or additive changes applied. 1 = changes are
 * pending that need a human, and nothing was applied.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { sql, getTableName, getTableColumns, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { db } from "@workspace/db";
import * as schema from "@workspace/db";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

type ColumnSpec = { name: string; notNull: boolean; hasDefault: boolean };

/** Every table the Drizzle schema declares, with the columns it expects. */
function schemaTables(): Map<string, Map<string, ColumnSpec>> {
  const out = new Map<string, Map<string, ColumnSpec>>();
  for (const value of Object.values(schema as Record<string, unknown>)) {
    if (!is(value, PgTable)) continue;
    const columns = new Map<string, ColumnSpec>();
    for (const column of Object.values(getTableColumns(value))) {
      columns.set(column.name, {
        name: column.name,
        notNull: column.notNull,
        hasDefault: column.hasDefault,
      });
    }
    out.set(getTableName(value), columns);
  }
  return out;
}

/** Every table actually in the database, with the columns it actually has. */
async function liveTables(): Promise<Map<string, Set<string>>> {
  const result = await db.execute<{ table_name: string; column_name: string }>(
    sql`SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'`,
  );
  const out = new Map<string, Set<string>>();
  for (const row of result.rows) {
    // drizzle-kit's own bookkeeping tables are not part of the app schema and
    // must never be counted as drift.
    if (row.table_name.startsWith("__")) continue;
    if (!out.has(row.table_name)) out.set(row.table_name, new Set());
    out.get(row.table_name)!.add(row.column_name);
  }
  return out;
}

async function rowCount(table: string): Promise<number> {
  const result = await db.execute<{ count: string }>(
    sql`SELECT COUNT(*)::text AS count FROM ${sql.identifier(table)}`,
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function main(): Promise<number> {
  const wanted = schemaTables();
  const live = await liveTables();

  const newTables: string[] = [];
  const newColumns: string[] = [];
  const blockers: string[] = [];

  for (const [table, columns] of wanted) {
    const liveColumns = live.get(table);
    if (!liveColumns) {
      newTables.push(table);
      continue;
    }
    for (const [name, spec] of columns) {
      if (liveColumns.has(name)) continue;
      // A NOT NULL column with no default cannot be added to a table that
      // already holds rows — Postgres rejects it, and push would fail
      // halfway through the diff. Give it a default or make it nullable.
      if (spec.notNull && !spec.hasDefault && (await rowCount(table)) > 0) {
        blockers.push(
          `${table}.${name} is NOT NULL with no default, and ${table} already has rows — ` +
            `add a default or make the column nullable`,
        );
        continue;
      }
      newColumns.push(`${table}.${name}`);
    }
  }

  // The destructive half of the diff. A rename shows up here as a leftover
  // column plus an added one, which is exactly the case that must not be
  // applied unattended.
  for (const [table, liveColumns] of live) {
    const columns = wanted.get(table);
    if (!columns) {
      blockers.push(`table "${table}" exists in the database but not in the schema — push would DROP it`);
      continue;
    }
    for (const name of liveColumns) {
      if (!columns.has(name)) {
        blockers.push(
          `column "${table}.${name}" exists in the database but not in the schema — push would DROP it ` +
            `(a rename looks exactly like this)`,
        );
      }
    }
  }

  if (blockers.length > 0) {
    console.error("\nDatabase schema needs a decision — nothing was applied.\n");
    for (const blocker of blockers) console.error(`  ✗ ${blocker}`);
    if (newTables.length || newColumns.length) {
      console.error("\n  Also pending (additive, held back until the above is resolved):");
      for (const t of newTables) console.error(`    + table ${t}`);
      for (const c of newColumns) console.error(`    + column ${c}`);
    }
    console.error(
      "\nReview the change, then apply it deliberately with:\n" +
        "  pnpm --filter db push\n" +
        "Prefer adding a new column over renaming or retyping one — see the\n" +
        "sectionsV2 comment in lib/db/src/schema/contracts.ts for the precedent.\n",
    );
    return 1;
  }

  if (newTables.length === 0 && newColumns.length === 0) {
    return 0; // Schema and database agree; say nothing.
  }

  console.log("\nApplying additive schema changes to the database:");
  for (const t of newTables) console.log(`  + table ${t}`);
  for (const c of newColumns) console.log(`  + column ${c}`);

  // Captured rather than inherited: drizzle-kit draws an animated spinner,
  // and those escape sequences are unreadable once this output is relayed
  // through a hook. Its detail is only worth showing when it fails.
  //
  // stdin is closed rather than inherited. drizzle-kit asks interactive
  // questions about parts of the diff it will not decide alone ("this table
  // has rows — truncate it?"), and with a live stdin under a hook there is
  // nobody to answer: it waits, gives up, and **exits 0 having applied
  // nothing**. Closing stdin makes it fail fast instead of appearing to
  // succeed. The verification below is what actually catches it either way.
  const push = spawnSync("pnpm", ["--filter", "db", "push"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const pushOutput = `${push.stdout ?? ""}${push.stderr ?? ""}`.trim();
  if (push.status !== 0) {
    console.error("\ndrizzle-kit push failed — the changes above were not applied.");
    console.error(pushOutput);
    return 1;
  }

  // **Verify rather than trust.** A zero exit code from drizzle-kit does not
  // mean the diff was applied: when it stops on an interactive prompt it
  // still exits 0, and this script used to report success on every run while
  // nothing whatsoever reached the database. That is the exact failure this
  // script exists to prevent, so the only safe check is to look.
  const after = await liveTables();
  const missingTables = newTables.filter((t) => !after.has(t));
  const missingColumns = newColumns.filter((c) => {
    const [table, column] = c.split(".");
    return !after.get(table!)?.has(column!);
  });

  if (missingTables.length > 0 || missingColumns.length > 0) {
    console.error(
      "\ndrizzle-kit push reported success but the database did not change." +
        "\nStill missing:",
    );
    for (const t of missingTables) console.error(`  + table ${t}`);
    for (const c of missingColumns) console.error(`  + column ${c}`);
    console.error(
      "\nThis usually means push stopped on a question it would not answer " +
        "alone —\noften an unrelated pending change on another table. Run it " +
        "yourself to see\nthe prompt and answer it:\n\n  pnpm --filter db push\n",
    );
    if (pushOutput) {
      console.error("drizzle-kit said:\n" + pushOutput + "\n");
    }
    return 1;
  }

  console.log("\nDatabase is up to date with the schema.\n");
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    // Never leave the caller guessing: an unreachable database is a different
    // problem from a schema that needs review, and reads differently here.
    console.error("\nCould not check the database schema:", err?.message ?? err);
    console.error(
      "Is APP_DATABASE_URL (or DATABASE_URL) set and the database reachable?\n",
    );
    process.exit(1);
  });
