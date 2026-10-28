// Real isolated API/browser regression. No production sessions or database access.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const base = process.env.OPS_TEST_URL;
const path = process.env.OPS_FACILITY_UNIVERSAL_FIXTURE_PATH;
if (
  !base ||
  !path ||
  !["127.0.0.1", "localhost"].includes(new URL(base).hostname)
)
  throw new Error(
    "Supply the isolated loopback URL and universal fixture path.",
  );
const f = JSON.parse(await fs.readFile(path, "utf8"));
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
let browser;
before(async () => {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ["--no-sandbox"],
  });
});
after(async () => {
  await browser?.close();
});
async function session(actor) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
  });
  await context.addCookies([
    {
      name: "session",
      value: f.accounts[actor].token,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await context.route("https://**/*", (r) => r.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { context, page, errors };
}
for (const category of [
  "transport",
  "logistics",
  "office",
  "facility_booking",
]) {
  test(`${category}: multiple templates share references, answers and lifecycle across both dashboards`, async () => {
    const owner = await session("employee"),
      manager = await session("coordinator");
    try {
      await owner.page.goto(base + "/facility/my-requests");
      await manager.page.goto(base + "/facility/request-management");
      for (const one of f.cases.filter(
        (c) => c.template.category === category,
      )) {
        const current = await (
          await owner.context.request.get(
            base + "/api/facility/my-requests/" + one.id,
          )
        ).json();
        await owner.page
          .getByLabel("Search my requests", { exact: true })
          .fill(one.reference);
        const owned = owner.page
          .getByRole("region", { name: "My request directory", exact: true })
          .getByRole("row")
          .filter({ hasText: one.reference });
        await owned.waitFor();
        assert.ok((await owned.innerText()).includes(current.workflow.status));
        const filter = manager.page.getByLabel("Managed request template", {
          exact: true,
        });
        // A template may have several valid submissions, including ones made
        // after its policy/category changed. Select the request as well.
        await manager.page
          .getByLabel("Search managed requests", { exact: true })
          .fill(one.reference);
        await filter
          .locator(`option[value="${one.template.id}"]`)
          .waitFor({ state: "attached" });
        await filter.selectOption(String(one.template.id));
        await manager.page
          .getByLabel("Managed request requester", { exact: true })
          .selectOption(String(f.accounts.employee.id));
        const directory = manager.page.getByRole("region", {
          name: "Managed request directory",
          exact: true,
        });
        await directory
          .getByText("1 requests · Page 1 of 1", { exact: true })
          .waitFor();
        const managed = directory
          .getByRole("row")
          .filter({ hasText: one.reference });
        await managed.waitFor();
        assert.ok(
          (await managed.innerText()).includes(current.workflow.status),
        );
        await managed
          .getByRole("button", { name: "Review request", exact: true })
          .click();
        const dialog = manager.page.getByRole("dialog");
        await dialog
          .getByText(current.values.purpose, { exact: true })
          .waitFor();
        await dialog
          .getByRole("button", { name: "Close", exact: true })
          .click();
      }
      assert.deepEqual(owner.errors, []);
      assert.deepEqual(manager.errors, []);
    } finally {
      await owner.context.close();
      await manager.context.close();
    }
  });
}
test("a future template submits through the browser and date/template/requester filters use its actual record", async () => {
  const owner = await session("employee"),
    manager = await session("coordinator");
  try {
    const name = "Future browser form " + Date.now();
    const response = await owner.context.request.post(
      base + "/api/facility/form-templates",
      {
        data: {
          name,
          category: "office",
          status: "Published",
          isBookingForm: false,
          fields: [
            { key: "purpose", label: "Purpose", type: "text", required: true },
          ],
        },
      },
    );
    assert.equal(response.status(), 201);
    const template = await response.json();
    await owner.page.goto(base + "/facility/my-requests");
    await owner.page
      .getByRole("button", { name: "New Request", exact: true })
      .click();
    await owner.page
      .getByLabel("Find an available form", { exact: true })
      .fill(name);
    await owner.page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(name) })
      .click();
    await owner.page
      .getByRole("dialog")
      .getByRole("textbox", { name: /Purpose/ })
      .fill("Future browser answer");
    const posted = owner.page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/facility/my-requests") &&
        r.request().method() === "POST",
    );
    await owner.page
      .getByRole("dialog")
      .getByRole("button", { name: "Submit Request", exact: true })
      .click();
    const saved = await (await posted).json();
    const reference = saved.submission.reference;
    await owner.page
      .getByRole("heading", {
        name: "Request details · " + reference,
        exact: true,
      })
      .waitFor();
    await manager.page.goto(base + "/facility/request-management");
    const filter = manager.page.getByLabel("Managed request template", {
      exact: true,
    });
    await filter
      .locator(`option[value="${template.id}"]`)
      .waitFor({ state: "attached" });
    await filter.selectOption(String(template.id));
    await manager.page
      .getByLabel("Managed request requester", { exact: true })
      .selectOption(String(f.accounts.employee.id));
    const today = new Date().toISOString().slice(0, 10);
    await manager.page
      .getByLabel("Submitted from", { exact: true })
      .fill(today);
    await manager.page.getByLabel("Submitted to", { exact: true }).fill(today);
    const directory = manager.page.getByRole("region", {
      name: "Managed request directory",
      exact: true,
    });
    await directory.getByRole("row").filter({ hasText: reference }).waitFor();
    await directory
      .getByText("1 requests · Page 1 of 1", { exact: true })
      .waitFor();
    await manager.page
      .getByLabel("Submitted to", { exact: true })
      .fill("2000-01-01");
    await manager.page
      .getByRole("alert")
      .getByText(/end date/)
      .waitFor();
    await manager.page
      .getByRole("button", { name: "Clear filters", exact: true })
      .click();
    assert.equal(
      await manager.page
        .getByLabel("Submitted to", { exact: true })
        .inputValue(),
      "",
    );
    assert.deepEqual(owner.errors, []);
    assert.deepEqual(manager.errors, []);
  } finally {
    await owner.context.close();
    await manager.context.close();
  }
});
