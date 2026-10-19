import { build } from "esbuild";
import { mkdtemp, rm, appendFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// A fresh, private PostgreSQL cluster with synthetic fixtures only. Never read
// workspace database URLs, identity secrets, or production credentials.
const directory = await mkdtemp(path.join(tmpdir(), "lenog-capa-read-"));
const dataDirectory = path.join(directory, "pg");
const environment = {
  PATH: process.env.PATH,
  LANG: "C.UTF-8",
  NODE_ENV: "production",
  LOG_LEVEL: "silent",
};
function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    env: environment,
    encoding: "utf8",
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} failed: ${result.stderr || result.stdout}`);
  return result;
}
let started = false;
try {
  run("initdb", [
    "-D",
    dataDirectory,
    "--auth=trust",
    "--no-locale",
    "--encoding=UTF8",
  ]);
  await appendFile(
    path.join(dataDirectory, "postgresql.conf"),
    `
listen_addresses = ''
unix_socket_directories = '${directory.replaceAll("'", "''")}'
unix_socket_permissions = 0700
fsync = off
`,
  );
  run("pg_ctl", [
    "-D",
    dataDirectory,
    "-l",
    path.join(directory, "postgres.log"),
    "-w",
    "start",
  ]);
  started = true;
  const connection = new URL(
    `postgresql://${encodeURIComponent(userInfo().username)}@localhost/postgres`,
  );
  connection.searchParams.set("host", directory);
  const outfile = path.join(directory, "capa-read.test.cjs");
  await build({
    entryPoints: [
      path.join(import.meta.dirname, "src/routes/capaRead.test.ts"),
    ],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
    loader: { ".html": "text" },
    external: ["pg-native"],
    plugins: [
      {
        name: "isolate-upload-paths",
        setup(build) {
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
      ...environment,
      APP_DATABASE_URL: connection.href,
      DATABASE_URL: connection.href,
      CAPA_TEST_SOCKET: directory,
    },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (started)
    run("pg_ctl", ["-D", dataDirectory, "-m", "immediate", "-w", "stop"]);
  await rm(directory, { recursive: true, force: true });
}
