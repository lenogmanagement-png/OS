import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const directory = await mkdtemp(path.join(tmpdir(), "lenog-manpower-tests-"));
try {
  await build({
    entryPoints: [
      path.join(import.meta.dirname, "src/routes/manpower.test.ts"),
      path.join(
        import.meta.dirname,
        "../../lib/db/src/manpower-contract-period.test.ts",
      ),
    ],
    bundle: true,
    platform: "node",
    format: "cjs",
    outdir: directory,
    outbase: path.resolve(import.meta.dirname, "../.."),
    outExtension: { ".js": ".cjs" },
    external: ["pg-native"],
    plugins: [
      {
        name: "isolated-database",
        setup(build) {
          build.onLoad({ filter: /lib\/db\/src\/client\.ts$/ }, () => ({
            contents: `export const db = new Proxy({}, {get(_target, key) {
          return (...args) => {
            const fake = globalThis.__opsTestDb;
            if (!fake || !fake[key]) throw new Error('Unexpected database access: ' + String(key));
            return fake[key](...args);
          };
        }});`,
            loader: "js",
          }));
        },
      },
    ],
  });
  const result = spawnSync(
    process.execPath,
    [
      "--test",
      path.join(directory, "artifacts/api-server/src/routes/manpower.test.cjs"),
      path.join(directory, "lib/db/src/manpower-contract-period.test.cjs"),
    ],
    {
      cwd: path.resolve(import.meta.dirname, "../.."),
      stdio: "inherit",
      env: {
        PATH: process.env.PATH,
        LANG: "C.UTF-8",
        NODE_ENV: "production",
        LOG_LEVEL: "silent",
      },
    },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(directory, { recursive: true, force: true });
}
