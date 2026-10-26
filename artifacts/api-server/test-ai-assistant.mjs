import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const directory = await mkdtemp(
  path.join(tmpdir(), "lenog-ai-assistant-tests-"),
);
try {
  await build({
    entryPoints: {
      assistant: path.join(
        import.meta.dirname,
        "src/routes/aiAssistant.test.ts",
      ),
      history: path.join(
        import.meta.dirname,
        "src/routes/aiAssistantHistory.test.ts",
      ),
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    outdir: directory,
    outExtension: { ".js": ".test.cjs" },
    external: ["pg-native"],
    plugins: [
      {
        name: "forbid-database-access",
        setup(build) {
          build.onLoad({ filter: /lib\/db\/src\/client\.ts$/ }, () => ({
            contents:
              "export const db = new Proxy({}, { get(_target, key) { const database = globalThis.__assistantHistoryDb; if (!database) throw new Error('Unexpected database access'); const value = database[key]; return typeof value === 'function' ? value.bind(database) : value; } });",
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
      path.join(directory, "assistant.test.cjs"),
      path.join(directory, "history.test.cjs"),
    ],
    {
      cwd: path.resolve(import.meta.dirname, "../.."),
      stdio: "inherit",
      env: { ...process.env, NODE_ENV: "production", LOG_LEVEL: "silent" },
    },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(directory, { recursive: true, force: true });
}
