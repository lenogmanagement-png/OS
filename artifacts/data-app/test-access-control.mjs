// Run against a locally built preview. All APIs are intercepted with fixtures;
// this suite never signs into LOS or reads/writes a real database.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.OPS_TEST_URL || "http://127.0.0.1:4182";
const modules = [
  ["contract_management", "Contract Management", "/dashboard"],
  ["hr_administration", "HR Contract Administration", "/admin/manpower-database"],
  ["oebt", "OEBT", "/oebt/improvement-plans"],
  ["operation_report", "Operation Report", "/operation-report"],
  ["facility_management", "Facility Management", "/facility/bookings"],
  ["system", "System", "/activity"],
];
const account = (overrides = {}) => ({
  id: 11, firstName: "Fixture", lastName: "Employee", email: "fixture@example.invalid",
  companyType: "lenog", department: "Operation", role: "user", status: "approved",
  moduleAccess: [], moduleViewOnly: [], approvedAt: null, createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z", ...overrides,
});
let browser;
before(async () => { browser = await chromium.launch({ headless: true, executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--no-sandbox"] }); });
after(async () => { await browser?.close(); });

async function fixture(user = account()) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const state = { user, saved: structuredClone(user), users: [], requests: [], meCount: 0, meError: false,
    delayMe: null, failSave: false, delaySave: null, saves: 0, errors: [] };
  const page = await context.newPage();
  page.on("pageerror", (error) => state.errors.push(error.message));
  await context.route("**/socket.io/**", (route) => route.abort());
  await context.route("https://fonts.**/*", (route) => route.abort());
  await context.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url()); const path = url.pathname;
    state.requests.push([req.method(), path]);
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/auth/me") {
      state.meCount++;
      const snapshot = structuredClone(state.user);
      if (state.delayMe) await state.delayMe;
      if (state.meError) return route.abort("failed");
      return snapshot ? json({ user: snapshot }) : json({ error: "Not authenticated" }, 401);
    }
    if (path === "/api/auth/logout") { state.user = null; return json({ ok: true }); }
    if (path === "/api/auth/sso/config") return json({ enabled: true, portalUrl: "https://portal.example.invalid/app" });
    if (path === "/api/auth/dev-login/config") return json({ enabled: false });
    if (path === "/api/auth/sso/start") {
      state.user = structuredClone(state.saved);
      return route.fulfill({ status: 302, headers: { location: "/" } });
    }
    if (path === "/api/notifications") return json({ modules: [], items: [] });
    if (path === "/api/workspace/tasks") return json({ categories: [] });
    if (path === "/api/account/profile") return json({ ...state.user, effectiveModules: state.user.moduleAccess || modules.map((m) => m[0]), signature: null, reportingManager: null });
    if (path === "/api/admin/users") {
      const status = url.searchParams.get("status");
      return json(state.users.filter((u) => !status || u.status === status));
    }
    if (path.endsWith("/module-access") && req.method() === "PATCH") {
      state.saves++;
      if (state.delaySave) await state.delaySave;
      if (state.failSave) return json({ error: "Fixture save rejected" }, 500);
      const id = Number(path.split("/")[4]);
      const u = state.users.find((u) => u.id === id);
      Object.assign(u, req.postDataJSON());
      return json(u);
    }
    if (path === "/api/operation-report/document") return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Fixture Report</title><p>Report fixture</p>" });
    return json([]);
  });
  return { context, page, state };
}
const sidebar = (page) => page.locator('[data-slot="sidebar-content"]');
async function checkSidebar(page, allowed, admin = false) {
  await page.waitForSelector('[data-slot="sidebar-content"]');
  for (const [key, label] of modules) {
    const button = sidebar(page).getByRole("button", { name: label, exact: true });
    assert.equal(await button.count(), allowed.includes(key) ? 1 : 0, label);
  }
  assert.equal(await sidebar(page).getByRole("button", { name: "Admin", exact: true }).count(), admin ? 1 : 0);
}
async function loaded(page, path = "/account/profile") { await page.goto(base + path); await page.waitForSelector('[data-slot="sidebar-content"]'); }
async function eventually(predicate) {
  for (let n = 0; n < 100; n++) { if (await predicate()) return; await new Promise((r) => setTimeout(r, 50)); }
  assert.fail("Condition did not become true");
}

