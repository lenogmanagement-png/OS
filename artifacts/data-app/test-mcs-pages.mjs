// Fixture-only browser checks: no real contract or MCS data is read or changed.
import { test } from "node:test";
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.OPS_TEST_URL || "http://127.0.0.1:4183";

async function fixture(browser, sorType, status = "Draft", empty = false, combined = false) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  const state = { failSave: false, completionDate: "2026-10-18" };
  const writes = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const sheets = [{ id: 101, contractId: 7, month: 10, year: 2026, dateFrom: "2026-10-01", dateTo: "2026-10-07" }];
  if (empty) sheets.length = 0;
  const entries = new Map([[101, [{ id: 201, mcsSheetId: 101, workerName: "Original Worker", position: "Technician", month: 10, year: 2026, rowIndex: 0, day1Normal: 8, day1Ot: 2 }]]]);
  if (combined) {
    sheets.push({ id: 102, contractId: 7, month: 10, year: 2026, dateFrom: "2026-10-15", dateTo: "2026-10-21" });
    entries.set(102, [{ id: 202, mcsSheetId: 102, workerName: "Second Worker", position: "Technician", month: 10, year: 2026, rowIndex: 0, day1Normal: 8, day1Ot: 1 }]);
  }
  let revision = 0;
  const totalClaim = () => sheets.reduce((sum, sheet) => sum + (sheet.claimSnapshot?.value || 0), 0);
  await page.route("**/socket.io/**", (route) => route.abort());
  await page.route("https://fonts.**/*", (route) => route.abort());
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const body = method === "POST" || method === "PUT" || method === "PATCH" ? request.postDataJSON() : null;
    if (method !== "GET") writes.push({ path, method, body });
    const json = (data, code = 200) => route.fulfill({ status: code, contentType: "application/json", body: JSON.stringify(data) });
    if (path === "/api/auth/me") return json({ user: { id: 1, firstName: "Test", lastName: "User", role: "super_admin", status: "approved", moduleAccess: null, moduleViewOnly: [] } });
    if (path === "/api/notifications") return json({ modules: [], items: [] });
    if (path === "/api/workspace/tasks") return json({ categories: [] });
    if (path === "/api/contracts/7") return json({ id: 7, parentContractId: 42, ctrNumber: "CTR-TEST", srfReference: "SRF-TEST", description: "Test", tsFromWorker: "2026-09-03", type: "Daily Manpower", dateStart: "2026-10-01", dateEnd: "2026-10-07", sorType });
    if (path === "/api/contracts/42") return json({ id: 42, sorType });
    if (path === "/api/contracts/7/mcs-stage") return json({ applies: true, sorType, status, revision, claimValue: totalClaim(), periods: sheets.map((sheet) => ({ id: sheet.id, month: sheet.month, year: sheet.year, populated: !!entries.get(sheet.id)?.length, accepted: !!sheet.claimSnapshot, dirty: sheet.claimSnapshot?.dirty ?? false })), history: [] });
    if (path === "/api/contracts/42/sor" && combined) return json([{ id: 1, itemDescription: "Technician", dailyNormal: 100, otHourlyNormal: 20 }]);
    if (path === "/api/contracts/42/direct-sor" && combined) return json([{ id: 1, itemDescription: "Technician", lines: [{ id: 11, label: "Normal", rate: 10, unit: "Hours", mcsHourType: "normal" }, { id: 12, label: "OT", rate: 20, unit: "Hours", mcsHourType: "ot" }] }]);
    const acceptance = path.match(/^\/api\/mcs\/(\d+)\/accept-claim$/);
    if (acceptance) {
      const sheet = sheets.find((sheet) => sheet.id === Number(acceptance[1]));
      sheet.claimSnapshot = body.lines.length ? { value: body.value, lines: body.lines, dirty: false } : null;
      status = "Finalised";
      return json({ mcsClaimValue: totalClaim(), mcsDocStatus: status, mcsApproved: false, cwcApproval: null });
    }
    if (path === "/api/contracts/7/mcs-stage/approve") { status = "Approved"; return json({ mcsDocStatus: status, mcsApproved: true }); }
    if (path === "/api/contracts/7/mcs-stage/revise") { status = "Draft"; revision++; return json({ mcsDocStatus: null, mcsApproved: false, mcsRevision: revision }); }
    if (path === "/api/mcs/completion-date") return json({ date: state.completionDate });
    if (path === "/api/mcs" && method === "GET") return json(sheets.filter((sheet) => (!url.searchParams.has("month") || sheet.month === Number(url.searchParams.get("month"))) && (!url.searchParams.has("year") || sheet.year === Number(url.searchParams.get("year")))));
    if (path === "/api/mcs" && method === "POST") {
      const sheet = { id: 101 + sheets.length, ...body };
      sheets.push(sheet); entries.set(sheet.id, []);
      return json(sheet, 201);
    }
    const entryMatch = path.match(/^\/api\/mcs\/(\d+)\/entries(?:\/(\d+))?$/);
    if (entryMatch) {
      const sheetId = Number(entryMatch[1]);
      if (method === "GET") return json(entries.get(sheetId) || []);
      if (method === "PUT") {
        if (state.failSave) return json({ error: "Fixture save failed" }, 500);
        Object.assign(entries.get(sheetId).find((entry) => entry.id === Number(entryMatch[2])), body);
        return json({ id: Number(entryMatch[2]), ...body });
      }
      if (method === "POST") {
        const entry = { id: 1000 + writes.length, ...body };
        entries.get(sheetId).push(entry); return json(entry, 201);
      }
      if (method === "DELETE") entries.set(sheetId, entries.get(sheetId).filter((entry) => entry.id !== Number(entryMatch[2])));
      return json({ ok: true });
    }
    const sheetMatch = path.match(/^\/api\/mcs\/(\d+)$/);
    if (sheetMatch && method === "PATCH") { Object.assign(sheets.find((sheet) => sheet.id === Number(sheetMatch[1])), body); return json({ id: Number(sheetMatch[1]), ...body }); }
    return json([]);
  });
  await page.goto(`${base}/timesheet-mcs?contractId=7`, { waitUntil: "domcontentloaded" });
  await page.locator(".mcs-period-page").first().waitFor();
  await page.locator('button[data-mcs-tab="mcs"]').first().click();
  const add = page.getByRole("button", { name: "Add Page with Different Dates", exact: true }).first();
  await add.waitFor();
  return { page, errors, writes, sheets, entries, add, state };
}

