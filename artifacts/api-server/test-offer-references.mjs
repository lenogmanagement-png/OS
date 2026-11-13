import { build } from "esbuild";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";

// Never inherit application database credentials or contact an existing server.
const root = path.resolve(import.meta.dirname, "../..");
const directory = await mkdtemp(path.join(tmpdir(), "lenog-offer-57-"));
const cleanEnv = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  LANG: "C.UTF-8",
  NODE_ENV: "test",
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
  const r = spawnSync(cmd, args, {
    cwd: root,
    env: cleanEnv,
    encoding: "utf8",
    timeout: 60000,
  });
  if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
};
let socket,
  pgStarted = false;
try {
  run("initdb", [
    "-D",
    `${directory}/pg`,
    "-A",
    "trust",
    "--no-locale",
    "-U",
    "fixture",
  ]);
  // Unix socket only, in a new random directory. No TCP listener or existing DB.
  run("pg_ctl", [
    "-D",
    `${directory}/pg`,
    "-l",
    `${directory}/pg.log`,
    "-o",
    `-h '' -k ${directory}`,
    "-w",
    "start",
  ]);
  pgStarted = true;
  const outfile = `${directory}/fixture.mjs`;
  await build({
    entryPoints: [
      path.join(import.meta.dirname, "test/offer-reference-fixture.ts"),
    ],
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
        name: "private-socket-database-only",
        setup(b) {
          b.onLoad({ filter: /lib\/db\/src\/client\.ts$/ }, () => ({
            contents: `import pg from 'pg'; import { drizzle } from 'drizzle-orm/node-postgres';
          export const pool = new pg.Pool({host: ${JSON.stringify(directory)}, user: 'fixture', database: 'postgres'});
          export const db = drizzle(pool);`,
            loader: "js",
          }));
        },
      },
    ],
  });
  const api = spawn(process.execPath, [outfile], {
    cwd: root,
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
  assert.ok(apiLog.trim(), `Fixture failed: ${apiError}`);
  const apiBase = `http://127.0.0.1:${JSON.parse(apiLog.trim()).port}`;
  const request = async (pathname, method = "GET", body, role = "user") => {
    const r = await fetch(apiBase + pathname, {
      method,
      headers: { "content-type": "application/json", "x-test-role": role },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: r.status, body: await r.json() };
  };
  const list = async () => (await request("/api/hr/offer-letters")).body;
  const input = (overrides = {}) => ({
    letterType: "fixed_sor",
    letterDate: "2026-01-01",
    employeeName: "API Fixture",
    nric: "Fixture NRIC",
    address: "Fixture Address",
    position: "Technician",
    monthlySalary: "3000.00",
    employmentStartDate: "2026-01-01",
    employmentEndDate: "2026-12-31",
    placeOfWork: "Fixture Site",
    reportingTo: "Fixture Manager",
    contractId: null,
    ...overrides,
  });
  const post = (body, role) =>
    request("/api/hr/offer-letters", "POST", body, role);
  const patch = (id, body, role) =>
    request(`/api/hr/offer-letters/${id}`, "PATCH", body, role);
  for (const role of ["anonymous", "viewer", "no-access", "pending"]) {
    assert.equal(
      (await post(input({ manualOurRef: "LENOG/HR-OL-ECS/2026-401" }), role))
        .status,
      role === "anonymous" ? 401 : 403,
    );
    assert.equal(
      (await patch(1, { manualOurRef: "LENOG/HR-OL-ECS/2026-401" }, role))
        .status,
      role === "anonymous" ? 401 : 403,
    );
  }
  assert.equal((await list()).length, 1);
  console.log(
    "PASS: API authorization rejects anonymous, view-only, ungranted and pending users with no writes.",
  );
  const fixed = await post(
    input({
      manualOurRef: " LENOG/HR-OL-ECS/2026-141 ",
      refYear: 2099,
      runningNumber: 999,
      refSeries: "FRE",
    }),
  );
  assert.equal(fixed.status, 201, JSON.stringify(fixed));
  assert.equal(fixed.body.manualOurRef, "LENOG/HR-OL-ECS/2026-141");
  assert.equal(fixed.body.runningNumber, 2);
  assert.equal(fixed.body.refYear, 2026);
  assert.equal(fixed.body.refSeries, "ECS");
  const support = await post(
    input({
      letterType: "support_service_sor",
      manualOurRef: "LENOG/HR-OL-ECS/2026-142",
    }),
    "hr_super_admin",
  );
  assert.equal(support.status, 201);
  assert.equal(support.body.runningNumber, 3);
  const fallback = await post(input({ manualOurRef: "  " }), "super_admin");
  assert.equal(fallback.status, 201);
  assert.equal(fallback.body.runningNumber, 4);
  assert.equal(fallback.body.manualOurRef, null);
  assert.equal(
    (await post(input({ manualOurRef: fixed.body.manualOurRef }))).status,
    409,
  );
  assert.equal(
    (
      await post(
        input({
          letterType: "support_service_sor",
          manualOurRef: "LENOG/HR-OL-ECS/2026-001",
        }),
      )
    ).status,
    409,
  );
  for (const manualOurRef of [
    false,
    {},
    "LENOG/HR-OL-FRE/2026-001",
    "LENOG/HR-OL-ECS/2026-000",
    "bad",
  ])
    assert.equal((await post(input({ manualOurRef }))).status, 400);
  const unchanged = (await list()).find((r) => r.id === fixed.body.id);
  assert.equal(
    (await patch(fixed.body.id, { manualOurRef: "LENOG/HR-OL-ECS/2026-143" }))
      .status,
    403,
  );
  assert.equal(
    (await patch(1, { manualOurRef: "LENOG/HR-OL-ECS/2026-143" })).status,
    403,
  );
  assert.deepEqual(
    (await list()).find((r) => r.id === fixed.body.id),
    unchanged,
  );
  const edit = await patch(fixed.body.id, {
    employeeName: "API Fixture corrected",
    refYear: 2099,
    runningNumber: 999,
  });
  assert.equal(edit.status, 200);
  assert.equal(edit.body.manualOurRef, fixed.body.manualOurRef);
  assert.equal(edit.body.runningNumber, 2);
  assert.equal(edit.body.refYear, 2026);
  console.log(
    "PASS: Both categories persist manual references; automatic fallback keeps ECS MAX+1; duplicates, invalid format and saved-reference updates rejected; ordinary record edits preserve references.",
  );
  const concurrent = await Promise.all([
    post(input({ manualOurRef: "LENOG/HR-OL-ECS/2026-151" })),
    post(
      input({
        letterType: "support_service_sor",
        manualOurRef: "LENOG/HR-OL-ECS/2026-151",
      }),
    ),
  ]);
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [201, 409]);
  assert.equal(concurrent.find((r) => r.status === 201).body.runningNumber, 5);
  const allocated = await Promise.all(
    Array.from({ length: 3 }, () => post(input())),
  );
  assert.deepEqual(
    allocated.map((r) => r.status),
    [201, 201, 201],
  );
  assert.deepEqual(
    allocated.map((r) => r.body.runningNumber).sort(),
    [6, 7, 8],
  );
  // Reserve a future internal reference, proving rollback on collision without sequence skipping.
  assert.equal(
    (
      await post(
        input({
          letterDate: "2040-01-01",
          manualOurRef: "LENOG/HR-OL-ECS/2040-002",
        }),
      )
    ).status,
    201,
  );
  assert.equal((await post(input({ letterDate: "2040-01-01" }))).status, 409);
  assert.equal((await list()).filter((r) => r.refYear === 2040).length, 1);
  const supportAuto = await post(input({ letterType: "support_service_sor" }));
  assert.equal(supportAuto.status, 201);
  assert.equal(supportAuto.body.runningNumber, 9);
  assert.equal(supportAuto.body.manualOurRef, null);
  const contractorInput = input({
    letterType: "independent_contractor",
    position: "",
    monthlySalary: "0",
    effectiveDate: "2026-01-01",
    servicesProvided: "Fixture Services",
    ratePeriod: "maintenance",
    hourlyRate: "20",
  });
  assert.equal(
    (
      await post({
        ...contractorInput,
        manualOurRef: "LENOG/HR-OL-ECS/2026-155",
      })
    ).status,
    400,
  );
  const contractor = await post(contractorInput);
  assert.equal(contractor.status, 201);
  assert.equal(contractor.body.refSeries, "FRE");
  assert.equal(contractor.body.runningNumber, 1);
  assert.equal(contractor.body.manualOurRef, null);
  console.log(
    "PASS: Concurrent ECS requests allocate uniquely; cross-category manual duplicate race yields 201/409; future collision rolls back without advancing allocation; contractor remains FRE/001.",
  );

  const uiPort = await freePort(),
    debugPort = await freePort();
  const vite = spawn(
    "pnpm",
    ["--filter", "@workspace/data-app", "run", "dev"],
    {
      cwd: root,
      env: { ...cleanEnv, PORT: String(uiPort), BASE_PATH: "/" },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    },
  );
  children.push(vite);
  let viteLog = "";
  vite.stdout.on("data", (d) => (viteLog += d));
  vite.stderr.on("data", (d) => (viteLog += d));
  const uiBase = `http://127.0.0.1:${uiPort}`;
  let ready = false;
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(uiBase)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await sleep(100);
  }
  assert.ok(ready, viteLog);
  const chrome = spawn(
    "/repl/tools/bin/chromium",
    [
      "--headless",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${directory}/chrome`,
      "about:blank",
    ],
    { env: cleanEnv, stdio: "ignore" },
  );
  children.push(chrome);
  let targets;
  for (let i = 0; i < 100; i++) {
    try {
      targets = await fetch(`http://127.0.0.1:${debugPort}/json`).then((r) =>
        r.json(),
      );
      break;
    } catch {}
    await sleep(100);
  }
  socket = new WebSocket(
    targets.find((t) => t.type === "page").webSocketDebuggerUrl,
  );
  await new Promise((r, j) => {
    socket.onopen = r;
    socket.onerror = j;
  });
  let sequence = 0,
    viewer = false;
  const pending = new Map(),
    errors = [],
    writes = [];
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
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
    if (msg.method === "Fetch.requestPaused")
      void (async () => {
        const req = msg.params.request,
          pathname = new URL(req.url).pathname;
        let result = { status: 200, body: [] };
        try {
          if (pathname === "/api/auth/me")
            result.body = {
              user: {
                id: 11,
                firstName: "HR",
                lastName: "Fixture",
                role: "user",
                status: "approved",
                moduleAccess: ["hr_administration"],
                moduleViewOnly: viewer ? ["hr_administration"] : [],
              },
            };
          else if (pathname.startsWith("/api/hr/offer-letters")) {
            if (req.method !== "GET")
              writes.push({ method: req.method, body: req.postData });
            result = await request(
              pathname,
              req.method,
              req.postData ? JSON.parse(req.postData) : undefined,
              viewer ? "viewer" : "user",
            );
          } else if (pathname === "/api/notifications")
            result.body = { items: [], modules: [] };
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
      try {
        if (await evaluate(`Boolean(document.body && (${expression}))`)) return;
      } catch (error) {
        if (!/context|Cannot find/i.test(error.message)) throw error;
      }
      await sleep(100);
    }
    throw new Error(
      `Timed out: ${expression}\n${await evaluate("document.body.innerText.slice(-2500)")}\n${errors.join("\n")}`,
    );
  };
  const click = (text) =>
    evaluate(
      `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`,
    );
  const setValue = (id, value) =>
    evaluate(
      `(()=>{const el=document.getElementById(${JSON.stringify(id)});Object.getOwnPropertyDescriptor(el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
  const navigate = async (slug) => {
    const previous = await evaluate("performance.timeOrigin");
    await send("Page.navigate", {
      url: `${uiBase}/admin/offer-letters/${slug}`,
    });
    await waitFor(`performance.timeOrigin !== ${previous}`);
    await waitFor(
      `document.body.innerText.includes(${JSON.stringify(slug === "independent-contractor" ? "New contract" : "New offer letter")})`,
    );
  };
  const reload = async () => {
    const previous = await evaluate("performance.timeOrigin");
    await send("Page.reload", { ignoreCache: true });
    await waitFor(`performance.timeOrigin !== ${previous}`);
  };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*://*/api/*" }] });
  const pdfRefs = [];
  for (const [slug, ref, name] of [
    ["fixed", "LENOG/HR-OL-ECS/2026-241", "Browser Fixed"],
    ["support-service", "LENOG/HR-OL-ECS/2026-242", "Browser Support"],
  ]) {
    await navigate(slug);
    await click("New offer letter");
    await waitFor(`document.getElementById('manualOurRef')`);
    await setValue("manualOurRef", "LENOG/HR-OL-ECS/2026-299");
    const count = writes.length;
    await click("Cancel");
    await waitFor(`!document.querySelector('[role="dialog"]')`);
    assert.equal(writes.length, count);
    await click("New offer letter");
    await waitFor(`document.getElementById('manualOurRef')`);
    assert.equal(
      await evaluate("document.getElementById('manualOurRef').value"),
      "",
    );
    for (const [id, value] of Object.entries({
      manualOurRef: ref,
      employeeName: name,
      nric: "Fixture NRIC",
      address: "Fixture Address",
      position: "Technician",
      monthlySalary: "3000",
      letterDate: "2026-01-01",
      employmentStartDate: "2026-01-01",
      employmentEndDate: "2026-12-31",
    }))
      await setValue(id, value);
    await click("Create offer letter");
    await waitFor(
      `!document.querySelector('[role="dialog"]') && document.body.innerText.includes(${JSON.stringify(ref)})`,
    );
    await reload();
    await waitFor(
      `[...document.querySelectorAll('tr')].some(r=>r.innerText.includes(${JSON.stringify(name)}))`,
    );
    const row = `[...document.querySelectorAll('tr')].find(r=>r.innerText.includes(${JSON.stringify(name)}))`;
    await evaluate(
      `${row}.querySelector('button[title="Edit record"]').click()`,
    );
    await waitFor(`document.getElementById('manualOurRef')`);
    assert.equal(
      await evaluate("document.getElementById('manualOurRef').value"),
      ref,
    );
    assert.equal(
      await evaluate("document.getElementById('manualOurRef').readOnly"),
      true,
    );
    await click("Cancel");
    await waitFor(`!document.querySelector('[role="dialog"]')`);
    // Capture the existing print preview and download route using Chrome's PDF engine.
    await evaluate("window.print=()=>{window.__printRequested=true}");
    await evaluate(`${row}.querySelector('button[title^="Download"]').click()`);
    await waitFor(
      `window.__printRequested && document.querySelector('.offer-letter-print-area')?.textContent.includes(${JSON.stringify(ref)})`,
    );
    assert.ok(
      (await evaluate("document.title")).includes(ref.replaceAll("/", "-")),
    );
    const pdf = await send("Page.printToPDF", {
      printBackground: true,
      preferCSSPageSize: true,
    });
    const pdfFile = `${directory}/${slug}.pdf`;
    await writeFile(pdfFile, Buffer.from(pdf.data, "base64"));
    const text = run("pdftotext", [pdfFile, "-"]);
    assert.ok(text.includes(ref), `Reference missing from ${slug} PDF`);
    assert.ok(text.includes(name));
    pdfRefs.push(ref);
    await evaluate(
      "window.dispatchEvent(new Event('afterprint')); window.__printRequested=false",
    );
  }
  console.log(
    "PASS: Actual Fixed and Support Service UI creates manual references, persists through refresh, prepopulates locked saved values, cancels without writes; previews and Chromium PDF text contain each manual reference; download filenames retain existing convention.",
  );
  // Client validation and server duplicate message in the actual form.
  await click("New offer letter");
  await waitFor(`document.getElementById('manualOurRef')`);
  for (const [id, value] of Object.entries({
    manualOurRef: "invalid",
    employeeName: "Invalid Fixture",
    nric: "Fixture",
    address: "Fixture",
    position: "Tech",
    monthlySalary: "3000",
    employmentStartDate: "2026-01-01",
    employmentEndDate: "2026-12-31",
  }))
    await setValue(id, value);
  const count = writes.length;
  await click("Create offer letter");
  await waitFor(`document.body.innerText.includes('Use LENOG/HR-OL-ECS')`);
  assert.equal(writes.length, count);
  await setValue("manualOurRef", pdfRefs[0]);
  await click("Create offer letter");
  await waitFor(
    `document.body.innerText.includes('conflicts with an existing or reserved reference')`,
  );
  assert.ok(await evaluate("!!document.querySelector('[role=\"dialog\"]')"));
  await click("Cancel");
  await waitFor(`!document.querySelector('[role="dialog"]')`);
  await click("New offer letter");
  await waitFor(`document.getElementById('manualOurRef')`);
  for (const [id, value] of Object.entries({
    employeeName: "Browser Automatic",
    nric: "Fixture",
    address: "Fixture",
    position: "Tech",
    monthlySalary: "3000",
    letterDate: "2026-01-01",
    employmentStartDate: "2026-01-01",
    employmentEndDate: "2026-12-31",
  }))
    await setValue(id, value);
  await click("Create offer letter");
  await waitFor(
    `!document.querySelector('[role="dialog"]') && document.body.innerText.includes('Browser Automatic')`,
  );
  const auto = (await list()).find(
    (r) => r.employeeName === "Browser Automatic",
  );
  assert.equal(auto.manualOurRef, null);
  assert.equal(auto.letterType, "support_service_sor");
  assert.ok(
    await evaluate(
      `document.body.innerText.includes(${JSON.stringify("LENOG/HR-OL-ECS/2026-")} + String(${auto.runningNumber}).padStart(3,'0'))`,
    ),
  );
  viewer = true;
  await reload();
  await waitFor(
    `[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='New offer letter' && b.disabled)`,
  );
  assert.equal(
    await evaluate(
      "[...document.querySelectorAll('button[title=\"Edit record\"]')].every(b=>b.disabled)",
    ),
    true,
  );
  viewer = false;
  await navigate("independent-contractor");
  await click("New contract");
  await waitFor(`document.getElementById('servicesProvided')`);
  assert.equal(
    await evaluate("!!document.getElementById('manualOurRef')"),
    false,
  );
  await click("Cancel");
  await waitFor(`!document.querySelector('[role="dialog"]')`);
  await waitFor(`document.body.innerText.includes('LENOG/HR-OL-FRE/2026-001')`);
  await evaluate("window.print=()=>{window.__printRequested=true}");
  await evaluate(`document.querySelector('button[title^="Download"]').click()`);
  await waitFor(
    `window.__printRequested && document.querySelector('.offer-letter-print-area')?.textContent.includes('INDEPENDENT CONTRACTOR CONTRACT')`,
  );
  assert.equal(
    await evaluate(
      `[...document.querySelectorAll('.offer-letter-print-area p')].find(p=>p.textContent.includes('Our Ref')).textContent.replace(/\\s+/g,' ').trim()`,
    ),
    "Our Ref :",
  );
  assert.equal(
    await evaluate(
      "document.querySelector('.offer-letter-print-area').textContent.includes('LENOG/HR-OL-FRE/2026-001')",
    ),
    false,
  );
  assert.ok(
    (await evaluate("document.title")).includes("LENOG-HR-OL-FRE-2026-001"),
  );
  await evaluate("window.dispatchEvent(new Event('afterprint'))");
  assert.deepEqual(errors, []);
  assert.equal((await request("/test/integrity")).status, 200);
  console.log(
    "PASS: Invalid UI references make no API request; duplicates show server validation; view-only UI cannot create/edit; pre-migration letter and unrelated sentinel are unchanged; no uncaught browser errors.",
  );
  console.log(
    "PASS: Independent Contractor has no manual field, retains FRE/001 in register/download naming, and preserves the original blank Our Ref in its controlled template.",
  );
  console.log(
    "PASS: Migration applied only to this runner-created private PostgreSQL cluster; original fields and rows preserved.",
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
    run("pg_ctl", ["-D", `${directory}/pg`, "-m", "fast", "-w", "stop"]);
  await rm(directory, { recursive: true, force: true });
}