for (const [key, label, path] of modules) test(`${label}: a single grant shows only its module and survives reload`, async () => {
  const { context, page, state } = await fixture(account({ moduleAccess: [key] }));
  try {
    await loaded(page, path);
    await checkSidebar(page, [key]);
    assert.equal(await page.getByRole("heading", { name: "Module access required" }).count(), 0);
    await page.reload();
    await checkSidebar(page, [key]);
    assert.equal(await page.getByRole("heading", { name: "Module access required" }).count(), 0);
    assert.deepEqual(state.errors, []);
  } finally { await context.close(); }
});

test("all granted employee modules appear without ADMIN; super admin and DC boundaries are preserved", async () => {
  for (const [user, allowed, admin] of [
    [account({ moduleAccess: modules.map((m) => m[0]) }), modules.map((m) => m[0]), false],
    [account({ role: "super_admin" }), modules.map((m) => m[0]), true],
    [account({ role: "dc_super_admin" }), ["contract_management"], false],
    [account({ moduleAccess: null }), modules.map((m) => m[0]), false],
  ]) {
    const { context, page } = await fixture(user);
    try { await loaded(page); await checkSidebar(page, allowed, admin); }
    finally { await context.close(); }
  }
});

test("ungranted direct URLs render denial without requesting module data", async () => {
  const { context, page, state } = await fixture(account());
  try {
    for (const path of ["/dashboard", "/dashboard/srfs/pending", "/contracts", "/contracts/new", "/contracts/1", "/contracts/1/edit", "/weekly-progress", "/alignment-meeting-minute", "/board", "/performance", "/contact-depository", "/quotation-running-numbers", "/initial-quotation", "/initial-quotation/1", "/timesheet-mcs", "/activity", "/system/companies", "/admin/manpower-database", "/oebt/improvement-plans", "/facility/bookings", "/operation-report", "/admin/users"]) {
      state.requests = [];
      await loaded(page, path);
      await page.getByRole("heading", { name: "Module access required" }).waitFor();
      assert.ok(!state.requests.some(([, p]) => /^\/api\/(contracts|dashboard|contacts|initial-quotations|mcs|quotation-running-numbers|hr|oebt|facility|operation-report|activity|companies|workspace|admin\/users)/.test(p)), path);
    }
    assert.deepEqual(state.errors, []);
  } finally { await context.close(); }
});

test("LOS users with no grants land on their profile; other modules do not require Contract access", async () => {
  for (const [grants, target] of [[[], "/account/profile"], [["oebt"], "/oebt/improvement-plans"], [["hr_administration"], "/admin/manpower-database"]]) {
    const { context, page } = await fixture(account({ moduleAccess: grants }));
    try { await loaded(page, "/"); await eventually(() => new URL(page.url()).pathname === target); await checkSidebar(page, grants); }
    finally { await context.close(); }
  }
});

test("refresh, focus and periodic revalidation update grants and view-only without a logout", async () => {
  const { context, page, state } = await fixture(account({ moduleAccess: ["contract_management"] }));
  try {
    await loaded(page);
    state.user = account({ moduleAccess: ["oebt", "operation_report"], moduleViewOnly: ["oebt"] });
    await page.getByTitle("Refresh data on this page").click();
    await eventually(() => sidebar(page).getByRole("button", { name: "OEBT", exact: true }).count());
    await checkSidebar(page, ["oebt", "operation_report"]);
    await page.goto(base + "/oebt/improvement-plans");
    await page.getByText("View only.", { exact: true }).waitFor();
    state.user = account({ moduleAccess: ["facility_management"] });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await eventually(() => sidebar(page).getByRole("button", { name: "Facility Management", exact: true }).count());
    await page.getByRole("heading", { name: "Module access required" }).waitFor();
    await checkSidebar(page, ["facility_management"]);
    await page.clock.install();
    state.user = account({ moduleAccess: ["system"] });
    await page.clock.fastForward(61_000);
    await eventually(() => sidebar(page).getByRole("button", { name: "System", exact: true }).count());
    await checkSidebar(page, ["system"]);
    assert.deepEqual(state.errors, []);
  } finally { await context.close(); }
});