for (const sorType of ["Fixed SoR", "Direct SoR", "Samur SOR"]) {
  test(`${sorType}: add, save, reload and print independent date-range pages`, async () => {
    const browser = await chromium.launch({ headless: true, executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--no-sandbox"] });
    try {
      const { page, errors, writes, sheets, entries, add } = await fixture(browser, sorType);
      await add.click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Date from", { exact: true }).fill("2026-10-15");
      await dialog.getByLabel("Date to", { exact: true }).fill("2026-10-21");
      await dialog.getByRole("button", { name: "Add Page", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      await page.waitForFunction(() => document.querySelectorAll(".mcs-period-page").length === 2);
      assert.equal(sheets.length, 2);
      assert.equal(sheets[0].dateFrom, "2026-10-01");
      assert.equal(sheets[1].dateFrom, "2026-10-15");
      assert.equal(sheets[1].dateTo, "2026-10-21");
      assert.equal(entries.get(101)[0].day1Ot, 2);
      const periods = page.locator(".mcs-period-page");
      assert.ok(await periods.first().getByText("1-Oct", { exact: true }).count() > 0);
      assert.ok(await periods.last().getByText("15-Oct", { exact: true }).count() > 0);
      // Save the second sheet in the same calendar month: it must never
      // overwrite the first sheet, the bug with selecting sheets[0].
      await periods.last().getByRole("button", { name: "Save Manpower Control Sheet", exact: true }).click();
      await page.waitForFunction(() => !Array.from(document.querySelectorAll("button")).some((button) => button.textContent.includes("Save Manpower Control Sheet") && button.disabled));
      assert.ok(writes.some((write) => write.method === "PATCH" && write.path === "/api/mcs/102"));
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.querySelectorAll(".mcs-print-area").length === 2);
      await periods.first().getByText("1-Oct", { exact: true }).first().waitFor();
      await periods.last().getByText("15-Oct", { exact: true }).first().waitFor();
      await page.evaluate(() => {
        window.print = () => {
          window.printedAreas = Array.from(document.querySelectorAll(".mcs-print-area")).map((element) => {
            let visible = true;
            for (let node = element; node; node = node.parentElement) if (getComputedStyle(node).display === "none") visible = false;
            return visible;
          });
          window.dispatchEvent(new Event("afterprint"));
        };
      });
      await page.getByRole("button", { name: "Print All Date Ranges", exact: true }).click();
      await page.waitForFunction(() => window.printedAreas?.length === 2);
      assert.deepEqual(await page.evaluate(() => window.printedAreas), [true, true]);
      await periods.last().getByRole("button", { name: "Print / Save PDF", exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.printedAreas), [false, true]);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}

test("approved MCS pages keep the new date-range action locked", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--no-sandbox"] });
  try {
    const { add, writes } = await fixture(browser, "Samur SOR", "Approved");
    assert.equal(await add.isDisabled(), true);
    assert.equal(writes.length, 0);
  } finally { await browser.close(); }
});

test("invalid or duplicate ranges and a failed current-page save never create a new page", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--no-sandbox"] });
  try {
    const { page, add, sheets, writes, state } = await fixture(browser, "Direct SoR");
    await add.click();
    const dialog = page.getByRole("dialog");
    for (const [from, to, message] of [
      ["2026-10-15", "2026-10-01", "Date to must be on or after Date from."],
      ["2026-10-01", "2026-11-01", "Each MCS date range can cover up to 31 days."],
      ["2026-10-01", "2026-10-07", "An MCS page already uses this date range."],
    ]) {
      await dialog.getByLabel("Date from", { exact: true }).fill(from);
      await dialog.getByLabel("Date to", { exact: true }).fill(to);
      await dialog.getByRole("button", { name: "Add Page", exact: true }).click();
      await page.getByText(message, { exact: false }).first().waitFor();
      assert.equal(sheets.length, 1);
    }
    state.failSave = true;
    await dialog.getByLabel("Date from", { exact: true }).fill("2026-10-15");
    await dialog.getByLabel("Date to", { exact: true }).fill("2026-10-21");
    await dialog.getByRole("button", { name: "Add Page", exact: true }).click();
    await page.getByText("Fixture save failed", { exact: false }).first().waitFor();
    assert.equal(sheets.length, 1);
    assert.equal(writes.filter((write) => write.path === "/api/mcs" && write.method === "POST").length, 0);
  } finally { await browser.close(); }
});

test("a first unsaved page is saved before adding another date range", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--no-sandbox"] });
  try {
    const { page, add, sheets, entries, errors } = await fixture(browser, "Fixed SoR", "Draft", true);
    await page.getByPlaceholder("Name", { exact: true }).first().fill("Unsaved Worker");
    await add.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Date from", { exact: true }).fill("2026-11-01");
    await dialog.getByLabel("Date to", { exact: true }).fill("2026-11-14");
    await dialog.getByRole("button", { name: "Add Page", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.querySelectorAll(".mcs-period-page").length === 2);
    assert.equal(sheets.length, 2);
    assert.equal(entries.get(101)[0].workerName, "Unsaved Worker");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelectorAll(".mcs-print-area").length === 2);
    await page.waitForFunction(() => document.querySelectorAll('[data-mcs-loading="true"]').length === 0 && document.querySelector('input[placeholder="Name"]')?.value === "Unsaved Worker");
    assert.equal(await page.getByPlaceholder("Name", { exact: true }).first().inputValue(), "Unsaved Worker");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

for (const sorType of ["Fixed SoR", "Direct SoR", "Samur SOR"]) {
  test(`${sorType}: one live combined claim and one Finalise, Approve, Revise workflow`, async () => {
    const browser = await chromium.launch({ headless: true, executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--no-sandbox"] });
    try {
      const { page, writes, sheets, entries, errors } = await fixture(browser, sorType, "Draft", false, true);
      const claim = page.locator("[data-mcs-combined-claim]");
      const expected = sorType === "Fixed SoR" ? 260 : sorType === "Direct SoR" ? 60 : 220;
      await page.waitForFunction((amount) => document.querySelector("[data-mcs-combined-total]")?.textContent === `RM ${amount.toFixed(2)}`, expected);
      assert.equal(await page.getByRole("heading", { name: "Final Claim", exact: true }).count(), 1);
      for (const name of ["Finalise", "Approve", "Revise"]) assert.equal(await page.getByRole("button", { name, exact: true }).count(), 1);
      let newTotal;
      if (sorType === "Samur SOR") {
        const inputs = page.locator(".mcs-print-area").first().locator("input");
        const index = await inputs.evaluateAll((elements) => elements.findIndex((element) => element.value === "8"));
        assert.ok(index >= 0);
        await inputs.nth(index).fill("9");
        newTotal = expected + 10;
      } else {
        await claim.locator('input[type="number"]').first().fill("2");
        newTotal = expected + (sorType === "Fixed SoR" ? 100 : 10);
      }
      await page.waitForFunction((amount) => document.querySelector("[data-mcs-combined-total]")?.textContent === `RM ${amount.toFixed(2)}`, newTotal);
      await page.getByRole("button", { name: "Finalise", exact: true }).click();
      const approve = page.getByRole("button", { name: "Approve", exact: true });
      await page.waitForFunction(() => Array.from(document.querySelectorAll("button")).some((button) => button.textContent.trim() === "Approve" && !button.disabled));
      const accepted = writes.filter((write) => write.path.endsWith("/accept-claim"));
      assert.deepEqual(accepted.map((write) => write.path), ["/api/mcs/101/accept-claim", "/api/mcs/102/accept-claim"]);
      const firstAccept = writes.findIndex((write) => write.path.endsWith("/accept-claim"));
      assert.ok(writes.slice(0, firstAccept).some((write) => write.path === "/api/mcs/102" && write.method === "PATCH"));
      assert.equal(sheets.reduce((sum, sheet) => sum + sheet.claimSnapshot.value, 0), newTotal);
      await approve.click();
      await page.waitForFunction(() => document.querySelector('input[placeholder="Name"]')?.matches(":disabled"));
      assert.equal(await page.locator(".mcs-period-page").last().getByPlaceholder("Name", { exact: true }).first().isDisabled(), true);
      await page.getByRole("button", { name: "Revise", exact: true }).click();
      await page.getByPlaceholder("Reason for the revision…").fill("Update both date ranges");
      await page.getByRole("button", { name: "Start revision", exact: true }).click();
      await page.waitForFunction(() => document.querySelector('input[placeholder="Name"]') && !document.querySelector('input[placeholder="Name"]').matches(":disabled"));
      assert.equal(await page.locator(".mcs-period-page").last().getByPlaceholder("Name", { exact: true }).first().isDisabled(), false);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}

test("shared finalise stops before accepting any claim if a date-range save fails", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--no-sandbox"] });
  try {
    const { page, state, writes } = await fixture(browser, "Direct SoR", "Draft", false, true);
    await page.waitForFunction(() => document.querySelector("[data-mcs-combined-total]")?.textContent === "RM 60.00");
    state.failSave = true;
    await page.getByRole("button", { name: "Finalise", exact: true }).click();
    await page.getByText("Fixture save failed", { exact: false }).first().waitFor();
    assert.equal(writes.some((write) => write.path.endsWith("/accept-claim")), false);
    assert.equal(await page.getByRole("button", { name: "Approve", exact: true }).isDisabled(), true);
  } finally { await browser.close(); }
});

test("shared finalise clears an emptied range before accepting the remaining claim", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--no-sandbox"] });
  try {
    const { page, sheets, writes } = await fixture(browser, "Direct SoR", "Draft", false, true);
    await page.waitForFunction(() => document.querySelector("[data-mcs-combined-total]")?.textContent === "RM 60.00");
    await page.locator(".mcs-period-page").last().getByPlaceholder("Name", { exact: true }).first().fill("");
    await page.waitForFunction(() => document.querySelector("[data-mcs-combined-total]")?.textContent === "RM 30.00");
    await page.getByRole("button", { name: "Finalise", exact: true }).click();
    await page.waitForFunction(() => Array.from(document.querySelectorAll("button")).some((button) => button.textContent.trim() === "Approve" && !button.disabled));
    const accepted = writes.filter((write) => write.path.endsWith("/accept-claim"));
    assert.deepEqual(accepted.map((write) => write.path), ["/api/mcs/102/accept-claim", "/api/mcs/101/accept-claim"]);
    assert.equal(accepted[0].body.lines.length, 0);
    assert.equal(sheets[1].claimSnapshot, null);
    assert.equal(sheets[0].claimSnapshot.value, 30);
  } finally { await browser.close(); }
});

test("CWC preview and print use the plotted MCS completion date and refresh after saving", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--no-sandbox"] });
  try {
    const { page, state, errors } = await fixture(browser, "Fixed SoR");
    await page.goto(`${base}/contracts/7/edit?stage=4`, { waitUntil: "domcontentloaded" });
    const field = page.getByText("Date of Completion", { exact: true }).locator("..");
    await field.getByText("18/10/2026", { exact: true }).waitFor();
    assert.equal(await page.locator(".cwc-print-area").getByText("18/10/2026", { exact: true }).count(), 2);
    assert.equal(await page.locator(".cwc-print-area").getByText("03/09/2026", { exact: true }).count(), 0);
    state.completionDate = "2026-10-21";
    await page.locator('button[data-mcs-tab="mcs"]').first().click();
    await page.getByRole("button", { name: "Save Manpower Control Sheet", exact: true }).first().click();
    await field.getByText("21/10/2026", { exact: true }).waitFor();
    assert.equal(await page.locator(".cwc-print-area").getByText("21/10/2026", { exact: true }).count(), 2);
    await page.evaluate(() => { window.print = () => { window.printedCwc = document.querySelector(".cwc-print-area").innerText; window.dispatchEvent(new Event("afterprint")); }; });
    await page.getByRole("heading", { name: "Certificate of Work Completion (CWC)", exact: true }).locator("..").getByRole("button", { name: "Print / Save PDF", exact: true }).click();
    assert.ok((await page.evaluate(() => window.printedCwc)).includes("21/10/2026"));
    state.completionDate = null;
    await page.getByRole("button", { name: "Save Manpower Control Sheet", exact: true }).first().click();
    await field.getByText("—", { exact: true }).waitFor();
    assert.equal(await page.locator(".cwc-print-area").getByText("21/10/2026", { exact: true }).count(), 0);
    assert.equal(await page.locator(".cwc-print-area").getByText("03/09/2026", { exact: true }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
