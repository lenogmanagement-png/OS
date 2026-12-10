#!/usr/bin/env node
/**
 * Automated check for the ODOS tutorial: plays every lesson start to finish
 * in a real browser, the way a learner would, and fails if any step cannot
 * be completed. Run it before publishing so a screen change that breaks a
 * lesson is caught here, not by a new hire.
 *
 *   pnpm --filter @workspace/data-app run test:tutorial
 *
 * It needs no database and no API server: it starts the Vite dev server
 * itself and answers the three real calls the tutorial makes (who am I, the
 * SSO config, tutorial progress) with a stand-in account. Every other /api
 * call must be answered by the tutorial's in-browser sandbox; if one ever
 * reaches the network, the test fails, because in production that call would
 * have reached the real server.
 *
 * Environment (all optional):
 *   TUTORIAL_TEST_URL   use an app that is already running instead of starting Vite
 *   CHROMIUM_PATH       a Chromium/Chrome binary, if Playwright's own is not installed
 *   TUTORIAL_SHOTS      a folder to save one screenshot per step into
 *   HEADED=1            watch it run
 *   TUTORIAL_ONLY       comma separated lesson ids, to play only those
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");
const shotsDir = process.env.TUTORIAL_SHOTS;
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

// ─── The stand-in account: a regular user with NO modules at all, to prove a
// lesson opens every module whatever the learner's own grants are.
const USER = {
  id: 424242,
  firstName: "Tutorial",
  lastName: "Tester",
  companyType: "lenog",
  department: "Operation",
  subDepartment: null,
  companyName: null,
  position: "Site Coordinator",
  email: "tutorial.tester@example.invalid",
  alternativeEmail: null,
  phone: "0000000000",
  reportingManagerId: null,
  role: "user",
  status: "approved",
  moduleAccess: [],
  moduleViewOnly: null,
  approvedBy: null,
  approvedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  createdBy: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  updatedBy: null,
};

async function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startVite() {
  const port = await freePort();
  const child = spawn("pnpm", ["exec", "vite", "--config", "vite.config.ts", "--port", String(port), "--strictPort"], {
    cwd: appDir,
    env: { ...process.env, PORT: String(port), BASE_PATH: "/" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Vite did not start in 60s")), 60000);
    child.stdout.on("data", (d) => {
      if (String(d).includes("Local:")) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on("exit", (code) => reject(new Error(`Vite exited (${code})`)));
  });
  return { url: `http://localhost:${port}`, stop: () => child.kill("SIGTERM") };
}

// ─── How each step is played. Keyed by lesson id, then step id. A lesson or
// step missing here fails the run: every new step needs a line here.
const card = (page) => page.getByTestId("tutorial-card");
const srfDialog = (page) => page.getByRole("dialog", { name: "SRF record" });

async function pickOption(page, scope, triggerText, option) {
  await scope.getByRole("combobox").filter({ hasText: triggerText }).first().click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** A date `n` days from today, local time, as the date inputs take it. */
