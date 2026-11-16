import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const directory = await mkdtemp(path.join(tmpdir(), "weekly-progress-tests-"));
try {
  const outfile = path.join(directory, "weekly-progress.test.cjs");
  await build({
    entryPoints: [path.join(import.meta.dirname, "src/lib/weeklyProgressCumulative.test.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
  });
  const result = spawnSync(process.execPath, ["--test", outfile], { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(directory, { recursive: true, force: true });
}
