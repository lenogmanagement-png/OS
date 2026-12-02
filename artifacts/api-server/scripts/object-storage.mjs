#!/usr/bin/env node
// Object Storage helper for uploaded files. Run from the Replit Shell.
//
//   pnpm --filter @workspace/api-server run storage:check
//     Confirms this Repl has an Object Storage bucket and that the app can
//     write, read and delete in it. Run this before publishing.
//
//   pnpm --filter @workspace/api-server run storage:migrate
//     Copies every uploaded file still sitting on local disk into the
//     bucket, so files uploaded before the switch keep working after the
//     next publish. Safe to run more than once: files already in the
//     bucket are skipped, and nothing on disk is deleted.
//
// Object names and local folders must match src/lib/upload-store.ts.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Storage } from "@google-cloud/storage";

const SIDECAR = "http://127.0.0.1:1106";
const REPLIT_ADC = {
  audience: "replit",
  subject_token_type: "access_token",
  token_url: `${SIDECAR}/token`,
  type: "external_account",
  credential_source: {
    url: `${SIDECAR}/credential`,
    format: { type: "json", subject_token_field_name: "access_token" },
  },
  universe_domain: "googleapis.com",
};

const apiServerDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const repoRoot = path.resolve(apiServerDir, "..", "..");

// The server resolves its upload folders from its working directory, which
// is the repo root when published and artifacts/api-server in development,
// so files may sit under either one.
const AREAS = {
  attachments: ["artifacts/api-server/uploads"],
  signatures: ["uploads/signatures"],
  leave: ["artifacts/api-server/uploads-leave"],
  timesheet: ["artifacts/api-server/uploads-timesheet"],
  overtime: ["artifacts/api-server/uploads-overtime"],
};

function fail(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

async function getBucket() {
  let bucketId = process.env.UPLOADS_BUCKET_ID;
  if (!bucketId) {
    let res;
    try {
      res = await fetch(`${SIDECAR}/object-storage/default-bucket`, {
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      fail(
        "Could not reach the Replit sidecar. Run this from the Replit Shell, not your own computer.",
      );
    }
    const body = res.ok ? await res.json().catch(() => ({})) : {};
    if (typeof body.bucketId !== "string" || !body.bucketId) {
      fail(
        "This Repl has no Object Storage bucket yet. Open the Object Storage tool in Replit, create a bucket, then run this again.",
      );
    }
    bucketId = body.bucketId;
  }
  const storage = new Storage({ credentials: REPLIT_ADC, projectId: "" });
  return { bucket: storage.bucket(bucketId), bucketId };
}

async function check() {
  const { bucket, bucketId } = await getBucket();
  console.log(`Bucket: ${bucketId}`);
  const key = `uploads/_healthcheck/${Date.now()}.txt`;
  const text = `odos storage check ${new Date().toISOString()}`;
  const file = bucket.file(key);
  try {
    await file.save(Buffer.from(text), {
      resumable: false,
      contentType: "text/plain",
    });
    console.log("✓ write");
    const [back] = await file.download();
    if (back.toString() !== text) fail("read back different content");
    console.log("✓ read");
    await file.delete();
    console.log("✓ delete");
  } catch (err) {
    fail(`Storage check failed: ${err?.message ?? err}`);
  }
  console.log("\nObject Storage is ready. Uploads will be saved there.\n");
}

async function migrate() {
  const { bucket, bucketId } = await getBucket();
  console.log(`Bucket: ${bucketId}\n`);
  let copied = 0;
  let skipped = 0;
  let failed = 0;
  for (const [area, rels] of Object.entries(AREAS)) {
    const dirs = new Set();
    for (const rel of rels) {
      dirs.add(path.join(repoRoot, rel));
      dirs.add(path.join(apiServerDir, rel));
    }
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      const names = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isFile())
        .map((d) => d.name);
      if (names.length === 0) continue;
      console.log(`${area}: ${names.length} file(s) in ${path.relative(repoRoot, dir) || "."}`);
      for (const name of names) {
        const key = `uploads/${area}/${name}`;
        try {
          const [exists] = await bucket.file(key).exists();
          if (exists) {
            skipped++;
            continue;
          }
          await bucket.upload(path.join(dir, name), {
            destination: key,
            resumable: false,
          });
          copied++;
        } catch (err) {
          failed++;
          console.error(`  ✗ ${name}: ${err?.message ?? err}`);
        }
      }
    }
  }
  console.log(
    `\nCopied ${copied}, already in bucket ${skipped}, failed ${failed}. Local files were left in place.\n`,
  );
  if (failed > 0) process.exit(1);
}

const command = process.argv[2];
if (command === "check") await check();
else if (command === "migrate") await migrate();
else fail("Usage: object-storage.mjs <check|migrate>");
