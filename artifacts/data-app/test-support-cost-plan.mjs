// All API data is intercepted. This suite never reads or changes real staff,
// contract, manpower or SRF records.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptySupportCostCategories, supportServicesProfitability } from "../../lib/db/src/supportServicesCostPlans.ts";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.OPS_TEST_URL || "http://127.0.0.1:4182";
const launch = () => chromium.launch({ headless: true, executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--no-sandbox"] });

async function fixture(browser, { sorType = "Support Services SoR", viewOnly = false, presenting = false, withSrf = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  const state = { plan: { contractId: 42, revision: 0, categories: emptySupportCostCategories() }, requests: [], errors: [] };
  const roster = [{ id: 1, contractId: 42, name: "Alex", position: "Technician", status: "Active" }, { id: 2, contractId: 42, name: "Sam", position: "Supervisor", status: "Active" }];
  if (withSrf) {
    const assigned = (person) => ({ manpowerId: person.id, name: person.name, position: person.position });
    state.plan.categories.operation = { checked: true, price: "100.00", manpower: roster.map(assigned) };
    state.plan.categories.ppe = { checked: true, price: "50.00", manpower: [assigned(roster[0])] };
  }
  const financials = () => supportServicesProfitability(state.plan.categories, [1, 2], 1000, "claim", { basicSalary: 8000, statutoryContribution: 260, overtimeCost: 700 });
  const srf = () => ({ id: 44, parentContractId: 42, sorType: "Fixed SoR", ctrNumber: "CTR-TEST", quotationNo: "Q-SRF", quotationValue: 10000, description: "Test SRF", srfReference: "SRF-COST-TEST", type: "Monthly Manpower", monthlyManpowerIds: [1, 2], invoiceNo: "INV-TEST", invoiceAmount: 10000, cost: 9000, miscCost: .1, totalCost: financials().totalCost, profit: financials().profit, margin: financials().margin, supportServicesFinancials: financials(), mcsClaimValue: 10000, invoiceStatus: "Draft", quotationRevisionHistory: [], invoiceRevisionHistory: [], manpowerRows: [] });
  await page.addInitScript((presenting) => { localStorage.setItem("client-presentation-mode", presenting ? "on" : "off"); }, presenting);
  page.on("pageerror", (error) => state.errors.push(error.message));
  await context.route("**/socket.io/**", (route) => route.abort());
  await context.route("https://fonts.**/*", (route) => route.abort());
  await context.route("**/api/**", (route) => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
    state.requests.push({ path, method, body: method === "PUT" ? request.postDataJSON() : null });
    const json = (value, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    if (path === "/api/auth/me") return json({ user: { id: 11, firstName: "Test", lastName: "Employee", role: "user", status: "approved", moduleAccess: ["contract_management"], moduleViewOnly: viewOnly ? ["contract_management"] : [] } });
    if (path === "/api/notifications") return json({ modules: [], items: [] });
    if (path === "/api/workspace/tasks") return json({ categories: [] });
    if (path === "/api/contracts/42") return json({ id: 42, parentContractId: null, sorType, ctrNumber: "CTR-TEST", quotationNo: "Q-TEST", description: "Test contract", contractStartDate: "2026-01-01", contractEndDate: "2026-12-31", contractOwners: [], sectionsV2: [], acvTopups: [], acv: 100000 });
    if (withSrf && path === "/api/contracts/42/children") return json([srf()]);
    if (withSrf && path === "/api/contracts/44") return json(srf());
    if (withSrf && path === "/api/contracts/44/invoice-stage") return json({ invoiceStatus: "Draft", invoiceRevision: 0, importedAt: null, jobCompletion: { label: "Claim", approved: false } });
    if (withSrf && path === "/api/contracts/44/documents/invoice") return json({ kind: "invoice", label: "Invoice", locked: false, status: "Draft", revision: 0, revisions: [] });
    if (withSrf && path === "/api/contracts/44/support-services-profitability") return json(financials());
    if (withSrf && path === "/api/support-services-claim/44") return json({ lines: [], total: 10000 });
    if (path === "/api/contracts/42/manpower") return json(roster);
    if (path === "/api/contracts/42/support-services-cost-plan") {
      if (method === "GET") return json(state.plan);
      const body = request.postDataJSON();
      if (viewOnly) return json({ error: "View only" }, 403);
      if (body.revision !== state.plan.revision) return json({ error: "This cost plan was updated by someone else. Reload the latest plan before saving." }, 409);
      state.plan = { contractId: 42, revision: state.plan.revision + 1, categories: Object.fromEntries(Object.entries(body.categories).map(([key, category]) => [key, { checked: category.checked, price: category.price == null ? null : Number(category.price).toFixed(2), manpower: category.manpowerIds.map((id) => { const person = roster.find((person) => person.id === id); return { manpowerId: person.id, name: person.name, position: person.position }; }) }])) };
      return json(state.plan);
    }
    return json([]);
  });
  await page.goto(`${base}/contracts/42#cost-planning`, { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: "Internal Analysis", exact: true }).waitFor({ state: presenting ? "hidden" : "visible" });
  if (sorType === "Support Services SoR" && !presenting) await page.getByRole("heading", { name: "Cost Planning", exact: true }).waitFor();
  return { page, state };
}

async function assign(page, category, name) {
  await page.getByRole("region", { name: category, exact: true }).getByRole("combobox", { name: `Add manpower to ${category}`, exact: true }).click();
  await page.getByRole("option", { name, exact: false }).click();
}

test("Support Services cost checklist saves prices and manpower per category without SRF writes", async () => {
  const browser = await launch();
  try {
    const { page, state } = await fixture(browser);
    const tabs = await page.getByRole("tab").allTextContents();
    assert.equal(tabs.indexOf("Cost Planning"), tabs.indexOf("Internal Analysis") + 1);
    const expected = ["Operation Cost", "PPE Cost", "Plant Entry Cost", "Male Cost", "Female Cost", "Miscellaneous Cost"];
    assert.deepEqual(await page.locator("[data-support-cost-plan] section").evaluateAll((elements) => elements.map((element) => element.getAttribute("aria-label"))), expected);
    const operation = page.getByRole("region", { name: "Operation Cost", exact: true });
    await operation.getByRole("checkbox").check();
    await operation.getByLabel("Price per manpower (RM)", { exact: true }).fill("250.50");
    await assign(page, "Operation Cost", "Alex");
    const ppe = page.getByRole("region", { name: "PPE Cost", exact: true });
    await ppe.getByRole("checkbox").check(); await ppe.getByLabel("Price per manpower (RM)", { exact: true }).fill("75");
    await assign(page, "PPE Cost", "Alex"); // same person may belong to multiple costs
    await page.getByRole("button", { name: "Save Cost Plan", exact: true }).click();
    await page.getByText("Cost plan saved", { exact: true }).first().waitFor();
    assert.equal(state.plan.categories.operation.price, "250.50");
    assert.equal(state.plan.categories.ppe.price, "75.00");
    assert.equal(state.plan.categories.operation.manpower[0].name, "Alex");
    assert.equal(state.plan.categories.ppe.manpower[0].name, "Alex");
    assert.ok(state.requests.filter((request) => request.method !== "GET").every((request) => request.path === "/api/contracts/42/support-services-cost-plan"));
    await operation.getByLabel("Price per manpower (RM)", { exact: true }).fill("300");
    await page.getByRole("tab", { name: "Internal Analysis", exact: true }).click();
    await page.getByRole("tab", { name: "Cost Planning", exact: true }).click();
    assert.equal(await operation.getByLabel("Price per manpower (RM)", { exact: true }).inputValue(), "300");
    await ppe.getByRole("button", { name: "Remove Alex from PPE Cost", exact: true }).click();
    await page.getByRole("button", { name: "Save Cost Plan", exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-support-cost-plan] input[type="number"]')?.value === "300.00");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Cost Planning", exact: true }).waitFor();
    assert.equal(await operation.getByLabel("Price per manpower (RM)", { exact: true }).inputValue(), "300.00");
    assert.equal(await operation.getByText("Alex", { exact: true }).count(), 1);
    assert.equal(await ppe.getByText("Alex", { exact: true }).count(), 0);
    assert.deepEqual(state.errors, []);
  } finally { await browser.close(); }
});

for (const sorType of ["Fixed SoR", "Direct SoR", "Samur SOR"]) test(`${sorType} does not expose Support Services cost planning`, async () => {
  const browser = await launch();
  try {
    const { page, state } = await fixture(browser, { sorType });
    assert.equal(await page.getByRole("tab", { name: "Cost Planning", exact: true }).count(), 0);
    assert.equal(await page.locator("[data-support-cost-plan]").count(), 0);
    assert.equal(state.requests.some((request) => request.path.endsWith("/support-services-cost-plan")), false);
    assert.deepEqual(state.errors, []);
  } finally { await browser.close(); }
});

test("view-only users can read the checklist without modifying it", async () => {
  const browser = await launch();
  try {
    const { page, state } = await fixture(browser, { viewOnly: true });
    assert.equal(await page.getByRole("button", { name: "Save Cost Plan", exact: true }).count(), 0);
    assert.equal(await page.getByRole("region", { name: "Operation Cost", exact: true }).getByRole("checkbox").isDisabled(), true);
    assert.equal(state.requests.some((request) => request.method === "PUT"), false);
  } finally { await browser.close(); }
});

test("presentation mode hides the cost plan, including direct hash links", async () => {
  const browser = await launch();
  try {
    const { page } = await fixture(browser, { presenting: true });
    await page.getByRole("heading", { name: "Test contract", exact: true }).waitFor();
    assert.equal(await page.getByRole("tab", { name: "Cost Planning", exact: true }).count(), 0);
    assert.equal(await page.locator("[data-support-cost-plan]").count(), 0);
  } finally { await browser.close(); }
});

test("a conflicting save preserves edits and requires an explicit reload", async () => {
  const browser = await launch();
  try {
    const { page, state } = await fixture(browser);
    const operation = page.getByRole("region", { name: "Operation Cost", exact: true });
    await operation.getByRole("checkbox").check(); await operation.getByLabel("Price per manpower (RM)", { exact: true }).fill("20");
    state.plan.revision = 1; state.plan.categories.operation = { checked: true, price: "99.00", manpower: [] };
    await page.getByRole("button", { name: "Save Cost Plan", exact: true }).click();
    await page.getByRole("button", { name: "Reload latest plan", exact: true }).waitFor();
    assert.equal(await operation.getByLabel("Price per manpower (RM)", { exact: true }).inputValue(), "20");
    await page.getByRole("button", { name: "Reload latest plan", exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-support-cost-plan] input[type="number"]')?.value === "99.00");
    assert.equal(state.plan.revision, 1);
  } finally { await browser.close(); }
});

test("presentation mode keeps unsaved cost edits when switched off again", async () => {
  const browser = await launch();
  try {
    const { page } = await fixture(browser);
    const operation = page.getByRole("region", { name: "Operation Cost", exact: true });
    await operation.getByRole("checkbox").check();
    await operation.getByLabel("Price per manpower (RM)", { exact: true }).fill("45");
    const toggle = page.getByRole("switch", { name: "Client presentation mode", exact: true });
    await toggle.check();
    assert.equal(await page.locator("[data-support-cost-plan]").count(), 0);
    await toggle.uncheck();
    await operation.getByLabel("Price per manpower (RM)", { exact: true }).waitFor();
    assert.equal(await operation.getByLabel("Price per manpower (RM)", { exact: true }).inputValue(), "45");
  } finally { await browser.close(); }
});


test("saved per-person costs refresh SRF table margins and the invoice process uses the same management fee formula", async () => {
  const browser = await launch();
  try {
    const { page, state } = await fixture(browser, { withSrf: true });
    const operation = page.getByRole("region", { name: "Operation Cost", exact: true });
    await operation.getByLabel("Price per manpower (RM)", { exact: true }).fill("200");
    await page.getByRole("button", { name: "Save Cost Plan", exact: true }).click();
    await page.getByText("Cost plan saved", { exact: true }).first().waitFor();
    await page.getByRole("tab", { name: "SRF List", exact: true }).click();
    await page.getByText("SRF-COST-TEST", { exact: true }).first().waitFor();
    await page.getByText("9.6%", { exact: true }).first().waitFor();
    await page.getByText("RM 9,410.00", { exact: true }).first().waitFor();
    await page.goto(`${base}/contracts/44/edit?stage=5`, { waitUntil: "domcontentloaded" });
    await page.getByText("Management Fee: MYR 1,000.00", { exact: true }).waitFor();
    await page.getByText("9.61%", { exact: true }).first().waitFor();
    await page.getByText("Assigned Cost: MYR 450.00", { exact: true }).waitFor();
    await page.getByText("MYR 9,410.00", { exact: true }).first().waitFor();
    await page.getByText("MYR 1,000.00", { exact: true }).first().waitFor();
    assert.ok(state.requests.some((request) => request.path === "/api/contracts/44/support-services-profitability"));
    assert.deepEqual(state.errors, []);
  } finally { await browser.close(); }
});
