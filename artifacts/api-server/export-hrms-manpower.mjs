import { build } from "esbuild";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

// One-time copy of ODOS's contract workers into HRMS (src/lib/hrmsExport.ts).
//   node export-hrms-manpower.mjs <output.json>
// Reads whichever database DATABASE_URL names — run it against the published
// one, read-only:
//   PGOPTIONS="-c default_transaction_read_only=on" DATABASE_URL="$PROD_DATABASE_URL" \
//     node artifacts/api-server/export-hrms-manpower.mjs tmp/odos-external-manpower.json
// The file holds NRICs and salaries: keep it in the gitignored tmp/, hand it
// to a super admin for HRMS's import, then delete it.
const out = process.argv[2];
if (!out) {
  console.error("Usage: node export-hrms-manpower.mjs <output.json>");
  process.exit(1);
}

const dir = await mkdtemp(path.join(tmpdir(), "hrms-export-"));
try {
  const entry = path.join(dir, "entry.ts");
  await writeFile(
    entry,
    `import { buildHrmsImport } from ${JSON.stringify(path.join(import.meta.dirname, "src/lib/hrmsExport.ts"))};
     export default buildHrmsImport;`,
  );
  // CommonJS, as the test runners bundle: pino needs __dirname.
  const bundle = path.join(dir, "export.cjs");
  await build({
    entryPoints: [entry],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: bundle,
    external: ["pg-native"],
    logLevel: "error",
  });
  // The logger only pretty-prints outside production, through a transport a
  // bundle can't load; plain JSON logs are fine for a one-off.
  process.env.NODE_ENV = "production";
  const { default: buildHrmsImport } = createRequire(import.meta.url)(bundle);
  const file = await buildHrmsImport();
  await writeFile(path.resolve(out), JSON.stringify(file, null, 2));
  console.log(`${file.records.length} records written to ${path.resolve(out)}`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
// The database pool would otherwise keep the process alive.
process.exit(0);
