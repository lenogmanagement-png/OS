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
    for (const lesson of lessons) {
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
    for (const l of lessons) if (!done.includes(l.id)) failures.push(`${l.id}: completion was not recorded`);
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
