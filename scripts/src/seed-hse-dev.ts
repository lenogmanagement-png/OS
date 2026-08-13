/**
 * Seeds the HSE MS reference dataset into a **development** database.
 *
 * ─── This must never run against production ──────────────────────────────
 *
 * The figures it loads come from `attached_assets/hse_dashboard.jsx`, the
 * prototype this module was specified from. Some of them are real (the
 * Book1.xlsx manhours); others that file explicitly labels estimates. Mixing
 * either into the live system would put numbers in front of people who have no
 * way to tell them apart from figures their own team entered.
 *
 * Three independent guards therefore have to pass before a single row is
 * written, and each one alone is enough to stop it:
 *
 *   1. DATABASE_URL must point at localhost / 127.0.0.1.
 *   2. The target must have no rows in `users` — production has real staff
 *      accounts, a fresh dev database has none.
 *   3. HSE_SEED_CONFIRM=yes must be set explicitly.
 *
 * Run it against a throwaway local Postgres, never against the deployed one:
 *
 *   DATABASE_URL=postgresql://dev@localhost:55432/hse_dev \
 *   HSE_SEED_CONFIRM=yes pnpm --filter @workspace/scripts run seed:hse-dev
 *
 * Data is read out of the prototype at run time rather than copied into this
 * repo, so there is exactly one copy of it and no chance of the two drifting.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

const REFERENCE_FILE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../attached_assets/hse_dashboard.jsx",
);

// ─── Guards ────────────────────────────────────────────────────────────────

function refuse(reason: string): never {
  console.error(`\nRefusing to seed: ${reason}\n`);
  process.exit(1);
}

const url = process.env["DATABASE_URL"] ?? "";
if (!url) refuse("DATABASE_URL is not set.");

let host: string;
try {
  host = new URL(url).hostname;
} catch {
  refuse("DATABASE_URL could not be parsed.");
}
if (host !== "localhost" && host !== "127.0.0.1") {
  refuse(
    `DATABASE_URL points at "${host}", not localhost. This dataset is for a ` +
      `local development database only and must never reach the deployed system.`,
  );
}

if (process.env["HSE_SEED_CONFIRM"] !== "yes") {
  refuse("HSE_SEED_CONFIRM=yes is required to confirm this is a dev database.");
}

const rowsOf = (r: any) => (r.rows ?? r) as any[];

const [userCount] = rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM users`));
if ((userCount?.n ?? 0) > 0) {
  refuse(
    `the target database has ${userCount.n} row(s) in "users". A development ` +
      `database should have none — this looks like a real system.`,
  );
}

// ─── Read the prototype's data ─────────────────────────────────────────────

const source = readFileSync(REFERENCE_FILE, "utf8");

/**
 * Pulls one `const NAME = [...]` array literal out of the prototype and
 * evaluates it. The file is JavaScript, so the literal is valid input to
 * `Function`; only the array body is evaluated, never the React around it.
 */
