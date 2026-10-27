// Browser fixtures intercept every API request; no OPS records or accounts are changed.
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
const fields = [
  {
    key: "trip",
    label: "Journey type",
    type: "radio",
    required: true,
    options: ["Standard", "Other"],
    validation: {},
  },
  {
    key: "route",
    label: "Route details",
    type: "text",
    required: true,
    validation: { minLength: 5 },
    showWhen: { fieldKey: "trip", operator: "equals", value: "Other" },
  },
  {
    key: "extras",
    label: "Extra services",
    type: "multiselect",
    required: true,
    options: ["Driver", "Loading"],
    validation: {},
  },
  { key: "confirmed", label: "Confirmation", type: "checkbox", required: true },
];
const forms = [
  {
    id: 71,
    name: "Transport Request",
    category: "transport",
    status: "Published",
    fields,
    description: "Arrange office transport.",
    updatedAt: "2026-10-27T01:00:00Z",
    isBookingForm: true,
  },
  {
    id: 72,
    name: "Unpublished logistics draft",
    category: "logistics",
    status: "Draft",
    fields: [],
    description: "Draft",
  },
  {
    id: 73,
    name: "Office Supplies",
    updatedAt: "2026-10-27T01:00:00Z",
    category: "office",
    status: "Published",
    fields: [
      { key: "items", label: "Supplies needed", type: "text", required: true },
    ],
    description: "Request office supplies.",
    isBookingForm: false,
  },
];
const ref = (id) => `FM-${String(id).padStart(6, "0")}`;
async function fixture({
  viewOnly = false,
  noGrant = false,
  empty = false,
  mobile = false,
  delay = false,
  fail = false,
} = {}) {
  const context = await browser.newContext({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 1100 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const state = {
    rows: empty
      ? []
      : Array.from({ length: 13 }, (_, i) => ({
          id: i + 1,
          reference: ref(i + 1),
          submittedById: 11,
          templateId: 71,
          formName: `Transport request ${i + 1}`,
          category: "transport",
          createdAt: new Date(Date.UTC(2026, 9, i + 1)).toISOString(),
          status: i === 1 ? "Pending" : i === 2 ? "Completed" : null,
          values: { pickup: "Airport" },
          fieldSnapshot: [
            {
              key: "pickup",
              label: "Pickup point (original)",
              type: "text",
              required: true,
            },
          ],
          currentFields: [
            {
              key: "pickup",
              label: "Renamed current question",
              type: "text",
              required: true,
            },
          ],
          remark: "Historical remark",
        })),
    userId: 11,
    waitDirectory: null,
    calls: [],
    errors: [],
    fail,
    waitSubmission: null,
    release: () => {},
  };
  state.rows.push({
    id: 100,
    reference: ref(100),
    submittedById: 22,
    templateId: 71,
    formName: "Colleague confidential request",
    category: "transport",
    createdAt: "2026-10-01T00:00:00Z",
    status: null,
    values: { secret: "Private answer" },
    fieldSnapshot: [],
    currentFields: [],
  });
  const ready = new Promise((resolve) => {
    state.release = resolve;
  });
  page.on("pageerror", (error) => state.errors.push(error.message));
  await context.route("**/socket.io/**", (route) => route.abort());
  await context.route("https://fonts.**/*", (route) => route.abort());
  await context.route("**/api/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname,
      method = req.method();
    const body = method === "POST" ? req.postDataJSON() : undefined;
    state.calls.push({
      path,
      method,
      body,
      query: Object.fromEntries(url.searchParams),
    });
    const json = (data, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (path === "/api/auth/me")
      return json({
        user: {
          id: state.userId,
          firstName: "Fixture",
          lastName: "Employee",
          role: "user",
          status: "approved",
          moduleAccess: noGrant ? [] : ["facility_management"],
          moduleViewOnly: viewOnly ? ["facility_management"] : [],
        },
      });
    if (path === "/api/notifications") return json({ modules: [], items: [] });
    if (path === "/api/facility/my-requests/templates")
      return json(forms.filter((f) => f.status === "Published"));
    if (path === "/api/facility/form-templates")
      return json(forms.map((f) => ({ ...f, submissionCount: 0 })));
    if (path === "/api/facility/my-requests" && method === "GET") {
      if (delay) await ready;
      if (state.fail)
        return json({ error: "Fixture directory unavailable" }, 500);
      if (state.waitDirectory) await state.waitDirectory;
      const own = state.rows.filter((r) => r.submittedById === state.userId),
        q = url.searchParams;
      const search = (q.get("search") || "").toLowerCase(),
        category = q.get("category"),
        status = q.get("status");
      let selected = own.filter(
        (r) =>
          (!search ||
            `${r.reference} ${r.formName}`.toLowerCase().includes(search)) &&
          (!category || r.category === category) &&
          (!status ||
            (status === "untracked" ? r.status === null : r.status === status)),
      );
      const sort = q.get("sort") || "createdAt",
        direction = q.get("direction") === "asc" ? 1 : -1;
      selected.sort(
        (a, b) =>
          (sort === "id"
            ? a.id - b.id
            : String(a[sort] ?? "").localeCompare(String(b[sort] ?? ""))) *
          direction,
      );
      const page = Number(q.get("page") || 1),
        pageSize = Number(q.get("pageSize") || 10);
      return json({
        items: selected.slice((page - 1) * pageSize, page * pageSize),
        total: selected.length,
        page,
        pageSize,
        summary: {
          total: own.length,
          pending: own.filter((r) => r.status === "Pending").length,
          inProgress: null,
          completed: own.filter((r) => r.status === "Completed").length,
        },
      });
    }
    if (path === "/api/facility/my-requests" && method === "POST") {
      if (state.waitSubmission) await state.waitSubmission;
      const template = forms.find((f) => f.id === body.templateId);
      const id = 101;
      const saved = {
        id,
        reference: ref(id),
        submittedById: 11,
        templateId: body.templateId,
        formName: template.name,
        category: template.category,
        status: null,
        values: body.values,
        fieldSnapshot: structuredClone(template.fields),
        currentFields: template.fields,
        createdAt: "2026-10-27T10:00:00Z",
        remark: body.remark,
      };
      state.rows.push(saved);
      return json({ submission: saved, duplicate: false }, 201);
    }
    if (path.startsWith("/api/facility/my-requests/")) {
      const id = Number(path.split("/").at(-1)),
        row = state.rows.find(
          (r) => r.id === id && r.submittedById === state.userId,
        );
      return row ? json(row) : json({ error: "Request not found." }, 404);
    }
    return json([]);
  });
  return { context, page, state };
}
const open = async (page) => {
  await page.goto(base + "/facility/my-requests");
  await page
    .getByRole("heading", { name: "My Requests", exact: true })
    .waitFor();
};
const directory = (page) =>
  page.getByRole("region", { name: "My request directory", exact: true });

test("My Requests dashboard uses owned records, supported status totals and server pagination/search/sort", async () => {
  const { context, page, state } = await fixture();
  try {
    await open(page);
    await directory(page).getByText("FM-000013", { exact: true }).waitFor();
    const stats = page.getByRole("region", {
      name: "Request statistics",
      exact: true,
    });
    assert.match(await stats.innerText(), /Total Requests\s*13/);
    assert.match(await stats.innerText(), /Pending Requests\s*1/);
    assert.match(await stats.innerText(), /In Progress\s*—/);
    assert.equal(
      await page
        .getByText("Colleague confidential request", { exact: true })
        .count(),
      0,
    );
    assert.equal(await directory(page).getByRole("row").count(), 11);
    await page
      .getByRole("button", { name: "Next request page", exact: true })
      .click();
    await directory(page).getByText("FM-000001", { exact: true }).waitFor();
    assert.equal(await directory(page).getByRole("row").count(), 4);
    await page
      .getByLabel("Search my requests", { exact: true })
      .fill("FM-000003");
    await directory(page)
      .getByText("1 request(s) · Page 1 of 1", { exact: true })
      .waitFor();
    await directory(page).getByText("FM-000003", { exact: true }).waitFor();
    assert.equal(await directory(page).getByRole("row").count(), 2);
    await page
      .getByRole("button", { name: "Clear filters", exact: true })
      .click();
    await directory(page).getByText("FM-000013", { exact: true }).waitFor();
    await directory(page)
      .getByRole("button", { name: "Request ID", exact: true })
      .click();
    await directory(page).getByText("FM-000001", { exact: true }).waitFor();
    assert.equal(
      state.calls.some(
        (c) => c.query.sort === "id" && c.query.direction === "asc",
      ),
      true,
    );
    await stats.getByRole("button", { name: /Pending Requests/ }).click();
    await directory(page)
      .getByText("1 request(s) · Page 1 of 1", { exact: true })
      .waitFor();
    await directory(page).getByText("FM-000002", { exact: true }).waitFor();
    assert.equal(await directory(page).getByRole("row").count(), 2);
    await page
      .getByLabel("Request status", { exact: true })
      .selectOption("untracked");
    await directory(page).getByText("FM-000001", { exact: true }).waitFor();
    assert.equal(
      state.calls.some((c) => c.query.status === "untracked"),
      true,
    );
    await page.screenshot({
      path: "/tmp/ops-phase2-my-requests.png",
      fullPage: true,
    });
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});
test("rapid pagination stays selected across initialization, unchanged searches and cancelled search updates", async () => {
  for (let iteration = 0; iteration < 5; iteration++) {
    const { context, page, state } = await fixture();
    try {
      await open(page);
      await directory(page).getByText("FM-000013", { exact: true }).waitFor();
      const next = page.getByRole("button", { name: "Next request page", exact: true });
      await next.evaluate((button) => button.click());
      await directory(page).getByText("FM-000001", { exact: true }).waitFor();
      // Wait beyond the original initialization timer to catch a delayed reset.
      await page.waitForTimeout(350);
      await directory(page).getByText("13 request(s) · Page 2 of 2", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Previous request page", exact: true }).click();
      await directory(page).getByText("FM-000013", { exact: true }).waitFor();
      await next.click();
      await directory(page).getByText("FM-000001", { exact: true }).waitFor();

      if (iteration === 4) {
        const search = page.getByLabel("Search my requests", { exact: true });
        await search.fill("  ");
        await page.waitForTimeout(350);
        await directory(page).getByText("13 request(s) · Page 2 of 2", { exact: true }).waitFor();
        await search.fill("FM-000003");
        await search.fill("FM-000002");
        await directory(page).getByText("1 request(s) · Page 1 of 1", { exact: true }).waitFor();
        await directory(page).getByText("FM-000002", { exact: true }).waitFor();
        await page.getByLabel("Request category", { exact: true }).selectOption("logistics");
        await page.getByText("No matching requests", { exact: true }).waitFor();
        await page.getByLabel("Request category", { exact: true }).selectOption("transport");
        await directory(page).getByText("FM-000002", { exact: true }).waitFor();
        await search.fill("FM-000001");
        await page.getByRole("button", { name: "Clear filters", exact: true }).click();
        await directory(page).getByText("FM-000013", { exact: true }).waitFor();
        await next.click();
        await directory(page).getByText("FM-000001", { exact: true }).waitFor();
        await page.waitForTimeout(350);
        await directory(page).getByText("13 request(s) · Page 2 of 2", { exact: true }).waitFor();
        assert.equal(await search.inputValue(), "");
      }
      assert.deepEqual(state.errors, []);
    } finally {
      await context.close();
    }
  }
});

test("published form completion validates conditions, resists double clicks and creates a request without a booking", async () => {
  const { context, page, state } = await fixture();
  let release;
  try {
    await open(page);
    await page
      .getByLabel("Request status", { exact: true })
      .selectOption("Pending");

    await page
      .getByRole("button", { name: "New Request", exact: true })
      .click();
    const chooser = page.getByRole("dialog");
    await chooser.getByRole("button", { name: /Transport Request/ }).waitFor();
    assert.equal(
      await chooser
        .getByText("Unpublished logistics draft", { exact: true })
        .count(),
      0,
    );
    await chooser.getByRole("button", { name: /Transport Request/ }).click();
    const form = page.getByRole("dialog");
    await form
      .getByRole("button", { name: "Submit Request", exact: true })
      .click();
    await form
      .getByText("Correct the highlighted answers before submitting.", {
        exact: true,
      })
      .waitFor();
    assert.equal(state.calls.filter((c) => c.method === "POST").length, 0);
    await form.getByRole("radio", { name: "Other", exact: true }).check();
    await form.getByRole("textbox", { name: /Route details/ }).fill("abc");
    await form
      .getByText("Use at least 5 characters.", { exact: true })
      .waitFor();
    await form.getByRole("radio", { name: "Standard", exact: true }).check();
    assert.equal(
      await form.getByRole("textbox", { name: /Route details/ }).count(),
      0,
    );
    await form.getByRole("checkbox", { name: "Driver", exact: true }).check();
    state.waitSubmission = new Promise((r) => {
      release = r;
    });
    await form
      .getByRole("button", { name: "Submit Request", exact: true })
      .evaluate((button) => {
        button.click();
        button.click();
      });
    await page.waitForTimeout(100);
    assert.equal(state.calls.filter((c) => c.method === "POST").length, 1);
    release();
    await page
      .getByRole("heading", {
        name: "Request details · FM-000101",
        exact: true,
      })
      .waitFor();
    const sent = state.calls.find((c) => c.method === "POST").body;
    assert.equal(sent.templateUpdatedAt, forms[0].updatedAt);
    assert.equal(sent.values.confirmed, false);
    assert.equal(Object.hasOwn(sent.values, "route"), false);
    assert.deepEqual(sent.values.extras, ["Driver"]);
    assert.equal(
      state.calls.some(
        (c) => c.path === "/api/facility/bookings" && c.method === "POST",
      ),
      false,
    );
    await page.keyboard.press("Escape");
    await directory(page).getByText("FM-000101", { exact: true }).waitFor();
    assert.equal(
      await page.getByLabel("Request status", { exact: true }).inputValue(),
      "",
    );

    assert.deepEqual(state.errors, []);
  } finally {
    release?.();
    await context.close();
  }
});
test("previous requests display preserved question snapshots and answers", async () => {
  const { context, page, state } = await fixture();
  try {
    await open(page);
    await directory(page)
      .getByRole("row")
      .filter({ hasText: "FM-000013" })
      .getByRole("button", { name: "View Details", exact: true })
      .click();
    const details = page.getByRole("dialog");
    await details
      .getByText("Pickup point (original)", { exact: true })
      .waitFor();
    await details.getByText("Airport", { exact: true }).waitFor();
    assert.equal(
      await details
        .getByText("Renamed current question", { exact: true })
        .count(),
      0,
    );
    assert.equal(await details.getByRole("textbox").count(), 0);
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});
test("view-only and ungranted employees retain the existing access boundaries", async () => {
  const viewer = await fixture({ viewOnly: true });
  try {
    await open(viewer.page);
    await directory(viewer.page)
      .getByText("FM-000013", { exact: true })
      .waitFor();
    assert.equal(
      await viewer.page
        .getByRole("button", { name: "New Request", exact: true })
        .isDisabled(),
      true,
    );
    assert.equal(
      viewer.state.calls.some((c) => c.method === "POST"),
      false,
    );
  } finally {
    await viewer.context.close();
  }
  const absent = await fixture({ noGrant: true });
  try {
    await absent.page.goto(base + "/facility/my-requests");
    await absent.page
      .getByRole("heading", { name: "Module access required", exact: true })
      .waitFor();
    assert.equal(
      absent.state.calls.some((c) =>
        c.path.startsWith("/api/facility/my-requests"),
      ),
      false,
    );
  } finally {
    await absent.context.close();
  }
});
test("Facility-local navigation links templates and My Requests without changing global navigation", async () => {
  const { context, page, state } = await fixture();
  try {
    await page.goto(base + "/facility/e-forms");
    await page
      .getByRole("navigation", { name: "Facility sections", exact: true })
      .getByRole("link", { name: "My Requests", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "My Requests", exact: true })
      .waitFor();
    assert.deepEqual(state.errors, []);
  } finally {
    await context.close();
  }
});
test("empty and loading states are truthful and the mobile directory does not overflow the page", async () => {
  const { context, page, state } = await fixture({
    empty: true,
    delay: true,
    mobile: true,
  });
  try {
    await open(page);
    await page.getByText("Loading requests…", { exact: true }).waitFor();
    state.release();
    await page.getByText("No requests yet", { exact: true }).waitFor();
    assert.match(
      await page
        .getByRole("region", { name: "Request statistics", exact: true })
        .innerText(),
      /Total Requests\s*0/,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(state.errors, []);
  } finally {
    state.release();
    await context.close();
  }
});
test("failed request loads allow retry without inventing counts", async () => {
  const { context, page, state } = await fixture({ fail: true });
  try {
    await open(page);
    await page
      .getByText("Unable to load your requests.", { exact: true })
      .waitFor({ timeout: 20000 });
    assert.match(
      await page
        .getByRole("region", { name: "Request statistics", exact: true })
        .innerText(),
      /Total Requests\s*—/,
    );
    state.fail = false;
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await directory(page).getByText("FM-000013", { exact: true }).waitFor();
  } finally {
    await context.close();
  }
});

test("changing the signed-in account does not reuse another employee's cached request directory", async () => {
  const { context, page, state } = await fixture();
  let release;
  try {
    await open(page);
    await directory(page).getByText("FM-000013", { exact: true }).waitFor();
    state.userId = 22;
    state.waitDirectory = new Promise((resolve) => {
      release = resolve;
    });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.getByText("Loading requests…", { exact: true }).waitFor();
    assert.equal(
      await directory(page).getByText("FM-000013", { exact: true }).count(),
      0,
    );
    release();
    await directory(page)
      .getByText("Colleague confidential request", { exact: true })
      .waitFor();
    assert.equal(
      await directory(page).getByText("FM-000013", { exact: true }).count(),
      0,
    );
    assert.deepEqual(state.errors, []);
  } finally {
    release?.();
    await context.close();
  }
});
