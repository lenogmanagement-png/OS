import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const directory = await mkdtemp(
  path.join(tmpdir(), "lenog-facility-request-tests-"),
);
try {
  const outfile = path.join(directory, "facility.test.cjs");
  await build({
    entryPoints: [
      path.join(import.meta.dirname, "src/routes/facilityRequests.test.ts"),
    ],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
    loader: { ".html": "text" },
    external: ["pg-native"],
    plugins: [
      {
        name: "isolate-database-and-uploads",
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
          build.onLoad({ filter: /api-server\/src\/lib\/paths\.ts$/ }, () => ({
            contents: `export const ARTIFACT_ROOT = ${JSON.stringify(directory)};
          export function uploadDir() { return ARTIFACT_ROOT; }`,
            loader: "js",
          }));
        },
      },
    ],
  });
  const result = spawnSync(process.execPath, ["--test", outfile], {
    cwd: path.resolve(import.meta.dirname, "../.."),
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "production",
      LOG_LEVEL: "silent",
      DATABASE_URL: "postgresql://unused:unused@127.0.0.1:1/unused",
      APP_DATABASE_URL: "",
      PROD_DATABASE_URL: "",
    },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(directory, { recursive: true, force: true });
}