function extractArray<T = any>(name: string): T[] {
  const start = source.indexOf(`const ${name} = [`);
  if (start < 0) throw new Error(`Could not find ${name} in the reference file`);
  const open = source.indexOf("[", start);
  let depth = 0;
  let end = -1;
  let inStr: string | null = null;
  for (let i = open; i < source.length; i++) {
    const ch = source[i]!;
    const prev = source[i - 1];
    if (inStr) {
      if (ch === inStr && prev !== "\\") inStr = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") { inStr = ch; continue; }
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  if (end < 0) throw new Error(`Unbalanced array literal for ${name}`);
  // eslint-disable-next-line no-new-func
  return new Function(`return ${source.slice(open, end + 1)}`)() as T[];
}

function extractObject<T = any>(name: string): T {
  const start = source.indexOf(`const ${name} = {`);
  if (start < 0) throw new Error(`Could not find ${name} in the reference file`);
  const open = source.indexOf("{", start);
  let depth = 0;
  let end = -1;
  let inStr: string | null = null;
  for (let i = open; i < source.length; i++) {
    const ch = source[i]!;
    const prev = source[i - 1];
    if (inStr) {
      if (ch === inStr && prev !== "\\") inStr = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") { inStr = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  if (end < 0) throw new Error(`Unbalanced object literal for ${name}`);
  // eslint-disable-next-line no-new-func
  return new Function(`return ${source.slice(open, end + 1)}`)() as T;
}

const LOCS = extractArray<string>("LOCS");
const PROJ_MAP = extractObject<Record<string, string[]>>("PROJ_MAP");
const RAW = extractArray<any>("RAW");
const INCIDENT_REC = extractArray<any>("INCIDENT_REC");
const AUDIT_REC = extractArray<any>("AUDIT_REC");
const RISK_DATA = extractArray<any>("RISK_DATA");
const PPE_STOCK_BASE = extractArray<any>("PPE_STOCK_BASE");
const PPE_ISSUANCE_REAL = extractArray<any>("PPE_ISSUANCE_REAL");
const PM_MODULES = extractArray<any>("PM_MODULES");
const MATRIX_ROLES = extractArray<string>("MATRIX_ROLES");
const MATRIX_DATA = extractArray<any>("MATRIX_DATA");

console.log(
  `Read from prototype: ${LOCS.length} locations, ${RAW.length} year/location rollups, ` +
    `${INCIDENT_REC.length} incidents, ${AUDIT_REC.length} inspections, ` +
    `${RISK_DATA.length} risks, ${PPE_STOCK_BASE.length} PPE items, ` +
    `${PPE_ISSUANCE_REAL.length} PPE holdings, ${PM_MODULES.length} training modules.`,
);

// ─── Seed ──────────────────────────────────────────────────────────────────

console.log("\nSeeding…");

// Locations and projects
const locIds = new Map<string, number>();
for (const [i, name] of LOCS.entries()) {
  const [row] = rowsOf(
    await db.execute(sql`
      INSERT INTO hse_locations (name, code, sort_order)
      VALUES (${name}, ${name.split(" ")[0]}, ${i})
      ON CONFLICT (name) DO UPDATE SET sort_order = EXCLUDED.sort_order
      RETURNING id
    `),
  );
  locIds.set(name, row.id);
}
for (const [loc, projects] of Object.entries(PROJ_MAP)) {
  for (const p of projects) {
    await db.execute(sql`
      INSERT INTO hse_projects (location_id, name)
      VALUES (${locIds.get(loc)!}, ${p})
    `);
  }
}
console.log(`  locations: ${locIds.size}`);

/**
 * The prototype holds manhours as one number per year and location; the table
 * stores them per month. Spread evenly across the months the rollup's `days`
 * field implies, so the yearly total still reconciles exactly — the remainder
 * goes on the first month rather than being rounded away.
 */
let mhRows = 0;
for (const r of RAW) {
  const months = Math.max(1, Math.min(12, Math.round((r.days / 365) * 12)));
  const per = Math.floor(r.mh / months);
  const remainder = r.mh - per * months;
  for (let m = 1; m <= months; m++) {
    const value = per + (m === 1 ? remainder : 0);
    if (value <= 0) continue;
    await db.execute(sql`
      INSERT INTO safe_manhours (contract_id, location_id, year, month, workforce_type, manhours)
      VALUES (NULL, ${locIds.get(r.loc)!}, ${Number(r.y)}, ${m}, 'contract', ${value})
    `);
    mhRows++;
  }
}
console.log(`  safe_manhours: ${mhRows}`);

// Incidents
const MONTHS: Record<string, number> = {
  Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6,
  Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12,
};
function parseDate(s: string, fallbackYear: string): string {
  // "08 Feb 2023" or "02 Oct"
  const parts = s.trim().split(/\s+/);
  const d = Number(parts[0]);
  const mo = MONTHS[parts[1] ?? ""] ?? 1;
  const y = parts[2] ? Number(parts[2]) : Number(fallbackYear);
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

for (const r of INCIDENT_REC) {
  await db.execute(sql`
    INSERT INTO incident_register
      (reference_no, incident_date, incident_type, location, location_id,
       severity, description, investigator, status)
    VALUES (${r.id}, ${parseDate(r.date, r.y)}, ${r.type}, ${r.loc},
            ${locIds.get(r.loc) ?? null}, ${r.sev}, ${r.desc}, ${r.inv}, ${r.status})
  `);
}
console.log(`  incident_register: ${INCIDENT_REC.length}`);

// Inspections
for (const r of AUDIT_REC) {
  await db.execute(sql`
    INSERT INTO inspection_schedule
      (contract_id, inspection_date, type, work_activity, location, location_id,
       inspected_by, finding, result, case_status)
    VALUES (NULL, ${parseDate(r.date, r.y)}, ${r.type}, ${r.area}, ${r.loc},
            ${locIds.get(r.loc) ?? null}, ${r.pic}, ${r.finding}, 'Pass', 'closed')
  `);
}
console.log(`  inspection_schedule: ${AUDIT_REC.length}`);

/**
 * UAUC observations exist in the prototype only as counts per year and
 * location (safe acts / unsafe acts / unsafe conditions). Expanded into
 * individual rows so the table holds what it is actually shaped to hold, and
 * so the dashboard's grouping and closure figures have something real to work
 * from rather than a pre-aggregated total.
 */
let uaucRows = 0;
for (const r of RAW) {
  const classes: [string, number][] = [
    ["Safe Act", r.sa],
    ["Unsafe Act", r.ua],
    ["Unsafe Condition", r.uc],
  ];
  for (const [cls, count] of classes) {
    for (let i = 0; i < count; i++) {
      const month = (i % 12) + 1;
      await db.execute(sql`
        INSERT INTO uauc_reports
          (observation_date, company, reporter, activity_during_observation,
           location, location_id, observation, classification, status)
        VALUES (${`${r.y}-${String(month).padStart(2, "0")}-15`}, 'Lenog',
                'Site HSE', 'Routine site walkabout',
                ${r.loc}, ${locIds.get(r.loc)!},
                ${`${cls} observation recorded at ${r.loc}`}, ${cls}, 'Closed')
      `);
      uaucRows++;
    }
  }
}
console.log(`  uauc_reports: ${uaucRows}`);

// Risk register
for (const r of RISK_DATA) {
  await db.execute(sql`
    INSERT INTO hse_risk_register (ref, activity, hazard, likelihood, severity, status)
    VALUES (${r.id}, ${r.act}, ${r.haz}, ${r.l}, ${r.s}, ${r.status.toLowerCase()})
    ON CONFLICT (ref) DO NOTHING
  `);
}
console.log(`  hse_risk_register: ${RISK_DATA.length}`);

// PPE — items, then one receipt per item covering everything ever received.
const itemIds = new Map<string, number>();
for (const [i, it] of PPE_STOCK_BASE.entries()) {
  const [row] = rowsOf(
    await db.execute(sql`
      INSERT INTO hse_ppe_items (name, unit, min_stock, reorder_level, unit_cost, sort_order)
      VALUES (${it.item}, ${it.unit}, ${it.min}, ${it.reorder}, ${it.cost}, ${i})
      ON CONFLICT (name) DO UPDATE SET min_stock = EXCLUDED.min_stock
      RETURNING id
    `),
  );
  itemIds.set(it.item, row.id);
  await db.execute(sql`
    INSERT INTO hse_ppe_receipts (item_id, received_date, quantity, total_cost, remark)
    VALUES (${row.id}, '2025-01-01', ${it.recv}, ${it.recv * it.cost},
            'Opening receipt seeded from the HSE prototype')
  `);
}
console.log(`  hse_ppe_items: ${itemIds.size} (with opening receipts)`);

let issued = 0;
for (const r of PPE_ISSUANCE_REAL) {
  const itemId = itemIds.get(r.i);
  if (!itemId) continue; // an item the catalogue does not carry
  await db.execute(sql`
    INSERT INTO hse_ppe_issuance
      (item_id, location_id, holder_name, role, brand, size, issued_date,
       quantity, condition, remark)
    VALUES (${itemId}, ${locIds.get(r.l) ?? null}, ${r.n}, ${r.r}, ${r.b},
            ${r.s}, ${r.d}, ${r.q}, ${r.c}, ${r.k || null})
  `);
  issued++;
}
console.log(`  hse_ppe_issuance: ${issued}`);

// Training modules and the role requirement matrix
const moduleIds: number[] = [];
for (const [i, m] of PM_MODULES.entries()) {
  const [row] = rowsOf(
    await db.execute(sql`
      INSERT INTO hse_training_modules (name, short_name, group_name, sort_order)
      VALUES (${m.k}, ${m.s}, ${m.g}, ${i})
      ON CONFLICT (name) DO UPDATE SET short_name = EXCLUDED.short_name
      RETURNING id
    `),
  );
  moduleIds.push(row.id);
}

let reqs = 0;
for (const row of MATRIX_DATA) {
  for (const [i, cell] of row.row.entries()) {
    if (cell !== "C" && cell !== "O") continue;
    const moduleId = moduleIds[i];
    if (moduleId == null) continue;
    await db.execute(sql`
      INSERT INTO hse_training_requirements (role, module_id, requirement)
      VALUES (${row.role}, ${moduleId}, ${cell})
      ON CONFLICT (role, module_id) DO UPDATE SET requirement = EXCLUDED.requirement
    `);
    reqs++;
  }
}
console.log(`  hse_training_modules: ${moduleIds.length}`);
console.log(`  hse_training_requirements: ${reqs} across ${MATRIX_ROLES.length} roles`);

console.log("\nDone. This data exists only in the database you just pointed at.");
process.exit(0);
