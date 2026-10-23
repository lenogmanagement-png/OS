import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";

// The test stands up its own fake Lenog on 127.0.0.1. Build the environment
// from scratch so the workspace's real SSO secrets and database URLs never
// reach it; the database is never queried, the URL only satisfies the import.
async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const testDirectory = await mkdtemp(
  path.join(tmpdir(), "lenog-integration-tests-"),
);
try {
  const testFile = path.join(testDirectory, "lenog-integration.test.cjs");
  await build({
    entryPoints: [
      path.join(import.meta.dirname, "src/routes/lenogIntegration.test.ts"),
    ],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: testFile,
    loader: { ".html": "text" },
    external: ["pg-native"],
    // As in test-capa-read.mjs: keep upload directories in the temp folder
    // (paths.ts also needs import.meta, which a CJS bundle doesn't have).
    plugins: [
      {
        name: "isolate-upload-paths",
        setup(build) {
          build.onLoad({ filter: /api-server\/src\/lib\/paths\.ts$/ }, () => ({
            contents: `export const ARTIFACT_ROOT = ${JSON.stringify(testDirectory)};
          export function uploadDir() { return ARTIFACT_ROOT; }`,
            loader: "js",
          }));
        },
      },
    ],
  });
  const lenogPort = await freePort();
  const result = spawnSync(process.execPath, ["--test", testFile], {
    cwd: path.resolve(import.meta.dirname, "../.."),
    stdio: "inherit",
    env: {
      PATH: process.env.PATH,
      LANG: "C.UTF-8",
      NODE_ENV: "production",
      LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? "silent",
      APP_DATABASE_URL: "postgresql://unused:unused@127.0.0.1:1/unused",
      DATABASE_URL: "postgresql://unused:unused@127.0.0.1:1/unused",
      SSO_ISSUER: `http://127.0.0.1:${lenogPort}/api`,
      SSO_CLIENT_ID: "odos-test-client",
      SSO_CLIENT_SECRET: "test-secret-not-real",
      SSO_REDIRECT_URI: "https://odos.example/api/auth/sso/callback",
    },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(testDirectory, { recursive: true, force: true });
}
