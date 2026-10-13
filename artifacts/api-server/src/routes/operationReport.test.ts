import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import type { AddressInfo } from "node:net";
import express from "express";
import type { PublicUser } from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import operationReportRouter from "./operationReport";

const originalReport = readFileSync(
  resolve("operation-report-test/Departmental_OKR_Report (1).html"),
);

test("the original backup is intact and only print CSS has changed", () => {
  const backup = readFileSync(
    resolve("operation-report-test/Departmental_OKR_Report.original.html"),
  );
  assert.equal(
    createHash("sha256").update(backup).digest("hex"),
    "b2e7b38832a4289dfe1a83062565323e9f6ba2a82c56ae05cddedb9220378b69",
  );
  const printBlock = /@media print\{[\s\S]*?\n\}/g;
  for (const source of [backup.toString(), originalReport.toString()]) {
    assert.equal(source.match(printBlock)?.length, 1);
  }
  assert.equal(
    originalReport.toString().replace(printBlock, ""),
    backup.toString().replace(printBlock, ""),
    "screen CSS, HTML, data and JavaScript must remain byte-identical",
  );
});

function approvedUser(overrides: Partial<PublicUser> = {}): PublicUser {
  return {
    id: 1,
    role: "user",
    status: "approved",
    moduleAccess: [],
    moduleViewOnly: [],
    ...overrides,
  } as PublicUser;
}

// Use the real session/module guards with in-memory identities. No login,
// database writes or test authentication hooks are added to the application.
async function requestAs(user?: PublicUser, method = "GET") {
  const app = express();
  app.use((req, _res, next) => {
    req.user = user;
    next();
  });
  app.use("/api", requireAuth, operationReportRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  try {
    const address = server.address() as AddressInfo;
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/operation-report/document`,
      { method },
    );
    return {
      status: response.status,
      headers: response.headers,
      body: Buffer.from(await response.arrayBuffer()),
    };
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test("anonymous requests cannot obtain the report", async () => {
  const response = await requestAs();
  assert.equal(response.status, 401);
  assert.doesNotMatch(response.body.toString(), /Departmental OKR Report/);
});

test("pending and rejected accounts cannot obtain the report", async () => {
  for (const status of ["pending", "rejected"]) {
    const response = await requestAs(
      approvedUser({ status, moduleAccess: ["operation_report"] }),
    );
    assert.equal(response.status, 403);
  }
});

test("another module grant or DC super admin role does not grant report access", async () => {
  for (const user of [
    approvedUser(),
    approvedUser({ moduleAccess: ["oebt", "facility_management"] }),
    approvedUser({ role: "dc_super_admin" }),
  ]) {
    const response = await requestAs(user);
    assert.equal(response.status, 403);
    assert.doesNotMatch(response.body.toString(), /Departmental OKR Report/);
  }
});

test("authorized users receive the original report bytes and protective headers", async () => {
  const response = await requestAs(
    approvedUser({ moduleAccess: ["operation_report"] }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, originalReport);
  assert.match(
    response.headers.get("content-type") || "",
    /^text\/html; charset=utf-8$/,
  );
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(
    response.headers.get("cross-origin-resource-policy"),
    "same-origin",
  );
  const policy = response.headers.get("content-security-policy") || "";
  assert.match(policy, /frame-ancestors 'self'/);
  assert.match(policy, /connect-src 'none'/);
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /form-action 'none'/);
  assert.match(policy, /img-src data:/);
});

test("view-only users may read and print the unchanged report", async () => {
  const response = await requestAs(
    approvedUser({
      moduleAccess: ["operation_report"],
      moduleViewOnly: ["operation_report"],
    }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, originalReport);
});

test("super admins and legacy unmanaged accounts retain existing access semantics", async () => {
  for (const user of [
    approvedUser({ role: "super_admin" }),
    approvedUser({ moduleAccess: null }),
  ]) {
    const response = await requestAs(user);
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, originalReport);
  }
});

test("HEAD requests enforce the same module permission", async () => {
  assert.equal((await requestAs(approvedUser(), "HEAD")).status, 403);
  const response = await requestAs(
    approvedUser({ moduleAccess: ["operation_report"] }),
    "HEAD",
  );
  assert.equal(response.status, 200);
  assert.equal(response.body.length, 0);
});
