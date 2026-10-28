import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const base = process.env.OPS_TEST_URL;
if (!base || !["localhost", "127.0.0.1"].includes(new URL(base).hostname))
  throw Error("Loopback frontend required");
const f = JSON.parse(
  await fs.readFile(process.env.OPS_FACILITY_TEST_FIXTURE_PATH, "utf8"),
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
async function fixture(actor) {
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
  page.setDefaultTimeout(15000);
  return { page, context };
}
async function api(actor, path, method = "GET", body) {
  const r = await fetch(base + "/api/facility" + path, {
    method,
    headers: {
      cookie: "session=" + f.accounts[actor].token,
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.ok(r.ok, await r.clone().text());
  return r.json();
}
test("unauthorized super admin and staff cannot see Delete Request or Deleted Requests", async () => {
  for (const actor of ["admin", "coordinator", "employee"]) {
    const { page, context } = await fixture(actor);
    try {
      await page.goto(base + "/facility/request-management");
      await page
        .getByRole("heading", { name: "Request Management", exact: true })
        .waitFor();
      await page
        .waitForResponse((r) => r.url().includes("/request-management/access"))
        .catch(() => {});
      assert.equal(
        await page
          .getByRole("button", { name: "Delete Request", exact: true })
          .count(),
        0,
      );
      assert.equal(
        await page
          .getByRole("button", { name: "Deleted Requests", exact: true })
          .count(),
        0,
      );
    } finally {
      await context.close();
    }
  }
});
test("authorized administrator confirms soft deletion in details, inspects history, and restores through Deleted Requests", async () => {
  const forms = await api("employee", "/my-requests/templates");
  const template = forms.find((t) => t.id === f.template.id);
  const created = await api("employee", "/my-requests", "POST", {
    templateId: template.id,
    templateUpdatedAt: template.updatedAt,
    values: { purpose: "Browser archive QA " + Date.now() },
  });
  const id = created.submission.id,
    reference = created.submission.reference;
  const count = (await api("employee", "/my-requests")).summary.total;
  const { page, context } = await fixture("replacement");
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(base + "/facility/request-management");
    await page
      .getByRole("button", { name: "Deleted Requests", exact: true })
      .waitFor();
    await page
      .getByLabel("Search managed requests", { exact: true })
      .fill(reference);
    const row = page
      .getByRole("row")
      .filter({ has: page.getByText(reference, { exact: true }) });
    await row
      .getByRole("button", { name: "Delete Request", exact: true })
      .click();
    let modal = page
      .getByRole("dialog")
      .filter({
        has: page.getByRole("heading", { name: "Delete Request", exact: true }),
      });
    await modal.getByText(reference, { exact: true }).waitFor();
    await modal.getByText(template.name, { exact: true }).waitFor();
    assert.equal(
      await modal
        .getByRole("button", { name: "Confirm delete", exact: true })
        .isEnabled(),
      false,
    );
    await modal
      .getByLabel("Confirm request reference", { exact: true })
      .fill(reference);
    assert.equal(
      await modal
        .getByRole("button", { name: "Confirm delete", exact: true })
        .isEnabled(),
      false,
    );
    await modal.getByLabel("Deletion reason", { exact: true }).fill("   ");
    assert.equal(
      await modal
        .getByRole("button", { name: "Confirm delete", exact: true })
        .isEnabled(),
      false,
    );
    await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal((await api("employee", "/my-requests")).summary.total, count);
    await row
      .getByRole("button", { name: "Review request", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete Request", exact: true })
      .click();
    modal = page
      .getByRole("dialog")
      .filter({
        has: page.getByRole("heading", { name: "Delete Request", exact: true }),
      });
    await modal
      .getByLabel("Deletion reason", { exact: true })
      .fill("Browser verified test cleanup");
    await modal
      .getByLabel("Confirm request reference", { exact: true })
      .fill("wrong");
    assert.equal(
      await modal
        .getByRole("button", { name: "Confirm delete", exact: true })
        .isEnabled(),
      false,
    );
    await modal
      .getByLabel("Confirm request reference", { exact: true })
      .fill(reference);
    await modal
      .getByRole("button", { name: "Confirm delete", exact: true })
      .click();
    await page
      .getByText("Request administratively deleted", { exact: true })
      .waitFor();
    assert.equal(
      (await api("employee", "/my-requests")).summary.total,
      count - 1,
    );
    await page
      .getByRole("button", { name: "Deleted Requests", exact: true })
      .click();
    await row
      .getByRole("button", { name: "Review request", exact: true })
      .click();
    await page
      .getByText("Browser verified test cleanup", { exact: true })
      .waitFor();
    assert.equal(
      await page.getByLabel("Management remarks", { exact: true }).count(),
      0,
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Restore Request", exact: true })
      .click();
    modal = page
      .getByRole("dialog")
      .filter({
        has: page.getByRole("heading", {
          name: "Restore Request",
          exact: true,
        }),
      });
    assert.equal(
      await modal
        .getByRole("button", { name: "Confirm restore", exact: true })
        .isEnabled(),
      false,
    );
    await modal
      .getByLabel("Restoration reason", { exact: true })
      .fill("Browser verified restore");
    await modal
      .getByLabel("Confirm request reference", { exact: true })
      .fill(reference);
    await modal
      .getByRole("button", { name: "Confirm restore", exact: true })
      .click();
    await page.getByText("Request restored", { exact: true }).waitFor();
    assert.equal((await api("employee", "/my-requests")).summary.total, count);
    await page
      .getByRole("button", { name: "Active Requests", exact: true })
      .click();
    await row
      .getByRole("button", { name: "Review request", exact: true })
      .click();
    await page.getByText("Browser verified restore", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
