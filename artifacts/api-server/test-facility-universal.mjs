// Uses only the disposable services and synthetic identities from the Phase 3 suite.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
const require = createRequire(
  new URL("../../lib/db/package.json", import.meta.url),
);
const { Client } = require("pg");
const database = process.env.OPS_FACILITY_TEST_DATABASE_URL;
const fixturePath = process.env.OPS_FACILITY_TEST_FIXTURE_PATH;
if (!database || !fixturePath)
  throw new Error("Supply the disposable Phase 3 DB and fixture file.");
const url = new URL(database);
if (
  !["127.0.0.1", "localhost"].includes(url.hostname) ||
  !url.pathname.startsWith("/facility_phase3_")
)
  throw new Error("Disposable loopback database required.");
const f = JSON.parse(await fs.readFile(fixturePath, "utf8"));
if (!["127.0.0.1", "localhost"].includes(new URL(f.api).hostname))
  throw new Error("Loopback API required.");
const pg = new Client({ connectionString: database });
await pg.connect();
const cases = [];
async function send(actor, method, path, data, status) {
  const response = await fetch(f.api + "/api/facility" + path, {
    method,
    headers: {
      "content-type": "application/json",
      cookie: "session=" + f.accounts[actor].token,
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const body = await response.json();
  if (status !== undefined)
    assert.equal(response.status, status, JSON.stringify(body));
  return { status: response.status, body };
}
const get = async (actor, path) =>
  (await send(actor, "GET", path, undefined, 200)).body;
const historicalBefore = (
  await pg.query("SELECT * FROM facility_form_submissions WHERE id=$1", [
    f.historical.id,
  ])
).rows;
const bookingsBefore = (
  await pg.query("SELECT count(*)::int AS n FROM facility_bookings")
).rows[0].n;
try {
  for (const category of [
    "transport",
    "logistics",
    "office",
    "facility_booking",
  ]) {
    await test(`${category}: two dynamically created templates register once across both intake APIs`, async () => {
      for (let round = 0; round < 2; round++) {
        const template = (
          await send(
            "employee",
            "POST",
            "/form-templates",
            {
              name: `Universal ${category} ${round} ${Date.now()}`,
              category,
              status: "Published",
              isBookingForm: category === "facility_booking",
              fields: [
                {
                  key: "purpose",
                  label: "Purpose",
                  type: "text",
                  required: true,
                },
              ],
            },
            201,
          )
        ).body;
        const payload = {
          templateId: template.id,
          templateUpdatedAt: template.updatedAt,
          values: { purpose: `Universal ${category} ${round}` },
        };
        const replies = await Promise.all(
          [
            "/my-requests",
            "/form-submissions",
            "/my-requests",
            "/form-submissions",
          ].map((path) => send("employee", "POST", path, payload)),
        );
        assert.equal(replies.filter((r) => r.status === 201).length, 1);
        assert.ok(replies.every((r) => [200, 201].includes(r.status)));
        const ids = replies.map((r) => (r.body.submission ?? r.body).id);
        assert.equal(new Set(ids).size, 1);
        const id = ids[0];
        const employee = await get("employee", "/my-requests/" + id),
          managed = await get("coordinator", "/request-management/" + id);
        assert.equal(employee.reference, managed.reference);
        assert.equal(employee.workflow.status, "Submitted");
        assert.deepEqual(employee.workflow, managed.workflow);
        assert.deepEqual(employee.values, payload.values);
        assert.deepEqual(employee.fieldSnapshot, template.fields);
        assert.equal(employee.workflow.category, category);
        assert.equal(
          (
            await pg.query(
              "SELECT count(*)::int AS n FROM facility_request_workflows WHERE submission_id=$1",
              [id],
            )
          ).rows[0].n,
          1,
        );
        assert.equal(
          (
            await pg.query(
              "SELECT count(*)::int AS n FROM facility_request_events WHERE submission_id=$1 AND type='submitted'",
              [id],
            )
          ).rows[0].n,
          1,
        );
        const listed = await get(
          "coordinator",
          "/request-management?templateId=" + template.id,
        );
        assert.equal(listed.total, 1);
        assert.equal(listed.items[0].workflow.submissionId, id);
        assert.ok(
          listed.filterOptions.templates.some((t) => t.id === template.id),
        );
        await send("colleague", "GET", "/my-requests/" + id, undefined, 404);
        cases.push({ template, id, reference: employee.reference });
      }
    });
  }
  await test("management filters, date bounds, pagination and counts retain authorization scope", async () => {
    const one = cases[0],
      today = new Date().toISOString().slice(0, 10);
    const q = new URLSearchParams({
      templateId: String(one.template.id),
      requesterId: String(f.accounts.employee.id),
      submittedFrom: today,
      submittedTo: today,
      category: "transport",
      search: one.reference,
      pageSize: "1",
    });
    const result = await get("coordinator", "/request-management?" + q);
    assert.equal(result.total, 1);
    assert.equal(result.items.length, 1);
    assert.equal(
      result.summary.reduce((s, r) => s + Number(r.count), 0),
      1,
    );
    assert.equal(
      (
        await get(
          "coordinator",
          `/request-management?templateId=${one.template.id}&requesterId=${f.accounts.colleague.id}`,
        )
      ).total,
      0,
    );
    assert.equal(
      (
        await get(
          "coordinator",
          `/request-management?templateId=${one.template.id}&submittedTo=2000-01-01`,
        )
      ).total,
      0,
    );
    for (const invalid of [
      "templateId=-1",
      "requesterId=x",
      "assigneeId=0",
      "submittedFrom=2026-02-30",
      "submittedFrom=2026-10-29&submittedTo=2026-10-28",
    ])
      await send(
        "coordinator",
        "GET",
        "/request-management?" + invalid,
        undefined,
        400,
      );
    const limited = await get("processor", "/request-management");
    assert.ok(
      !limited.filterOptions.templates.some((t) => t.id === one.template.id),
    );
    await send(
      "employee",
      "GET",
      "/request-management?templateId=" + one.template.id,
      undefined,
      403,
    );
  });
  await test("one authoritative lifecycle updates both directories, including assignment and closure", async () => {
    const one = cases.find((c) => c.template.category === "logistics");
    async function action(kind, actor, body) {
      const current = await get("coordinator", "/request-management/" + one.id);
      await send(
        actor,
        "POST",
        `/request-management/${one.id}/${kind}`,
        {
          revision: current.workflow.revision,
          remarks: "Universal workflow verification",
          ...body,
        },
        200,
      );
      const own = await get("employee", "/my-requests/" + one.id),
        staff = await get("coordinator", "/request-management/" + one.id);
      assert.deepEqual(own.workflow, staff.workflow);
      return own;
    }
    await action("transition", "coordinator", { status: "Under Review" });
    await action("assignment", "coordinator", {
      assigneeId: f.accounts.processor.id,
    });
    const filtered = await get(
      "coordinator",
      `/request-management?templateId=${one.template.id}&assigneeId=${f.accounts.processor.id}`,
    );
    assert.equal(filtered.total, 1);
    assert.ok(
      filtered.filterOptions.assignees.some(
        (a) => a.id === f.accounts.processor.id,
      ),
    );
    await action("transition", "coordinator", { status: "In Progress" });
    await action("transition", "processor", { status: "Completed" });
    const closed = await action("transition", "coordinator", {
      status: "Closed",
    });
    assert.equal(closed.status, "Closed");
  });
  await test("template edits affect future requests while both modules retain existing workflow snapshots", async () => {
    const one = cases.find((c) => c.template.category === "office");
    const updated = (
      await send(
        "employee",
        "PATCH",
        "/form-templates/" + one.template.id,
        {
          name: "Updated future form " + Date.now(),
          category: "logistics",
        },
        200,
      )
    ).body;
    await send(
      "admin",
      "PATCH",
      "/request-management/configuration/forms/" + one.template.id,
      { approvalRequired: true },
      200,
    );
    const own = await get("employee", "/my-requests/" + one.id);
    const managed = await get("coordinator", "/request-management/" + one.id);
    assert.equal(own.formName, managed.workflow.formName);
    assert.equal(own.category, "office");
    assert.equal(own.workflow.approvalRequired, false);
    const directory = await get(
      "employee",
      "/my-requests?category=office&search=" + one.reference,
    );
    assert.equal(directory.items[0].formName, one.template.name);
    assert.equal(directory.items[0].category, "office");
    const future = (
      await send(
        "employee",
        "POST",
        "/my-requests",
        {
          templateId: updated.id,
          templateUpdatedAt: updated.updatedAt,
          values: { purpose: "Future policy snapshot" },
        },
        201,
      )
    ).body;
    const next = await get("employee", "/my-requests/" + future.submission.id);
    assert.equal(next.workflow.category, "logistics");
    assert.equal(next.workflow.formName, updated.name);
    assert.equal(next.workflow.approvalRequired, true);
    // Exercise the registration helper itself, concurrently, after the template
    // and policy changed. Existing policy/name/category snapshots must survive.
    const tempDirectory = await fs.mkdtemp(
      path.join(tmpdir(), "facility-enrolment-"),
    );
    try {
      const outfile = path.join(tempDirectory, "register.cjs");
      await build({
        stdin: {
          resolveDir: import.meta.dirname,
          loader: "ts",
          contents: `
        import {db,pool,facilityFormSubmissionsTable as s,facilityFormTemplatesTable as t,usersTable as u} from '@workspace/db';
        import {eq} from 'drizzle-orm';
        import {enrolFacilitySubmission} from './src/routes/facilityWorkflow';
        async function run(){try{
          const [submission]=await db.select().from(s).where(eq(s.id,${one.id}));
          const [template]=await db.select().from(t).where(eq(t.id,submission.templateId));
          const [actor]=await db.select().from(u).where(eq(u.id,${f.accounts.employee.id}));
          await Promise.all(Array.from({length:4},()=>db.transaction(tx=>enrolFacilitySubmission(tx,submission,template,actor))));
        }finally{await pool.end();}}run().catch(()=>{process.exitCode=1;});
      `,
        },
        bundle: true,
        platform: "node",
        format: "cjs",
        outfile,
        external: ["pg-native"],
      });
      const registration = spawnSync(process.execPath, [outfile], {
        env: {
          ...process.env,
          DATABASE_URL: database,
          APP_DATABASE_URL: "",
          PROD_DATABASE_URL: "",
        },
        encoding: "utf8",
        timeout: 30000,
      });
      assert.equal(
        registration.status,
        0,
        "Concurrent registration helper failed",
      );
      assert.deepEqual(
        (await get("employee", "/my-requests/" + one.id)).workflow,
        own.workflow,
      );
      assert.equal(
        (
          await pg.query(
            "SELECT count(*)::int AS n FROM facility_request_events WHERE submission_id=$1 AND type='submitted'",
            [one.id],
          )
        ).rows[0].n,
        1,
      );
    } finally {
      await fs.rm(tempDirectory, { recursive: true, force: true });
    }
  });
  await test("historical answers stay intact and E-Form submission does not reserve resources", async () => {
    assert.deepEqual(
      (
        await pg.query("SELECT * FROM facility_form_submissions WHERE id=$1", [
          f.historical.id,
        ])
      ).rows,
      historicalBefore,
    );
    assert.equal(
      (await get("employee", "/my-requests/" + f.historical.id)).workflow,
      null,
    );
    assert.equal(
      (await pg.query("SELECT count(*)::int AS n FROM facility_bookings"))
        .rows[0].n,
      bookingsBefore,
    );
    for (const one of cases) {
      const d = await get("employee", "/my-requests/" + one.id);
      assert.equal(d.workflow.primaryBookingId, null);
      assert.deepEqual(d.values, {
        purpose: `Universal ${one.template.category} ${cases.filter((c) => c.template.category === one.template.category).indexOf(one)}`,
      });
    }
  });
  if (process.env.OPS_FACILITY_UNIVERSAL_FIXTURE_PATH)
    await fs.writeFile(
      process.env.OPS_FACILITY_UNIVERSAL_FIXTURE_PATH,
      JSON.stringify({ ...f, cases }),
      { mode: 0o600 },
    );
} finally {
  await pg.end();
}
