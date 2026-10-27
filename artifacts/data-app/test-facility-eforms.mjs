// Isolated browser fixtures only: no OPS sign-in and no live database access.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const base = process.env.OPS_TEST_URL || "http://127.0.0.1:4182";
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
const legacyFields = [
  {
    key: "original_key",
    label: "Current question",
    type: "text",
    required: true,
  },
];
const enhancedFields = [
  {
    key: "journey",
    label: "Journey type",
    type: "radio",
    required: true,
    options: ["Standard", "Other"],
    validation: {},
  },
  {
    key: "detail",
    label: "Journey details",
    type: "text",
    required: true,
    validation: { minLength: 3 },
    showWhen: { fieldKey: "journey", operator: "equals", value: "Other" },
  },
  {
    key: "extras",
    label: "Extra services",
    type: "multiselect",
    required: true,
    options: ["Driver", "Loading"],
    validation: {},
  },
  { key: "confirm", label: "Confirmation", type: "checkbox", required: true },
];
const templates = () =>
  [
    {
      id: 71,
      name: "Transport form",
      category: "transport",
      status: "Published",
      fields: legacyFields,
      submissionCount: 4,
      isBookingForm: false,
    },
    {
      id: 72,
      name: "Logistics form",
      category: "logistics",
      status: "Draft",
      fields: [],
      submissionCount: 0,
      isBookingForm: false,
    },
    {
      id: 73,
      name: "Office form",
      category: "office",
      status: "Archived",
      fields: [],
      submissionCount: 0,
      isBookingForm: false,
    },
    {
      id: 74,
      name: "Facility form",
      category: "facility_booking",
      status: "Published",
      fields: enhancedFields,
      submissionCount: 0,
      isBookingForm: true,
    },
  ].map((t) => ({
    ...t,
    description: "Fixture description",
    createdBy: "Fixture Author",
    createdById: 11,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  }));
