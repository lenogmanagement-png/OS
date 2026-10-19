// Run against a local Vite preview; APIs are fixtures and never touch real data.
import { test } from "node:test";
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");

test("dashboard cards and charts open filtered dialogs without navigating", async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    const requests = [];
    let drilldownRows = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/socket.io/**", (route) => route.abort());
    await page.route("**/api/**", (route) => {
      const url = new URL(route.request().url());
      const json = (body) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
      if (url.pathname === "/api/auth/me") return json({ user: {
        id: 11, firstName: "Fixture", lastName: "Employee", email: "fixture@example.invalid",
        companyType: "lenog", department: "Operation", role: "super_admin", status: "approved",
        moduleAccess: null, moduleViewOnly: [],
      } });
      if (url.pathname === "/api/notifications") return json({ modules: [], items: [] });
      if (url.pathname === "/api/workspace/tasks") return json({ categories: [] });
      if (url.pathname === "/api/dashboard/commercial-summary/srfs") {
        requests.push(url.searchParams);
        return json({ bucket: url.searchParams.get("bucket"), label: "Fixture SRFs", count: drilldownRows.length, rows: drilldownRows });
      }
      if (url.pathname === "/api/dashboard/commercial-summary") return json({
        kpis: Object.fromEntries([
          "srfReceived", "poReceived", "onGoingJob", "completedJob", "pendingToSc", "pendingPayment",
          "sentForPayment", "paid", "totalPoAmount", "totalInvoiceAmount", "srfSubmittedAmount",
          "pendingToScAmount", "pendingPaymentAmount", "paidAmount",
        ].map((key) => [key, 1])),
        srfStatusDonut: [{ name: "Submitted", value: 1 }],
        cwcStatusDonut: [{ name: "Yes", value: 1 }],
        scStatusDonut: [{ name: "Yes", value: 1 }],
        paymentStatusDonut: [{ name: "Received Payment", value: 1 }],
        jobTypeMonthly: [{ month: "2026-10", Maintenance: 1 }],
        srfTypeMonthly: [], srfTypes: [], sectionPoAmounts: [], sectionUtilisation: [], sectionMonthly: [],
        poVsClaimMonthly: [], netTransactionMonthly: [], costMarginMonthly: [], latestContractEndDate: null,
        departmentAmounts: { mtce: [], nonMtce: [] }, plants: [],
      });
      if (url.pathname === "/api/dashboard/s-curve") return json({ series: [], counts: { po: 0, srf: 0, sc: 0, payment: 0 }, totals: {}, implausibleDates: 0 });
      return json([]);
    });
    await page.goto(`${process.env.OPS_TEST_URL || "http://127.0.0.1:4182"}/dashboard`);
    await page.getByRole("button", { name: "SRF Received", exact: false }).waitFor();
    await page.getByRole("button", { name: "Active contracts only", exact: true }).click();
    const originalUrl = page.url();
    const cards = [
      ["Pending to SC (RM)", "pendingToSc"], ["Pending Payment (RM)", "pendingPayment"],
      ["Total Paid (RM)", "paid"], ["SRF Received", "srfReceived"], ["PO Received", "poReceived"],
      ["On-Going Job", "onGoingJob"], ["Completed Job", "completedJob"],
      ["Pending To SC", "pendingToSc"], ["Sent for Payment", "sentForPayment"], ["Paid", "paid"],
    ];
    for (const [title, bucket] of cards) {
      const card = page.locator(`button[title="${title}"]`);
      await card.click();
      const dialog = page.getByRole("dialog");
      await dialog.getByText("No SRFs in this bucket under the current filters.").waitFor();
      assert.equal(page.url(), originalUrl, title);
      assert.equal(requests.at(-1).get("bucket"), bucket, title);
      assert.equal(requests.at(-1).get("activeOnly"), "true", title);
      if (title === "SRF Received") await page.keyboard.press("Escape");
      else await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await page.getByRole("button", { name: "Active contracts only", exact: true }).getAttribute("aria-pressed"), "true");
    }
    const sector = page.locator(".recharts-pie-sector").first();
    const box = await sector.boundingBox();
    // Click the ring rather than its hollow centre.
    await sector.click({ position: { x: box.width * 0.85, y: box.height * 0.5 } });
    await page.getByRole("dialog").getByText("No SRFs in this bucket under the current filters.").waitFor();
    assert.equal(page.url(), originalUrl);
    assert.equal(requests.at(-1).get("srfStatus"), "submitted");
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.locator(".recharts-bar-rectangle").first().click();
    await page.getByRole("dialog").getByText("No SRFs in this bucket under the current filters.").waitFor();
    assert.equal(requests.at(-1).get("jobType"), "Maintenance");
    assert.equal(requests.at(-1).get("month"), "2026-10");
    assert.equal(page.url(), originalUrl);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    drilldownRows = [
      { id: 7, parentContractId: 42, srfReference: "SRF-007", description: "Maintenance work",
        quotationValue: "1234.50", poValue: "2000.00", srfSubmission: "Complete",
        invoiceAmount: "1800.25", paymentStatus: "Sent for Payment" },
      { id: 8, parentContractId: 42, srfReference: "SRF-008", description: null,
        quotationValue: null, poValue: 0, srfSubmission: null,
        invoiceAmount: null, paymentStatus: null },
    ];
    await page.locator('button[title="SRF Received"]').click();
    const dialog = page.getByRole("dialog");
    const reference = dialog.getByRole("link", { name: "SRF-007", exact: true });
    await reference.waitFor();
    assert.deepEqual(await dialog.getByRole("columnheader").allTextContents(), [
      "SRF Reference", "Description", "Quotation Value", "PO Value", "SRF Submission", "Invoice Amount", "ERP Status",
    ]);
    assert.equal(await reference.getAttribute("href"), "/contracts/42?srf=7");
    assert.deepEqual(await dialog.locator("tbody tr").first().locator("td").allTextContents(), [
      "SRF-007", "Maintenance work", "RM 1,234.50", "RM 2,000.00", "Complete", "RM 1,800.25", "Sent for Payment",
    ]);
    assert.deepEqual(await dialog.locator("tbody tr").last().locator("td").allTextContents(), [
      "SRF-008", "—", "—", "RM 0.00", "—", "—", "—",
    ]);
    assert.equal(page.url(), originalUrl);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
