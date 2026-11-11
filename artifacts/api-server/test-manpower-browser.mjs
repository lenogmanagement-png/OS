import { build } from "esbuild";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";

const root = path.resolve(import.meta.dirname, "../..");
const directory = await mkdtemp(path.join(tmpdir(), "lenog-manpower-browser-"));
const cleanEnv = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  LANG: "C.UTF-8",
  NODE_ENV: "production",
  LOG_LEVEL: "silent",
};
const children = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = async () => {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  return port;
};
const run = (cmd, args) => {
  const result = spawnSync(cmd, args, { env: cleanEnv, encoding: "utf8" });
  if (result.status !== 0)
    throw new Error(`${cmd} failed: ${result.stderr || result.stdout}`);
};
let socket,
  pgStarted = false;
try {
  const pgPort = await freePort(),
    debugPort = await freePort(),
    uiPort = await freePort();
  const vite = spawn(
    "pnpm",
    ["--filter", "@workspace/data-app", "run", "dev"],
    {
      cwd: root,
      env: {
        ...cleanEnv,
        NODE_ENV: "test",
        PORT: String(uiPort),
        BASE_PATH: "/",
      },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    },
  );
  children.push(vite);
  let viteLog = "";
  vite.stdout.on("data", (d) => (viteLog += d));
  vite.stderr.on("data", (d) => (viteLog += d));
  const uiBase = `http://127.0.0.1:${uiPort}`;
  let uiReady = false;
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(uiBase)).ok) {
        uiReady = true;
        break;
      }
    } catch {}
    await sleep(100);
  }
  assert.ok(uiReady, `Isolated Vite failed: ${viteLog}`);
  run("initdb", [
    "-D",
    path.join(directory, "pg"),
    "-A",
    "trust",
    "--no-locale",
    "-U",
    "fixture",
  ]);
  run("pg_ctl", [
    "-D",
    path.join(directory, "pg"),
    "-l",
    path.join(directory, "pg.log"),
    "-o",
    `-h 127.0.0.1 -p ${pgPort} -k ${directory}`,
    "-w",
    "start",
  ]);
  pgStarted = true;
  const outfile = path.join(directory, "fixture.mjs");
  await build({
    entryPoints: [path.join(import.meta.dirname, "test/manpower-fixture.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    external: ["pg-native"],
    banner: {
      js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
    },
    plugins: [
      {
        name: "disposable-loopback-database",
        setup(b) {
          b.onLoad({ filter: /lib\/db\/src\/client\.ts$/ }, () => ({
            contents: `import pg from 'pg'; import { drizzle } from 'drizzle-orm/node-postgres';
          export const pool = new pg.Pool({connectionString: ${JSON.stringify(`postgresql://fixture@127.0.0.1:${pgPort}/postgres`)}});
          export const db = drizzle(pool);`,
            loader: "js",
          }));
        },
      },
    ],
  });
  const api = spawn(process.execPath, [outfile], {
    env: cleanEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(api);
  let apiLog = "",
    apiError = "";
  api.stdout.on("data", (d) => (apiLog += d));
  api.stderr.on("data", (d) => (apiError += d));
  for (let i = 0; i < 100 && !apiLog.trim() && api.exitCode === null; i++)
    await sleep(100);
  assert.ok(apiLog.trim(), `Fixture API failed: ${apiError}`);
  const apiBase = `http://127.0.0.1:${JSON.parse(apiLog.trim()).port}`;
  const request = async (pathname, data, role = "super_admin") => {
    const r = await fetch(apiBase + pathname, {
      method: data ? "PATCH" : "GET",
      headers: { "content-type": "application/json", "x-test-role": role },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    return { status: r.status, body: await r.json() };
  };
  const list = async () =>
    (await request("/api/contracts/987654/manpower")).body.sort(
      (a, b) => a.id - b.id,
    );
  const baseline = await list();
  assert.equal(baseline.length, 2);
  for (const role of [
    "user",
    "hr_super_admin",
    "hse_super_admin",
    "anonymous",
  ]) {
    assert.equal(
      (
        await request(
          "/api/manpower/1",
          { contractEndDate: "2027-01-01" },
          role,
        )
      ).status,
      role === "anonymous" ? 401 : 403,
    );
  }
  console.log(
    "PASS: Real PostgreSQL API rejects unauthorized and unauthenticated date updates.",
  );

  const chrome = spawn(
    process.env.CHROMIUM_PATH || "/repl/tools/bin/chromium",
    [
      "--headless",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${directory}/chrome`,
      "about:blank",
    ],
    { stdio: "ignore", env: cleanEnv },
  );
  children.push(chrome);
  let targets;
  for (let i = 0; i < 100; i++) {
    try {
      targets = await fetch(`http://127.0.0.1:${debugPort}/json`).then((r) =>
        r.json(),
      );
      break;
    } catch {
      await sleep(100);
    }
  }
  socket = new WebSocket(
    targets.find((t) => t.type === "page").webSocketDebuggerUrl,
  );
  await new Promise((r, j) => {
    socket.onopen = r;
    socket.onerror = j;
  });
  let sequence = 0,
    role = "super_admin";
  const pending = new Map(),
    errors = [],
    patches = [];
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const user = () => ({
    id: 11,
    firstName: "Test",
    lastName: "Admin",
    email: "fixture@example.invalid",
    role,
    status: "approved",
    moduleAccess: ["contract_management"],
    moduleViewOnly: [],
  });
  const mock = async (req) => {
    const pathname = new URL(req.url).pathname;
    if (pathname === "/api/notifications")
      return { status: 200, body: { items: [], modules: [] } };
    if (pathname === "/api/auth/me")
      return { status: 200, body: { user: user() } };
    if (
      pathname === "/api/contracts/987654/manpower" ||
      /^\/api\/manpower\/\d+$/.test(pathname)
    ) {
      if (req.method === "PATCH") patches.push(JSON.parse(req.postData));
      return request(
        pathname,
        req.postData ? JSON.parse(req.postData) : undefined,
        role,
      );
    }
    if (pathname === "/api/contracts/987654")
      return {
        status: 200,
        body: {
          id: 987654,
          ctrNumber: "ISOLATED-TEST",
          title: "Isolated Contract",
          contractTitle: "Isolated Contract",
          status: "Active",
          contractOwners: [{ name: "Test Owner" }, { name: "Other Owner" }],
          contractStartDate: "2026-01-01",
          contractEndDate: "2026-12-31",
        },
      };
    if (pathname.endsWith("/manpower/discarded"))
      return { status: 200, body: { count: 0, discardedAt: null } };
    if (pathname.endsWith("/sor"))
      return {
        status: 200,
        body: [
          { id: 1, itemDescription: "Technician", monthlyRate: 4000 },
          { id: 2, itemDescription: "Supervisor", monthlyRate: 5000 },
        ],
      };
    return { status: 200, body: [] };
  };
  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error
        ? p?.reject(new Error(msg.error.message))
        : p?.resolve(msg.result);
      return;
    }
    if (msg.method === "Runtime.exceptionThrown")
      errors.push(
        msg.params.exceptionDetails.exception?.description ||
          msg.params.exceptionDetails.text,
      );
    if (msg.method === "Page.javascriptDialogOpening")
      void send("Page.handleJavaScriptDialog", { accept: true });
    if (msg.method === "Fetch.requestPaused")
      void (async () => {
        try {
          const result = await mock(msg.params.request);
          await send("Fetch.fulfillRequest", {
            requestId: msg.params.requestId,
            responseCode: result.status,
            responseHeaders: [
              { name: "Content-Type", value: "application/json" },
            ],
            body: Buffer.from(JSON.stringify(result.body)).toString("base64"),
          });
        } catch (e) {
          errors.push(e.message);
        }
      })();
  };
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails)
      throw new Error(
        r.exceptionDetails.exception?.description || r.exceptionDetails.text,
      );
    return r.result.value;
  };
  const waitFor = async (expression) => {
    for (let i = 0; i < 150; i++) {
      if (await evaluate(`document.body && (${expression})`)) return;
      await sleep(100);
    }
    throw new Error(
      `Timed out: ${expression}\n${await evaluate("document.body.innerText.slice(-3500)")}\n${errors.join("\n")}`,
    );
  };
  const click = async (text, scope = "document") =>
    evaluate(
      `[...${scope}.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}).click()`,
    );
  const panel = `document.querySelector('[role="tabpanel"][data-state="active"] [role="tabpanel"][data-state="active"]')`;
  const dateInput = (which) =>
    `[...document.querySelectorAll('label')].find(e=>e.textContent.trim()==='Contract ${which} Date for Linked Fixture').querySelector('input')`;
  const setValue = (expr, value) =>
    evaluate(
      `(()=>{const el=${expr};Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
  const reload = async () => {
    const previous = await evaluate("performance.timeOrigin");
    await send("Page.reload", { ignoreCache: true });
    for (let i = 0; i < 150; i++) {
      try {
        if ((await evaluate("performance.timeOrigin")) !== previous) return;
      } catch {}
      await sleep(100);
    }
    throw new Error("Page reload did not commit");
  };
  const openManpower = async () => {
    await waitFor(
      `[...document.querySelectorAll('[role="tab"]')].some(e=>e.textContent.trim()==='Active Manpower')`,
    );
    await evaluate(
      `[...document.querySelectorAll('[role="tab"]')].find(e=>e.textContent.trim()==='Active Manpower').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}))`,
    );
    await waitFor(`${panel}?.innerText.includes('Linked Fixture')`);
  };
  const save = async () => {
    await evaluate(
      `[...${panel}.querySelectorAll('button')].find(b=>/^Save/.test(b.textContent.trim())).click()`,
    );
    await waitFor(
      `document.querySelector('[role="dialog"]')?.innerText.includes('Review changes')`,
    );
    await click("Confirm Save", `document.querySelector('[role="dialog"]')`);
  };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*://*/api/*" }] });
  await send("Page.navigate", { url: `${uiBase}/contracts/987654` });
  await openManpower();
  await click("Edit", panel);
  await waitFor(`document.querySelectorAll('input[type="date"]').length===4`);
  assert.equal(await evaluate(`${dateInput("Start")}.value`), "2026-01-01");
  assert.equal(await evaluate(`${dateInput("End")}.value`), "2026-12-31");
  assert.equal(
    await evaluate(
      `${dateInput("Start")}.disabled || ${dateInput("End")}.disabled`,
    ),
    false,
  );
  const duration = () =>
    evaluate(
      `${dateInput("Start")}.closest('td').lastElementChild.textContent.trim()`,
    );
  assert.equal(
    await evaluate(`${dateInput("Start")}.closest('td').children.length`),
    3,
  );
  assert.equal(await duration(), "11 months 30 days");
  await setValue(dateInput("Start"), "2026-02-01");
  await waitFor(
    `${dateInput("Start")}.closest('td').lastElementChild.textContent.trim()==='10 months 30 days'`,
  );
  await setValue(dateInput("End"), "2027-02-01");
  await waitFor(
    `${dateInput("Start")}.closest('td').lastElementChild.textContent.trim()==='12 months'`,
  );
  await save();
  await waitFor(`document.querySelectorAll('input[type="date"]').length===0`);
  assert.deepEqual(patches[0], {
    contractStartDate: "2026-02-01",
    contractEndDate: "2027-02-01",
  });
  let rows = await list();
  const withoutDates = (r) => {
    const { contractStartDate, contractEndDate, updatedAt, ...other } = r;
    return other;
  };
  assert.deepEqual(withoutDates(rows[0]), withoutDates(baseline[0]));
  assert.deepEqual(rows[1], baseline[1]);
  await reload();
  await openManpower();
  await click("Edit", panel);
  await waitFor(`document.querySelectorAll('input[type="date"]').length===4`);
  assert.equal(await evaluate(`${dateInput("Start")}.value`), "2026-02-01");
  assert.equal(await evaluate(`${dateInput("End")}.value`), "2027-02-01");
  console.log(
    "PASS: Actual Contract Record > Active Manpower > Manpower List edits both existing dates, retains three lines, recalculates duration twice, saves only dates to PostgreSQL, and retains both after full page reload.",
  );
  await setValue(dateInput("Start"), "2026-03-01");
  await setValue(dateInput("End"), "2027-03-01");
  await click("Cancel", panel);
  await waitFor(`document.querySelectorAll('input[type="date"]').length===0`);
  assert.equal(patches.length, 1);
  await click("Edit", panel);
  await waitFor(`document.querySelectorAll('input[type="date"]').length===4`);
  assert.equal(await evaluate(`${dateInput("Start")}.value`), "2026-02-01");
  assert.equal(await evaluate(`${dateInput("End")}.value`), "2027-02-01");
  await setValue(dateInput("End"), "2025-01-01");
  await save();
  await waitFor(
    `document.body.innerText.includes('Contract end date cannot be earlier')`,
  );
  assert.equal(patches.length, 1);
  assert.equal(
    await evaluate(`document.querySelectorAll('input[type="date"]').length`),
    4,
  );
  assert.equal(
    (await request("/api/manpower/1", { contractEndDate: "2025-01-01" }))
      .status,
    400,
  );
  assert.equal((await list())[0].contractEndDate, "2027-02-01");
  await click("Cancel", panel);
  await waitFor(`document.querySelectorAll('input[type="date"]').length===0`);
  console.log(
    "PASS: Cancel restores saved dates without writes; invalid range blocked in UI and real API, database dates unchanged.",
  );
  // Regression: existing salary and cost markup inputs retain their formulas and save behavior.
  await click("Edit", panel);
  await waitFor(`document.querySelectorAll('input[type="date"]').length===4`);
  const linkedRow = `${dateInput("Start")}.closest('tr')`;
  await setValue(
    `${linkedRow}.querySelector('input[type="number"][placeholder="0.00"]')`,
    "3000",
  );
  await setValue(
    `${linkedRow}.querySelector('input[placeholder="0.10"]')`,
    "0.20",
  );
  await waitFor(
    `${linkedRow}.innerText.includes('3,600.00') && ${linkedRow}.innerText.includes('500.00')`,
  );
  await save();
  await waitFor(`document.querySelectorAll('input[type="date"]').length===0`);
  rows = await list();
  assert.equal(rows[0].salary, 3000);
  assert.equal(rows[0].basicCosting, 0.2);
  assert.equal(rows[0].profitMargin, 500);
  assert.equal(rows[0].contractStartDate, "2026-02-01");
  assert.equal(rows[0].contractEndDate, "2027-02-01");
  assert.deepEqual(rows[1], baseline[1]);
  console.log(
    "PASS: Existing salary/markup editing, Total Cost, Claim Rate and Profit calculations remain functional; untouched manpower record unchanged.",
  );
  // Exercise the other existing editable fields on the unlinked fixture.
  await click("Claim Markup", panel);
  await click("Edit", panel);
  await waitFor(`document.querySelectorAll('input[type="date"]').length===4`);
  const localRow = `[...document.querySelectorAll('label')].find(e=>e.textContent.trim()==='Contract Start Date for Local Fixture').closest('tr')`;
  for (const [placeholder, value] of [
    ["Name", "Edited Local Fixture"],
    ["NRIC", "900101-14-5678"],
    ["Position", "Local Position"],
    ["Attached To", "Other Site"],
    ["Reporting Section", "Other Section"],
  ]) {
    await setValue(
      `${localRow}.querySelector('input[placeholder="${placeholder}"]')`,
      value,
    );
  }
  const choose = async (index, text) => {
    await evaluate(
      `${localRow}.querySelectorAll('[role="combobox"]')[${index}].dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))`,
    );
    await waitFor(`document.querySelector('[role="option"]') !== null`);
    await evaluate(
      `[...document.querySelectorAll('[role="option"]')].find(e=>e.textContent.trim()===${JSON.stringify(text)}).click()`,
    );
  };
  await choose(0, "Other Owner");
  await choose(1, "Supervisor");
  await choose(2, "Inactive");
  // Claim markup is the first number input when its existing visibility toggle is on.
  await setValue(
    `${localRow}.querySelector('input[type="number"][placeholder="0.00"]')`,
    "200",
  );
  await waitFor(
    `${localRow}.innerText.includes('5,200.00') && ${localRow}.innerText.includes('2,450.00')`,
  );
  await save();
  await waitFor(`document.querySelectorAll('input[type="date"]').length===0`);
  const editedLocal = (await list())[1];
  for (const [key, value] of Object.entries({
    name: "Edited Local Fixture",
    nric: "900101-14-5678",
    position: "Local Position",
    attachedTo: "Other Site",
    reportingSection: "Other Section",
    contractOwner: "Other Owner",
    contractItem: "Supervisor",
    contractItemRate: 5000,
    claimMarkup: 200,
    profitMargin: 2450,
    status: "Inactive",
    contractStartDate: "2026-01-01",
    contractEndDate: "2026-12-31",
  }))
    assert.equal(editedLocal[key], value, key);
  console.log(
    "PASS: Existing Name, NRIC, Position, Attached To, Reporting Section, Contract Owner, Contract Position/rate, Claim Markup and Status edits persist; Claim Rate and Profit recalculate; untouched local dates remain unchanged.",
  );
  role = "dc_super_admin";
  await reload();
  await openManpower();
  await click("Edit", panel);
  await waitFor(`document.querySelectorAll('input[type="date"]').length===4`);
  await setValue(dateInput("End"), "2027-03-01");
  await save();
  await waitFor(`document.querySelectorAll('input[type="date"]').length===0`);
  assert.equal((await list())[0].contractEndDate, "2027-03-01");
  role = "user";
  await reload();
  await openManpower();
  assert.equal(
    await evaluate(
      `[...${panel}.querySelectorAll('button')].some(b=>b.textContent.trim()==='Edit')`,
    ),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: Both existing authorized roles edit/save in actual UI; ordinary user has no Edit control. No uncaught browser errors.",
  );
} finally {
  socket?.close();
  for (const child of children.reverse()) {
    if (child.spawnfile === "pnpm") {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {}
    } else child.kill("SIGTERM");
    await new Promise((r) => {
      if (child.exitCode !== null) r();
      else {
        child.once("exit", r);
        setTimeout(r, 3000).unref();
      }
    });
  }
  if (pgStarted)
    run("pg_ctl", [
      "-D",
      path.join(directory, "pg"),
      "-m",
      "fast",
      "-w",
      "stop",
    ]);
  await rm(directory, { recursive: true, force: true });
}