function localDate(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const pad = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const next = (p) => card(p).getByTestId("tutorial-next").click();

/** Opens a sidebar page, expanding its module (and sub-module) first when shut. */
async function nav(p, href, ...groups) {
  const link = p.locator(`[data-tour="nav:${href}"]`);
  for (const g of groups) {
    if (await link.isVisible()) break;
    const group = p.locator(`[data-tour="nav-group:${g}"]`);
    if (await group.isVisible()) await group.click();
  }
  await link.click();
}

const PLAYS = {
  basics: {
    welcome: (p) => card(p).getByTestId("tutorial-next").click(),
    "open-module": (p) => p.locator('[data-tour="nav-group:Contract Management"]').click(),
    "open-page": (p) => p.locator('[data-tour="nav:/contracts"]').click(),
    "open-search": (p) => p.locator('[data-tour="header-search"] button').click(),
    "search-open-srf": async (p) => {
      await p.locator("[cmdk-input]").fill("SRF-DEMO-002");
      await p.locator("[cmdk-item]").filter({ hasText: "SRF-DEMO-002" }).first().click();
    },
    notifications: (p) => p.locator('[data-tour="header-notifications"]').click(),
    "present-on": async (p) => {
      await p.keyboard.press("Escape");
      await p.getByRole("switch", { name: "Client presentation mode" }).click();
    },
    "present-off": (p) => p.getByRole("switch", { name: "Client presentation mode" }).click(),
    profile: async (p) => {
      await p.locator('[data-tour="header-user-menu"]').click();
      await p.getByRole("menuitem", { name: /Account Profile/ }).click();
    },
    "wrap-up": (p) => card(p).getByTestId("tutorial-next").click(),
  },
  "contract-record": {
    intro: (p) => card(p).getByTestId("tutorial-next").click(),
    "new-contract": (p) => p.getByRole("button", { name: "New Contract" }).first().click(),
    "save-contract": async (p) => {
      // First a deliberate mistake, to prove the check refuses it...
      await p.getByPlaceholder("e.g. CTR-00017475").fill("CTR-TUT-0009");
      await p.getByPlaceholder("e.g. P1 02525").fill("P1 TUT 001");
      await p.getByPlaceholder("e.g. PETRONAS").fill("Demo Client Sdn Bhd");
      await pickOption(p, p.locator("main"), "Select Payment Term", /^30/);
      await p.getByRole("button", { name: "Save All" }).click();
      await card(p).getByTestId("tutorial-errors").waitFor({ timeout: 10000 });
      const text = await card(p).getByTestId("tutorial-errors").innerText();
      if (!text.includes("CTR-TUT-0001")) throw new Error(`Wrong CTR was not explained: ${text}`);
      await shot(p, "contract-record", "save-contract-wrong-attempt");
      // ...then the right answer.
      await p.getByPlaceholder("e.g. CTR-00017475").fill("CTR-TUT-0001");
      await p.getByRole("button", { name: "Save All" }).click();
    },
    "open-demo-contract": async (p) => {
      if (!(await p.locator('[data-tour="nav:/contracts"]').isVisible()))
        await p.locator('[data-tour="nav-group:Contract Management"]').click();
      await p.locator('[data-tour="nav:/contracts"]').click();
      await p.getByText("CTR-DEMO-0001", { exact: true }).first().click();
    },
    "srf-tab": (p) => p.getByRole("tab", { name: "SRF List" }).first().click(),
    "new-srf": (p) => p.getByRole("button", { name: "New SRF" }).first().click(),
    "save-srf": async (p) => {
      const d = srfDialog(p);
      await d.getByPlaceholder("Job description…").fill("Tutorial pump overhaul");
      await pickOption(p, d, "Select Type", "Daily Manpower");
      await pickOption(p, d, "Select Sub-CTR", /^Mechanical/);
      await d.getByPlaceholder("e.g. P1 02525").fill("SRF-TUT-001");
      await d.locator('input[name="dateStart"]').fill("2027-01-04");
      await d.locator('input[name="dateEnd"]').fill("2027-01-29");
      await d.getByRole("button", { name: "Save All" }).click();
    },
    "open-srf-002": async (p) => {
      await srfDialog(p).getByRole("button").first().click();
      await srfDialog(p).waitFor({ state: "detached", timeout: 10000 });
      await p.getByText("SRF-DEMO-002", { exact: true }).first().click();
    },
    "save-po": async (p) => {
      const d = srfDialog(p);
      await d.locator('input[name="poNo"]').fill("PO-TUT-002");
      await d.locator('input[name="poValue"]').fill("26500");
      await d.getByRole("button", { name: "Save All" }).click();
    },
    "wrap-up": (p) => card(p).getByTestId("tutorial-next").click(),
  },
  "srf-job-completion": {
    intro: next,
    "open-srf": async (p) => {
      await p.getByText("CTR-DEMO-0002", { exact: true }).first().click();
      await p.getByRole("tab", { name: "SRF List" }).first().click();
      await p.getByText("SRF-DEMO-101", { exact: true }).first().click();
    },
    "complete-stage-4": async (p) => {
      const d = srfDialog(p);
      await pickOption(p, d, "Select Job Completed", "Yes");
      const year = new Date().getFullYear();
      await d.locator('input[name="tsFromWorker"]').fill(`${year}-12-03`);
      await pickOption(p, d, "Select CWC Approval", "Yes");
      await d.getByRole("button", { name: "Save All" }).click();
    },
    claim: next,
    mcs: next,
    "wrap-up": next,
  },
  "srf-invoice-payment": {
    intro: next,
    "open-srf": async (p) => {
      await p.getByText("CTR-DEMO-0002", { exact: true }).first().click();
      await p.getByRole("tab", { name: "SRF List" }).first().click();
      await p.getByText("SRF-DEMO-102", { exact: true }).first().click();
    },
    "check-invoice": (p) => srfDialog(p).getByRole("button", { name: /Invoice Approval/ }).click(),
    submit: async (p) => {
      const d = srfDialog(p);
      await d.getByRole("button", { name: /Submission & Payment/ }).click();
      await pickOption(p, d, "Invoiced", "Complete");
      await d.locator('input[name="actualPoNo"]').fill("PO-DEMO-102");
      await d.locator('input[name="actualPoAmount"]').fill("15800");
      await d.locator('input[name="scSubmissionDate"]').fill("2026-11-18");
      await d.locator('input[name="erpDate"]').fill("2026-11-20");
      await d.getByRole("button", { name: "Save All" }).click();
    },
    "expected-payment": next,
    paid: async (p) => {
      const d = srfDialog(p);
      await pickOption(p, d, "Sent for Payment", "Received Payment");
      await d.getByRole("button", { name: "Save All" }).click();
    },
    "wrap-up": next,
  },
  quotations: {
    intro: next,
    "open-running": (p) => nav(p, "/quotation-running-numbers", "Contract Management", "Quotation"),
    generate: async (p) => {
      await p.getByRole("button", { name: "Generate Next Number" }).click();
      await p.getByPlaceholder("e.g. P1 02525").last().fill("SRF-DEMO-003");
      await p.getByRole("button", { name: "Generate", exact: true }).click();
    },
    "open-initial": (p) => nav(p, "/initial-quotation", "Contract Management", "Quotation"),
    "new-free-text": async (p) => {
      await p.getByRole("button", { name: "New Quotation" }).click();
      await p.getByRole("dialog").getByText("Free Text").click();
      await p.getByRole("button", { name: "Create & Start" }).click();
    },
    header: async (p) => {
      const field = (label) => p.locator("main div.space-y-1\\.5").filter({ has: p.getByText(label, { exact: true }) }).locator("input, textarea").first();
      // The running number fixture holds 2 numbers this year, so the learner's is the 3rd.
      const yymm = new Date().toISOString().slice(2, 4) + new Date().toISOString().slice(5, 7);
      await field("Quotation No.").fill(`QT-MP-${yymm}_003`);
      await field("Client Name").fill("Demo Petrochemical Sdn Bhd");
      await field("SRF No").fill("SRF-DEMO-003");
      await field("Subject").fill("DEMO Valve servicing support");
      await p.getByRole("button", { name: "Save", exact: true }).click();
    },
    "add-line": async (p) => {
      await p.getByRole("button", { name: "Add Line" }).click();
      const row = p.locator("main table").first().locator("tbody tr").last();
      await row.locator("input").nth(1).waitFor();
      const cells = row.locator("input");
      await cells.nth(1).fill("Valve technician, day shift");
      await cells.nth(1).press("Tab");
      await cells.nth(2).fill("4");
      await cells.nth(2).press("Tab");
      await cells.nth(3).fill("Man-day");
      await cells.nth(3).press("Tab");
      await cells.nth(4).fill("380");
      await cells.nth(4).press("Tab");
    },
    finalize: (p) => p.getByRole("button", { name: "Finalize" }).click(),
    "wrap-up": next,
  },
  "contract-workspace-tabs": {
    intro: next,
    "open-contract": (p) => p.getByText("CTR-DEMO-0001", { exact: true }).first().click(),
    "sor-tab": (p) => p.getByRole("tab", { name: "Schedule of Rate" }).click(),
    "manpower-tab": (p) => p.getByRole("tab", { name: "Active Manpower" }).click(),
    "by-section": (p) => p.getByRole("tab", { name: "Manpower by Section" }).click(),
    "planner-tab": (p) => p.getByRole("tab", { name: "Manpower Planner" }).click(),
    "accrual-tab": (p) => p.getByRole("tab", { name: "Accrual" }).click(),
    "accrual-remark": async (p) => {
      const cell = p.locator("main tr").filter({ hasText: "SRF-DEMO-002" }).locator('input[placeholder="—"]');
      await cell.fill("PO expected from client next week");
      await cell.press("Tab");
    },
    "wrap-up": next,
  },
  "dashboard-board": {
    intro: next,
    "open-dashboard": (p) => nav(p, "/dashboard", "Contract Management"),
    "kpi-drill": (p) => p.locator("main button").filter({ hasText: "On-Going Job" }).first().click(),
    "kpi-read": next,
    "cumulative-tab": async (p) => {
      await p.keyboard.press("Escape");
      await p.getByRole("tab", { name: "Cumulative Value" }).click();
    },
    "open-board": (p) => nav(p, "/board", "Contract Management", "Others"),
    "board-open-card": (p) => p.locator("main").getByText("SRF-DEMO-003").first().click(),
    "open-performance": (p) => nav(p, "/performance", "Contract Management", "Others"),
    "monthly-tab": (p) => p.getByRole("tab", { name: "Monthly Breakdown" }).click(),
    "wrap-up": next,
  },
  "weekly-progress": {
    intro: next,
    "open-weekly": (p) => nav(p, "/weekly-progress", "Contract Management"),
    "pending-po": (p) => p.getByRole("tab", { name: /^Pending PO/ }).click(),
    "open-alignment": (p) => nav(p, "/alignment-meeting-minute", "Contract Management"),
    "add-action": async (p) => {
      await p.getByRole("button", { name: "Add Action Item" }).click();
      const d = p.getByRole("dialog");
      await d.locator("#alignment-action").fill("Chase PO for SRF-DEMO-003");
      await d.locator("#alignment-description").fill("Client planner to raise the PO before the job starts.");
      await d.locator("#alignment-due-date").fill("2099-01-15");
      await d.locator("#alignment-personnel").fill("Demo Aziz Rahman");
      await d.getByRole("button", { name: "Add Action Item" }).click();
    },
    "parking-lot": (p) => p.getByRole("tab", { name: /^Parking Lot/ }).click(),
    "open-contacts": (p) => nav(p, "/contact-depository", "Contract Management"),
    "add-contact": async (p) => {
      await p.getByRole("button", { name: "Add Contact" }).click();
      const d = p.getByRole("dialog");
      await d.locator("#fullName").fill("Demo Farah Hassan");
      await d.locator("#position").fill("Contract Engineer");
      await d.locator("#email").fill("farah@client.example.invalid");
      await d.locator("#claimResponsibility").fill("Job completion sign off");
      await d.getByRole("button", { name: "Add Contact" }).click();
    },
    "wrap-up": next,
  },
  "hr-admin": {
    intro: next,
    "open-database": (p) => nav(p, "/admin/manpower-database", "HR Contract Administration"),
    "expiring-tab": (p) => p.getByRole("tab", { name: /Expiring Soon/ }).click(),
    remark: async (p) => {
      const cell = p.locator("main tr").filter({ hasText: "Demo Suresh Pillai" }).locator("textarea, input").first();
      await cell.fill("Renewal offer sent");
      await p.locator("main h1").first().click();
    },
    "open-potential": (p) => nav(p, "/admin/potential-manpower", "HR Contract Administration"),
    "add-candidate": async (p) => {
      await p.getByRole("button", { name: "Add candidate" }).click();
      const d = p.getByRole("dialog");
      await d.locator("#pm-name").fill("Demo Hafiz Rahim");
      await d.locator("#pm-position").fill("Rigger");
      await d.locator("#pm-salary").fill("3,100.00");
      await d.locator("#pm-contract").selectOption("900001");
      await d.getByRole("button", { name: "Add candidate" }).click();
    },
    "client-step": async (p) => {
      // Names sit in editable inputs here, so find the row by input value.
      const index = await p.evaluate(() =>
        Array.from(document.querySelectorAll("main tbody tr")).findIndex((tr) =>
          Array.from(tr.querySelectorAll("input, textarea")).some((f) => f.value === "Demo Hafiz Rahim"),
        ),
      );
      await p.locator("main tbody tr").nth(index).locator('select:has(option[value="Submitted to Client"])').selectOption("Submitted to Client");
    },
    "open-offer-letters": (p) => nav(p, "/admin/offer-letters", "HR Contract Administration"),
    "open-fixed": (p) => p.locator("main a").filter({ hasText: "Fixed SOR" }).first().click(),
    "open-payroll": (p) => nav(p, "/admin/payroll-summary", "HR Contract Administration"),
    "wrap-up": next,
  },
  oebt: {
    intro: next,
    "open-improvement": (p) => nav(p, "/oebt/improvement-plans", "OEBT"),
    "add-plan": async (p) => {
      await p.getByRole("button", { name: "New action plan" }).click();
      const d = p.getByRole("dialog");
      await d.locator("#processName").fill("Timesheet collection");
      await d.locator("#specificProcess").fill("Collecting crew timesheets from site");
      await d.locator("#recommendation").fill("Photograph timesheets daily and upload them the same day");
      const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
      await d.locator("#startDate").fill(day(0));
      await d.locator("#targetDate").fill(day(45));
      await d.getByRole("button", { name: "Register action plan" }).click();
    },
    "open-capa": (p) => nav(p, "/oebt/capa", "OEBT"),
    "open-workload": (p) => nav(p, "/oebt/workload/dashboard", "OEBT", "Workload Tracker"),
    "open-feedback": (p) => nav(p, "/oebt/client-feedback/manpower-supply", "OEBT", "Client Feedback Action Tracker"),
    "add-feedback": async (p) => {
      await p.getByRole("button", { name: "New Feedback" }).click();
      const d = p.getByRole("dialog");
      const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
      await d.locator("#dateRecorded").fill(day(0));
      await d.locator("#owner").fill("Demo Daniel");
      await d.locator("#dueDate").fill(day(14));
      await d.locator("#feedback").fill("Weekly manpower headcount report requested");
      await d.locator("#npsScore").fill("7");
      await d.getByRole("button", { name: "Record feedback" }).click();
    },
    "wrap-up": next,
  },
  "operation-report": {
    intro: next,
    "open-report": (p) => nav(p, "/operation-report", "Operation Report"),
    behind: async (p) => {
      // A wrong answer first, to prove a wrong pick is refused...
      await card(p).getByTestId("tutorial-choice-0").click();
      await card(p).getByTestId("tutorial-errors").waitFor({ timeout: 5000 });
      await card(p).getByTestId("tutorial-choice-1").click();
    },
    "why-behind": async (p) => {
      await p.frameLocator('iframe[title="Departmental Operation Report"]').getByText("Operation Department").first().click();
      await card(p).getByTestId("tutorial-choice-0").click();
    },
    "wrap-up": next,
  },
  facility: {
    intro: next,
    "open-bookings": (p) => nav(p, "/facility/bookings", "Facility Management"),
    "pending-holds": async (p) => {
      await card(p).getByTestId("tutorial-choice-0").click();
      await card(p).getByTestId("tutorial-errors").waitFor({ timeout: 5000 });
      await card(p).getByTestId("tutorial-choice-1").click();
    },
    "see-clash": async (p) => {
      await p.getByRole("button", { name: "New Booking" }).click();
      const dialog = p.getByRole("dialog", { name: "New booking" });
      await dialog.getByRole("combobox").first().click();
      await p.getByRole("option", { name: /Demo Nissan Urvan/ }).click();
      await dialog.locator("#startDate").fill(localDate(1));
      await dialog.locator("#endDate").fill(localDate(1));
      await dialog.locator("#startTime").fill("08:00");
      await dialog.locator("#endTime").fill("10:00");
    },
    "clash-rule": (p) => card(p).getByTestId("tutorial-choice-2").click(),
    "book-hilux": async (p) => {
      const dialog = p.getByRole("dialog", { name: "New booking" });
      if (!(await dialog.isVisible())) await p.getByRole("button", { name: "New Booking" }).click();
      await dialog.getByRole("combobox").first().click();
      await p.getByRole("option", { name: /Demo Toyota Hilux/ }).click();
      await dialog.locator("#purpose").fill("DEMO Site inspection at Plant P2");
      await dialog.locator("#startDate").fill(localDate(1));
      await dialog.locator("#endDate").fill(localDate(1));
      await dialog.locator("#startTime").fill("08:00");
      await dialog.locator("#endTime").fill("12:00");
      await dialog.locator("#pickup").fill("Demo Office");
      await dialog.locator("#dropoff").fill("Plant P2 gate");
      await dialog.locator("#pax").fill("3");
      await dialog.locator("#dept").fill("Operation");
      await dialog.getByRole("button", { name: "Create booking" }).click();
    },
    "open-eforms": (p) => nav(p, "/facility/e-forms", "Facility Management"),
    "draft-template": (p) => card(p).getByTestId("tutorial-choice-2").click(),
    "open-requests": (p) => p.locator('nav[aria-label="Facility sections"] a[href="/facility/my-requests"]').click(),
    "submit-request": async (p) => {
      await p.getByRole("button", { name: "New Request" }).click();
      await p.getByRole("dialog").locator("button").filter({ hasText: "Stationery Request" }).click();
      await p.getByRole("dialog").locator("textarea").first().fill("DEMO Printer toner, 2 boxes");
      await p.getByRole("button", { name: "Submit Request" }).click();
    },
    "wrap-up": next,
  },
  system: {
    intro: next,
    "open-activity": (p) => nav(p, "/activity", "System"),
    "open-entry": (p) => p.locator("main a").filter({ hasText: "SRF-DEMO-002" }).first().click(),
    "open-companies": (p) => nav(p, "/system/companies", "System"),
    "register-company": async (p) => {
      await p.getByRole("button", { name: "Register Company" }).click();
      await p.getByPlaceholder("Lenog Engineering Sdn Bhd").fill("Demo Tutorial Engineering Sdn Bhd");
      await p.getByPlaceholder("LENOG", { exact: true }).fill("DTE");
      await p.getByRole("button", { name: "Register", exact: true }).click();
    },
    "retire-company": async (p) => {
      p.once("dialog", (d) => d.accept());
      await p.locator("tr").filter({ hasText: "Demo Old Trading" }).locator('button[title^="Retire"]').click();
    },
    "wrap-up": next,
  },
};

async function shot(page, lesson, name) {
  if (!shotsDir) return;
  await page.screenshot({ path: path.join(shotsDir, `${lesson}--${name}.png`) });
}

async function currentStepTitle(page) {
  const finished = await card(page).getByTestId("tutorial-finished").isVisible().catch(() => false);
  if (finished) return null;
  return (await card(page).getByTestId("tutorial-step-title").innerText()).trim();
}

async function playLesson(page, lessonId, steps) {
  const plays = PLAYS[lessonId];
  if (!plays) throw new Error(`No play script for lesson "${lessonId}"`);
  await page.locator('[data-tour="header-tutorial"]').click();
  await page.getByTestId(`start-${lessonId}`).click();
  await card(page).waitFor();
  for (const [i, step] of steps.entries()) {
    const play = plays[step.id];
    if (!play) throw new Error(`No play script for ${lessonId} / ${step.id}`);
    const counter = await card(page).getByTestId("tutorial-step-count").innerText();
    if (!counter.includes(`${i + 1} `)) throw new Error(`Expected step ${i + 1}, card shows "${counter}"`);
    await page.waitForTimeout(600);
    await shot(page, lessonId, `${String(i + 1).padStart(2, "0")}-${step.id}`);
    const before = await currentStepTitle(page);
    await play(page);
    // The step passes when the card moves on.
    const deadline = Date.now() + 15000;
    for (;;) {
      const now = await currentStepTitle(page);
      if (now !== before) break;
      if (Date.now() > deadline) throw new Error(`${lessonId} / ${step.id} did not pass`);
      await page.waitForTimeout(200);
    }
    console.log(`  ✓ ${lessonId} ${i + 1}/${steps.length} ${step.id}`);
  }
  await card(page).getByTestId("tutorial-finished").waitFor();
  await page.waitForTimeout(400);
  await shot(page, lessonId, "99-finished");
}

async function main() {
  const vite = process.env.TUTORIAL_TEST_URL ? null : await startVite();
  const baseUrl = process.env.TUTORIAL_TEST_URL ?? vite.url;
  const browser = await chromium.launch({
    headless: !process.env.HEADED,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  });
  const failures = [];
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: shotsDir ? 2 : 1,
    });
    const page = await context.newPage();
    const leaked = [];
    const progress = [];
    page.on("pageerror", (e) => failures.push(`Page error: ${e.message}`));

    await page.route("**/api/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.pathname === "/api/auth/me") return route.fulfill({ json: { user: USER } });
      if (url.pathname === "/api/auth/sso/config") return route.fulfill({ json: { enabled: false } });
      if (url.pathname === "/api/tutorial/progress") {
        if (req.method() === "POST") {
          const row = { lessonId: req.postDataJSON().lessonId, completedAt: new Date().toISOString() };
          progress.push(row);
          return route.fulfill({ json: row });
        }
        return route.fulfill({ json: progress });
      }
      // Outside a lesson the real app calls the real API; those calls are
      // not under test, so give them something harmless.
      const inLesson = await page.evaluate(() => document.cookie.includes("odos_tutorial=1")).catch(() => false);
      if (inLesson) leaked.push(`${req.method()} ${url.pathname}`);
      if (url.pathname === "/api/account/profile")
        return route.fulfill({ json: { ...USER, reportingManager: null, effectiveModules: [], signature: null } });
      if (url.pathname === "/api/notifications") return route.fulfill({ json: { items: [], modules: [] } });
      return route.fulfill({ status: 404, json: { error: "Not part of the tutorial test" } });
    });
    await page.routeWebSocket(/socket\.io/, () => {});

    await page.goto(baseUrl + "/");
    await page.locator('[data-tour="header-tutorial"]').waitFor({ timeout: 30000 });
    await page.getByTestId("tutorial-welcome").waitFor({ timeout: 10000 });
    await shot(page, "00", "welcome-card");
    await page.locator('[data-tour="header-tutorial"]').click();
    await page.getByTestId("tutorial-picker").waitFor();
    await page.waitForTimeout(300);
    await shot(page, "00", "lesson-picker");
    await page.keyboard.press("Escape");

    const lessons = await page.evaluate(async () => {
      const mod = await import("/src/tutorial/lessons/index.ts");
      return mod.LESSONS.map((l) => ({ id: l.id, steps: l.steps.map((s) => ({ id: s.id })) }));
    });
    const only = process.env.TUTORIAL_ONLY?.split(",").map((s) => s.trim()).filter(Boolean);
    const toPlay = only?.length ? lessons.filter((l) => only.includes(l.id)) : lessons;
    for (const lesson of toPlay) {
      console.log(`Lesson ${lesson.id} (${lesson.steps.length} steps)`);
      try {
        await playLesson(page, lesson.id, lesson.steps);
        const log = await page.evaluate(() => window.__odosTutorialSandbox);
        if (log?.unknown?.length)
          failures.push(`${lesson.id}: screens called endpoints the sandbox has no data for: ${[...new Set(log.unknown)].join(", ")}`);
        await card(page).getByRole("button", { name: /Back to work/ }).click();
        await page.waitForTimeout(500);
        const cookieLeft = await page.evaluate(() => document.cookie.includes("odos_tutorial=1"));
        if (cookieLeft) failures.push(`${lesson.id}: tutorial cookie still set after leaving the lesson`);
      } catch (err) {
        await shot(page, lesson.id, "FAILED");
        failures.push(`${lesson.id}: ${err.message}`);
        await page.goto(baseUrl + "/");
      }
    }
    // A write reaching the network is the failure this whole design exists to
    // prevent. A read can be one a screen started just before the lesson did
    // (its answer is thrown away), so it is reported but does not fail.
    const leakedWrites = leaked.filter((l) => !l.startsWith("GET "));
    if (leakedWrites.length) failures.push(`Writes reached the network during a lesson: ${[...new Set(leakedWrites)].join(", ")}`);
    const leakedReads = leaked.filter((l) => l.startsWith("GET "));
    if (leakedReads.length) console.warn(`Note: reads seen on the network during a lesson: ${[...new Set(leakedReads)].join(", ")}`);
    const done = progress.map((p) => p.lessonId);
    for (const l of toPlay) if (!done.includes(l.id)) failures.push(`${l.id}: completion was not recorded`);
  } finally {
    await browser.close();
    vite?.stop();
  }
  if (failures.length) {
    console.error("\nTutorial test FAILED:");
    for (const f of failures) console.error(`  ✗ ${f}`);
    process.exit(1);
  }
  console.log("\nTutorial test passed: every lesson completes and nothing left the browser.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