async function fixture({
  viewOnly = false,
  empty = false,
  delay = false,
  fail = false,
  mobile = false,
} = {}) {
  const context = await browser.newContext({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 1100 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const state = {
    templates: empty ? [] : templates(),
    submissions: [
      {
        id: 7,
        templateId: 71,
        values: { original_key: "Historical answer" },
        fieldSnapshot: [{ ...legacyFields[0], label: "Historical question" }],
        submittedBy: "Original submitter",
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    requests: [],
    errors: [],
    fail,
    release: () => {},
  };
  const ready = new Promise((resolve) => {
    state.release = resolve;
  });
  page.on("pageerror", (error) => state.errors.push(error.message));
  await context.route("**/socket.io/**", (route) => route.abort());
  await context.route("https://fonts.**/*", (route) => route.abort());
  await context.route("**/api/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname,
      method = req.method();
    const body = ["POST", "PATCH"].includes(method)
      ? req.postDataJSON()
      : undefined;
    state.requests.push({ path, method, body });
    const json = (data, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (path === "/api/auth/me")
      return json({
        user: {
          id: 11,
          firstName: "Fixture",
          lastName: "Employee",
          role: "user",
          status: "approved",
          moduleAccess: ["facility_management"],
          moduleViewOnly: viewOnly ? ["facility_management"] : [],
        },
      });
    if (path === "/api/notifications") return json({ modules: [], items: [] });
    if (path === "/api/facility/form-templates" && method === "GET") {
      if (delay) await ready;
      return state.fail
        ? json({ error: "Fixture unavailable" }, 500)
        : json(state.templates);
    }
    if (
      path.startsWith("/api/facility/form-templates") &&
      ["POST", "PATCH"].includes(method)
    ) {
      const id = method === "POST" ? 99 : Number(path.split("/").at(-1));
      const saved = {
        ...(state.templates.find((t) => t.id === id) ?? {}),
        ...body,
        id,
        submissionCount: 0,
      };
      state.templates = [...state.templates.filter((t) => t.id !== id), saved];
      return json(saved);
    }
    if (path === "/api/facility/form-submissions" && method === "GET")
      return json(state.submissions);
    if (path === "/api/facility/form-submissions" && method === "POST")
      return json({ ...body, id: 91 }, 201);
    if (path === "/api/facility/resources")
      return json([
        { id: 2, name: "Meeting room", resourceType: "facility", active: true },
      ]);
    if (path === "/api/facility/bookings")
      return json(
        method === "GET" ? [] : { ...body, id: 92 },
        method === "GET" ? 200 : 201,
      );
    return json([]);
  });
  return { context, page, state };
}
const table = (page) => page.getByRole("table");
const open = async (page, path = "/facility/e-forms") => {
  await page.goto(base + path);
  await page
    .getByRole("heading", {
      name: path.endsWith("bookings") ? "Booking System" : "E-Form Templates",
      exact: true,
    })
    .waitFor();
};
const row = (page, name) => page.getByRole("row").filter({ hasText: name });

test("dashboard shows API counts, all categories, working category/status filters and search", async () => {
  const { context, page, state } = await fixture();
  try {
    await open(page);
    await row(page, "Transport form").waitFor();
    const stats = page.getByLabel("Template statistics");
    assert.match(await stats.innerText(), /Total templates\s*4/);
    assert.match(await stats.innerText(), /Published\s*2/);
    assert.match(await stats.innerText(), /Submissions\s*4/);
    for (const [category, name] of [
      ["Transport", "Transport form"],
      ["Logistics", "Logistics form"],
      ["Office Procurement", "Office form"],
      ["Facility Booking", "Facility form"],
    ]) {
      await page
        .getByRole("button", {
          name: new RegExp(`^${category}.*templates`, "i"),
        })
        .click();
      assert.equal(await table(page).getByRole("row").count(), 2);
      assert.match(await table(page).innerText(), new RegExp(name));
      await page
        .getByRole("button", { name: "Clear filters", exact: true })
        .click();
    }
    await page
      .getByLabel("Search templates", { exact: true })
      .fill("current question");
    assert.equal(await table(page).getByRole("row").count(), 2);
    await page
      .getByLabel("Search templates", { exact: true })
      .fill("does not exist");
    await page.getByText("No matching templates", { exact: true }).waitFor();
    await page
      .getByRole("button", { name: "Clear filters", exact: true })
      .first()
      .click();
    await stats.getByRole("button", { name: /Published/ }).click();
    assert.equal(await table(page).getByRole("row").count(), 3);
    await stats.getByRole("button", { name: /Published/ }).click();
    await page.screenshot({
      path: "/tmp/ops-facility-dashboard.png",
      fullPage: true,
    });
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});
test("builder preserves IDs and keys, validates inline, previews conditions, and supports draft/publish", async () => {
  const { context, page, state } = await fixture();
  try {
    await open(page);
    await row(page, "Transport form")
      .getByTitle("Edit template", { exact: true })
      .click();
    let dialog = page.getByRole("dialog");
    await dialog
      .getByLabel("Template Name", { exact: true })
      .fill("Renamed transport");
    await dialog
      .getByRole("button", { name: "Save as Draft", exact: true })
      .click();
    await row(page, "Renamed transport").waitFor();
    const saved = state.requests.find((r) => r.method === "PATCH");
    assert.equal(saved.path, "/api/facility/form-templates/71");
    assert.equal(saved.body.status, "Draft");
    assert.equal(saved.body.fields[0].key, "original_key");
    await page
      .getByRole("button", { name: "New Template", exact: true })
      .click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Publish", exact: true }).click();
    await dialog
      .getByText("Template name is required.", { exact: true })
      .waitFor();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await row(page, "Facility form")
      .getByTitle("Edit template", { exact: true })
      .click();
    dialog = page.getByRole("dialog");
    await dialog
      .getByText("Live preview", { exact: true })
      .scrollIntoViewIfNeeded();
    const preview = dialog.getByRole("region", {
      name: "Live form preview",
      exact: true,
    });
    assert.equal(
      await preview.getByRole("textbox", { name: /Journey details/ }).count(),
      0,
    );
    await preview.getByRole("radio", { name: "Other", exact: true }).check();
    await preview.getByRole("textbox", { name: /Journey details/ }).fill("ab");
    await dialog
      .getByText("Use at least 3 characters.", { exact: true })
      .waitFor();
    await dialog.getByRole("button", { name: "Publish", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    const published = state.requests.filter((r) => r.method === "PATCH").at(-1);
    assert.equal(published.body.status, "Published");
    assert.deepEqual(
      published.body.fields.map((f) => f.key),
      enhancedFields.map((f) => f.key),
    );
    assert.equal(
      state.requests.some(
        (r) =>
          r.path === "/api/facility/form-submissions" && r.method === "POST",
      ),
      false,
    );
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});
test("enhanced form validates conditional questions and multiple selections, legacy snapshots stay readable", async () => {
  const { context, page, state } = await fixture();
  try {
    await open(page);
    await row(page, "Transport form")
      .getByTitle("View submissions", { exact: true })
      .click();
    await page.getByText("Historical question", { exact: true }).waitFor();
    await page.getByText("Historical answer", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await row(page, "Facility form")
      .getByTitle("Fill in this form", { exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: "Other", exact: true }).check();
    await dialog.getByRole("textbox", { name: /Journey details/ }).fill("ab");
    assert.equal(
      await dialog
        .getByRole("button", { name: "Submit", exact: true })
        .isDisabled(),
      true,
    );
    await dialog.getByRole("radio", { name: "Standard", exact: true }).check();
    assert.equal(
      await dialog.getByRole("textbox", { name: /Journey details/ }).count(),
      0,
    );
    await dialog.getByRole("checkbox", { name: "Driver", exact: true }).check();
    await dialog.getByRole("button", { name: "Submit", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    const sent = state.requests.find(
      (r) => r.method === "POST" && r.path.endsWith("form-submissions"),
    );
    assert.equal(sent.body.templateId, 74);
    assert.deepEqual(sent.body.values.extras, ["Driver"]);
    assert.equal(sent.body.values.confirm, false);
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});
test("booking attachment renders enhanced questions and retains formSubmissionId", async () => {
  const { context, page, state } = await fixture();
  try {
    await open(page, "/facility/bookings");
    await page.getByRole("button", { name: /New Booking/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("combobox").first().click();
    await page.getByRole("option", { name: /Meeting room/ }).click();
    await dialog.getByLabel("Purpose", { exact: true }).fill("Fixture meeting");
    const attachment = dialog
      .getByText("Attach a booking request form", { exact: true })
      .locator("..");
    await attachment.getByRole("combobox").click();
    await page
      .getByRole("option", { name: "Facility form", exact: true })
      .click();
    await dialog.getByRole("radio", { name: "Other", exact: true }).check();
    await dialog
      .getByRole("textbox", { name: /Journey details/ })
      .fill("Valid details");
    await dialog.getByRole("checkbox", { name: "Driver", exact: true }).check();
    await dialog
      .getByRole("button", { name: "Create booking", exact: true })
      .click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    const sent = state.requests.filter((r) => r.method === "POST");
    assert.equal(sent[0].path, "/api/facility/form-submissions");
    assert.equal(sent[0].body.values.confirm, false);
    assert.equal(sent[1].body.formSubmissionId, 91);
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});
test("view-only users can inspect submissions while template and submission mutation actions stay disabled", async () => {
  const { context, page, state } = await fixture({ viewOnly: true });
  try {
    await open(page);
    await row(page, "Transport form").waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "New Template", exact: true })
        .isDisabled(),
      true,
    );
    assert.equal(
      await row(page, "Transport form")
        .getByTitle("Edit template", { exact: true })
        .isDisabled(),
      true,
    );
    assert.equal(
      await row(page, "Transport form")
        .getByTitle("Fill in this form", { exact: true })
        .isDisabled(),
      true,
    );
    await row(page, "Transport form")
      .getByTitle("View submissions", { exact: true })
      .click();
    await page.getByText("Historical answer", { exact: true }).waitFor();
    assert.equal(
      state.requests.some((r) => r.method !== "GET"),
      false,
    );
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});
test("loading, real empty state and narrow viewport render without invented statistics or overflow", async () => {
  const { context, page, state } = await fixture({
    empty: true,
    delay: true,
    mobile: true,
  });
  try {
    await open(page);
    await page.getByText("Loading templates…", { exact: true }).waitFor();
    assert.match(await page.getByLabel("Template statistics").innerText(), /—/);
    state.release();
    await page
      .getByText("Your template directory is ready", { exact: true })
      .waitFor();
    assert.match(
      await page.getByLabel("Template statistics").innerText(),
      /Total templates\s*0/,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
    assert.deepEqual(state.errors, []);
  } finally {
    state.release();
    await context.close();
  }
});
test("failed template loads display a retry state without presenting zero statistics as real data", async () => {
  const { context, page, state } = await fixture({ fail: true });
  try {
    await open(page);
    await page
      .getByText("Unable to load templates.", { exact: true })
      .waitFor({ timeout: 20000 });
    assert.match(await page.getByLabel("Template statistics").innerText(), /—/);
    state.fail = false;
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await row(page, "Transport form").waitFor();
  } finally {
    await context.close();
  }
});

test("builder configures new choice options, validation limits and conditional visibility without changing allocated keys", async () => {
  const { context, page, state } = await fixture();
  try {
    await open(page);
    await row(page, "Transport form").waitFor();
    await page
      .getByRole("button", { name: "New Template", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel("Template Name", { exact: true })
      .fill("New builder fixture");
    await dialog
      .getByRole("button", { name: "Add Field", exact: true })
      .click();
    await dialog
      .getByPlaceholder("e.g. Pickup location")
      .first()
      .fill("Service tier");
    await dialog
      .getByText("Answer type", { exact: true })
      .first()
      .locator("..")
      .getByRole("combobox")
      .click();
    await page
      .getByRole("option", {
        name: "Multiple choice (one answer)",
        exact: true,
      })
      .click();
    await dialog.getByPlaceholder("Sedan\nVan\n4x4").fill("Standard\nOther");
    await dialog
      .getByRole("button", { name: "Add Field", exact: true })
      .click();
    await dialog
      .getByPlaceholder("e.g. Pickup location")
      .last()
      .fill("Service notes");
    await dialog
      .getByLabel("Service notes minLength", { exact: true })
      .fill("3");
    await dialog
      .getByLabel("Service notes condition question", { exact: true })
      .selectOption({ label: "Service tier" });
    await dialog
      .getByLabel("Service notes condition value", { exact: true })
      .fill("Other");
    const preview = dialog.getByRole("region", {
      name: "Live form preview",
      exact: true,
    });
    assert.equal(
      await preview.getByRole("textbox", { name: /Service notes/ }).count(),
      0,
    );
    await preview.getByRole("radio", { name: "Other", exact: true }).check();
    await preview
      .getByRole("textbox", { name: /Service notes/ })
      .fill("Valid notes");
    await dialog
      .getByRole("button", { name: "Save as Draft", exact: true })
      .click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    const saved = state.requests.find(
      (r) => r.path === "/api/facility/form-templates" && r.method === "POST",
    ).body;
    assert.equal(saved.status, "Draft");
    assert.deepEqual(saved.fields[0].options, ["Standard", "Other"]);
    assert.equal(saved.fields[1].validation.minLength, 3);
    assert.equal(saved.fields[1].showWhen.fieldKey, saved.fields[0].key);
    assert.equal(saved.fields[1].showWhen.value, "Other");
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});
