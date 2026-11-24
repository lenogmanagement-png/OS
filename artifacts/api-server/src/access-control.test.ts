import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import express from "express";
import apiRouter from "./routes";
import { requireAuth, requireModule, requireSuperAdmin, VIEW_ONLY_ERROR } from "./middlewares/auth";
import { CONTRACT_API_PATHS } from "./lib/module-routes";
import { OPS_MODULES, MODULE_KEYS, USER_ROLES, hasModuleAccess, hasAdminAccess, canWriteModule, defaultOpsPath } from "@workspace/db/permissions";
import type { PublicUser } from "@workspace/db";

const employee = (overrides: Partial<PublicUser> = {}): PublicUser => ({
  id: 11, firstName: "Test", lastName: "Employee", email: "test@example.invalid",
  role: "user", status: "approved", moduleAccess: [], moduleViewOnly: [],
  ...overrides,
} as PublicUser);

async function request(user: PublicUser | undefined, url: string, method = "GET", body?: unknown, sentinel = false) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = user; next(); });
  if (sentinel) {
    app.use("/api", requireAuth);
    for (const m of OPS_MODULES) {
      app.use(`/api/probe/${m.key}`, requireModule(m.key), (_req, res) => { res.json({ ok: true }); });
    }
    app.use("/api/probe/admin", requireSuperAdmin, (_req, res) => { res.json({ ok: true }); });
  } else app.use("/api", apiRouter);
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: err.message });
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${url}`, {
      method, headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.text(), headers: res.headers };
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
}

// Fake persistence is installed only by this isolated test entry point.
const setDb = (value?: unknown) => { (globalThis as any).__opsTestDb = value; };

test("policy matrix preserves grants, role boundaries, statuses and legacy NULL", () => {
  for (const role of USER_ROLES) for (const status of ["approved", "pending", "rejected"] as const) {
    for (const grants of [null, [], ...MODULE_KEYS.map((key) => [key])] as (string[] | null)[]) {
      const u = employee({ role, status, moduleAccess: grants });
      for (const key of MODULE_KEYS) {
        const owns = role === "super_admin" || (role === "dc_super_admin" && key === "contract_management") ||
          (role === "hse_super_admin" && key === "hse") || (role === "hr_super_admin" && key === "hrms");
        assert.equal(hasModuleAccess(u, key), status === "approved" && (owns || grants === null || grants.includes(key)));
        assert.equal(canWriteModule({ ...u, moduleViewOnly: [key] }, key), status === "approved" && owns);
      }
      assert.equal(hasAdminAccess(u), status === "approved" && role === "super_admin");
      assert.equal(hasModuleAccess(u, "admin"), hasAdminAccess(u));
    }
  }
  assert.equal(hasModuleAccess(undefined, "oebt"), false);
  assert.equal(hasModuleAccess({ ...employee(), moduleAccess: undefined } as any, "oebt"), false);
  assert.equal(defaultOpsPath(employee()), "/account/profile");
  for (const m of OPS_MODULES) assert.equal(defaultOpsPath(employee({ moduleAccess: [m.key] })), m.key === "contract_management" ? "/" : m.href);
});

test("real module middleware agrees with sidebar policy, including view-only and ADMIN", async () => {
  for (const m of OPS_MODULES) {
    const url = `/api/probe/${m.key}`;
    assert.equal((await request(undefined, url, "GET", undefined, true)).status, 401);
    assert.equal((await request(employee(), url, "GET", undefined, true)).status, 403);
    assert.equal((await request(employee({ moduleAccess: [m.key] }), url, "GET", undefined, true)).status, 200);
    const viewer = employee({ moduleAccess: [m.key], moduleViewOnly: [m.key] });
    assert.equal((await request(viewer, url, "HEAD", undefined, true)).status, 200);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const denied = await request(viewer, url, method, undefined, true);
      assert.equal(denied.status, 403); assert.match(denied.body, /view-only/);
    }
  }
  for (const role of USER_ROLES) {
    const result = await request(employee({ role, moduleAccess: [...MODULE_KEYS] }), "/api/probe/admin", "GET", undefined, true);
    assert.equal(result.status, role === "super_admin" ? 200 : 403);
  }
});

test("actual API denies every Contract path before uploads or database access", async () => {
  setDb();
  for (const prefix of CONTRACT_API_PATHS) for (const method of ["GET", "HEAD", "POST", "PATCH", "DELETE"]) {
    const denied = await request(employee(), `/api${prefix}`, method);
    assert.equal(denied.status, 403, `${method} ${prefix}: ${denied.body}`);
  }
  const viewer = employee({ moduleAccess: ["contract_management"], moduleViewOnly: ["contract_management"] });
  for (const path of ["/mcs/1/sign", "/mcs/1/cost/accept", "/contracts/1/attachments", "/manpower-timesheets/1/for-mcs", "/manpower-planner/1", "/document-revisions/1", "/direct-sor-lines/1", "/support-services-claim/1"]) {
    const denied = await request(viewer, `/api${path}`, "POST");
    assert.equal(denied.status, 403, path); assert.equal(JSON.parse(denied.body).error, VIEW_ONLY_ERROR);
  }
});

test("cost-plan writes require Contract write access before any database access", async () => {
  setDb();
  const path = "/api/contracts/42/support-services-cost-plan";
  assert.equal((await request(employee(), "/api/contracts/44/support-services-profitability")).status, 403);
  assert.equal((await request(employee(), path)).status, 403);
  const viewer = employee({ moduleAccess: ["contract_management"], moduleViewOnly: ["contract_management"] });
  assert.equal((await request(viewer, path, "PUT", {})).status, 403);
});

test("the workspace excludes closed contracts from every department's task queues", async () => {
  const rows = [
    { id: 1, parentContractId: null },
    { id: 2, parentContractId: 1, srfSubmission: "Complete", invoiceNo: "INV-2", mcsDocStatus: "Finalised" },
    { id: 3, parentContractId: 1, cancelled: true, srfSubmission: "Pending Invoice" },
    { id: 4, parentContractId: null, contractStartDate: "2000-01-01", contractEndDate: "2000-12-31" },
    { id: 5, parentContractId: 4, srfSubmission: "Pending Invoice" },
    { id: 6, parentContractId: 4, srfSubmission: "Complete", invoiceNo: "INV-6", mcsDocStatus: "Finalised" },
    { id: 7, parentContractId: null, contractStartDate: "2999-01-01" },
    { id: 8, parentContractId: 7, srfSubmission: "Complete", invoiceNo: "INV-8" },
    { id: 9, parentContractId: 4, poNo: "PO-9", poValue: "10", quotationValue: "10" },
    { id: 10, parentContractId: 4, poNo: "PO-10", poValue: "10", quotationValue: "10", jobCompleted: "Yes", mcsApproved: true },
  ];
  setDb({ select: () => ({ from: () => ({ where: async () => rows }) }) });
  try {
    const expected: Record<string, number[]> = {
      po_pending: [5, 6, 8],
      job_pending: [9],
      submission_pending: [10],
      mcs_approval: [6],
      quotation_pending: [5, 6, 8],
      invoice_pending: [5],
      payment_pending: [6, 8],
    };
    const roles = [
      { user: employee({ role: "dc_super_admin" }), keys: Object.keys(expected) },
      {
        user: employee({ department: "Operation", moduleAccess: ["contract_management"] }),
        keys: ["po_pending", "job_pending", "submission_pending"],
      },
      {
        user: employee({ department: "Finance", moduleAccess: ["contract_management"] }),
        keys: ["quotation_pending", "invoice_pending", "payment_pending"],
      },
    ];
    for (const { user, keys } of roles) {
      const result = await request(user, "/api/workspace/tasks");
      assert.equal(result.status, 200);
      const { categories } = JSON.parse(result.body) as {
        categories: { key: string; count: number; items: { id: number }[] }[];
      };
      assert.deepEqual(categories.map(({ key }) => key), keys);
      for (const category of categories) {
        assert.deepEqual(category.items.map(({ id }) => id), expected[category.key]);
        assert.equal(category.count, expected[category.key].length);
      }
    }
  } finally {
    setDb();
  }
});

test("all existing Contract router endpoints are covered by the API module gate", () => {
  const names = "supportServicesCostPlans contracts weeklyProgress dashboard attachments timesheets manpower manpowerPersonalDetails jctSignatures supportServicesSor supportServicesClaims directSor quotationRunningNumbers scheduleOfRates manpowerProposals srfManpower initialQuotations manpowerUtilisation contacts workspace documentRevisions transmittals".split(" ");
  let count = 0;
  for (const name of names) {
    const source = readFileSync(`artifacts/api-server/src/routes/${name}.ts`, "utf8");
    for (const match of source.matchAll(/router\.(?:get|post|put|patch|delete)\(\s*["']([^"']+)/g)) {
      assert.ok(CONTRACT_API_PATHS.some((prefix) => match[1] === prefix || match[1].startsWith(prefix + "/")), `${name}: ${match[1]}`);
      count++;
    }
  }
  assert.ok(count > 100);
});

test("actual other module APIs deny absent grants and ADMIN stays role-only", async () => {
  setDb();
  for (const path of ["/hr/manpower-database", "/hr/potential-manpower", "/hr/payroll-summary/months", "/hr/offer-letters", "/oebt/improvement-plans", "/oebt/improvement-images/1/file", "/oebt/capa", "/oebt/client-feedback", "/oebt/workload", "/facility/form-templates", "/facility/form-submissions", "/facility/resources", "/facility/bookings", "/operation-report/document", "/activity", "/admin/users", "/admin/user-profiles", "/admin/process-owners", "/auth/login-logs/summary", "/admin/signatures"]) {
    const result = await request(employee({ moduleAccess: ["contract_management"] }), `/api${path}`);
    assert.equal(result.status, 403, `${path}: ${result.body}`);
  }
  for (const user of [undefined, employee({ status: "pending" }), employee({ status: "rejected", role: "super_admin" })]) {
    assert.equal((await request(user, "/api/contracts")).status, user ? 403 : 401);
  }
});

test("shared endpoints keep their intended access independent of Contract grants", async () => {
  const emptyQuery: any = { orderBy: async () => [] };
  setDb({ select: () => ({ from: () => emptyQuery }) });
  assert.equal((await request(employee(), "/api/companies")).status, 200);
  assert.equal((await request(employee(), "/api/companies", "POST", {})).status, 403);
  assert.equal((await request(employee(), "/api/statutory/estimate")).status, 200);
  // Missing file is a validation response, proving the profile upload is not
  // incorrectly subject to Contract view-only restrictions.
  assert.equal((await request(employee({ moduleAccess: ["contract_management"], moduleViewOnly: ["contract_management"] }), "/api/signatures/me", "POST")).status, 400);
  setDb();
});

test("permission writes persist exact valid grants, reject typos and never grant ADMIN", async () => {
  const row = employee({ moduleAccess: ["contract_management"], passwordHash: "not-a-real-password" } as any);
  let writes = 0;
  setDb({
    select: () => ({ from: () => ({ where: async () => [row] }) }),
    update: () => ({ set: (patch: object) => ({ where: () => ({ returning: async () => { writes++; Object.assign(row, patch); return [row]; } }) }) }),
  });
  const admin = employee({ id: 2, role: "super_admin" });
  for (const key of ["admin", "OEBT", "operation_reports", "oebt:view"]) {
    assert.equal((await request(admin, "/api/admin/users/11/module-access", "PATCH", { moduleAccess: [key] })).status, 400);
  }
  assert.equal((await request(admin, "/api/admin/users/11/module-access", "PATCH", { moduleAccess: ["oebt"], moduleViewOnly: ["typo"] })).status, 400);
  assert.equal(writes, 0);
  assert.equal((await request(admin, "/api/admin/users/11/module-access", "PATCH", { moduleAccess: ["oebt", "oebt", "operation_report"], moduleViewOnly: ["oebt"] })).status, 200);
  assert.deepEqual(row.moduleAccess, ["oebt", "operation_report"]);
  assert.deepEqual(row.moduleViewOnly, ["oebt"]);
  assert.equal(row.role, "user");
  assert.equal((await request(admin, "/api/auth/me")).headers.get("cache-control"), "private, no-store");
  const persisted = JSON.parse((await request(row, "/api/auth/me")).body).user;
  assert.equal(hasModuleAccess(persisted, "oebt"), true);
  assert.equal(hasModuleAccess(persisted, "contract_management"), false);
  assert.equal((await request(admin, "/api/admin/users/11/module-access", "PATCH", { moduleAccess: [] })).status, 200);
  assert.deepEqual(row.moduleViewOnly, []);
  setDb();
});
