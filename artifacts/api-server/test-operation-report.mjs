import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Bundle the real route and HTML loader just as the API build does. Keep
// private test artifacts outside the frontend's development workspace.
const testDirectory = await mkdtemp(
  path.join(tmpdir(), "lenog-operation-report-tests-"),
);
try {
  const testFile = path.join(testDirectory, "operation-report.test.cjs");
  await build({
    entryPoints: [
      path.join(import.meta.dirname, "src/routes/operationReport.test.ts"),
    ],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: testFile,
    loader: { ".html": "text" },
    external: ["pg-native"],
  });
  const result = spawnSync(process.execPath, ["--test", testFile], {
    cwd: path.resolve(import.meta.dirname, "../.."),
    stdio: "inherit",
    // The module constructs a Pool, but the guards under test use only
    // in-memory identities and never query it. No real database is required.
    env: {
      ...process.env,
      DATABASE_URL:
        process.env.DATABASE_URL ||
        "postgresql://unused:unused@127.0.0.1:1/unused",
    },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(testDirectory, { recursive: true, force: true });
}
