// ICP to SRF link: real receiver and read routes against a disposable cluster.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";

const directory = await mkdtemp(path.join(tmpdir(), "lenog-icp-srf-"));
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  LANG: "C.UTF-8",
  NODE_ENV: "production",
  LOG_LEVEL: "silent",
};
const reserve = net.createServer();
await new Promise((r) => reserve.listen(0, "127.0.0.1", r));
const port = reserve.address().port;
await new Promise((r) => reserve.close(r));
let started = false;
function run(command, args) {
  const result = spawnSync(command, args, { env, encoding: "utf8" });
  if (result.status !== 0)
    throw new Error(
      `${command}: ${result.error || result.stderr || result.stdout}`,
    );
}
try {
  run("initdb", [
    "-D",
    `${directory}/pg`,
    "-A",
    "trust",
    "--no-locale",
    "-U",
    "fixture",
  ]);
  run("pg_ctl", [
    "-D",
    `${directory}/pg`,
    "-l",
    `${directory}/pg.log`,
    "-o",
    `-h 127.0.0.1 -p ${port} -k ${directory}`,
    "-w",
    "start",
  ]);
  started = true;
  const outfile = `${directory}/icp.test.cjs`;
  await build({
    entryPoints: [path.join(import.meta.dirname, "test/icp-srf.test.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "cjs",
    loader: { ".html": "text" },
    external: ["pg-native"],
    plugins: [
      {
        name: "isolate-upload-paths",
        setup(b) {
          b.onLoad({ filter: /api-server\/src\/lib\/paths\.ts$/ }, () => ({
            contents: `export const ARTIFACT_ROOT = ${JSON.stringify(directory)};
          export function uploadDir() { return ARTIFACT_ROOT; }`,
            loader: "js",
          }));
        },
      },
      {
        name: "disposable-database-only",
        setup(b) {
          b.onLoad({ filter: /lib\/db\/src\/client\.ts$/ }, () => ({
            contents: `import pg from 'pg'; import { drizzle } from 'drizzle-orm/node-postgres';
          export const pool = new pg.Pool({connectionString: ${JSON.stringify(`postgresql://fixture@127.0.0.1:${port}/postgres`)}});
          export const db = drizzle(pool);`,
            loader: "js",
          }));
        },
      },
    ],
  });
  const result = spawnSync(process.execPath, ["--test", outfile], {
    env,
    stdio: "inherit",
    timeout: 60000,
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  try {
    if (started)
      run("pg_ctl", ["-D", `${directory}/pg`, "-m", "fast", "-w", "stop"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