test("logout and portal re-entry reload saved grants; stale /me cannot undo logout", async () => {
  const { context, page, state } = await fixture(account({ moduleAccess: ["contract_management", "oebt"] }));
  try {
    await loaded(page);
    let release;
    state.delayMe = new Promise((r) => { release = r; });
    const before = state.meCount;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await eventually(() => state.meCount > before);
    await page.getByRole("button", { name: "Fixture Employee", exact: true }).click();
    await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
    await page.getByRole("button", { name: "Sign in with Lenog" }).waitFor();
    state.delayMe = null; release();
    assert.equal(await sidebar(page).count(), 0);
    await page.getByRole("button", { name: "Sign in with Lenog" }).click();
    await checkSidebar(page, ["contract_management", "oebt"]);
    assert.deepEqual(state.errors, []);
  } finally { await context.close(); }
});

test("temporary /me network failure preserves a signed-in user and can recover", async () => {
  const { context, page, state } = await fixture(account({ moduleAccess: ["oebt"] }));
  try {
    await loaded(page);
    state.meError = true;
    await page.getByTitle("Refresh data on this page").click();
    await page.getByText("Refresh failed", { exact: true }).waitFor();
    await checkSidebar(page, ["oebt"]);
    state.meError = false; state.user = account({ moduleAccess: ["system"] });
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await eventually(() => sidebar(page).getByRole("button", { name: "System", exact: true }).count());
    await checkSidebar(page, ["system"]);
  } finally { await context.close(); }
});

test("admin directory includes unassigned LOS accounts and saves exact grants without overlapping edits", async () => {
  const { context, page, state } = await fixture(account({ id: 2, role: "super_admin" }));
  state.users = [account({ id: 11, department: null, firstName: "Portal", lastName: "Newcomer", moduleAccess: [] })];
  try {
    await loaded(page, "/admin/users");
    await page.getByRole("tab", { name: "Approved", exact: true }).click();
    await page.getByText("Unassigned Department", { exact: true }).waitFor();
    await page.getByText("Portal Newcomer", { exact: true }).click();
    const dialog = page.getByRole("dialog");
    const access = (label) => dialog.locator("label").filter({ hasText: label }).getByRole("checkbox");
    let release;
    state.delaySave = new Promise((r) => { release = r; });
    await access("OEBT").click();
    await eventually(() => state.saves === 1);
    assert.equal(await access("System").isDisabled(), true);
    state.delaySave = null; release();
    await eventually(() => access("OEBT").isChecked());
    await eventually(async () => !(await access("System").isDisabled()));
    await access("Operation Report").click();
    await eventually(() => access("Operation Report").isChecked());
    assert.deepEqual(state.users[0].moduleAccess, ["oebt", "operation_report"]);
    await eventually(async () => !(await access("System").isDisabled()));
    state.failSave = true;
    await access("System").click();
    await page.getByText("Failed to update access", { exact: true }).waitFor();
    assert.equal(await access("System").isChecked(), false);
    await page.reload();
    await page.getByRole("tab", { name: "Approved", exact: true }).click();
    await page.getByText("Portal Newcomer", { exact: true }).click();
    assert.equal(await access("OEBT").isChecked(), true);
    assert.equal(await access("Operation Report").isChecked(), true);
    assert.equal(await access("System").isChecked(), false);
    assert.deepEqual(state.errors, []);
  } finally { await context.close(); }
});
