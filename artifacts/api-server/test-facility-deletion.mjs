// Only synthetic identities and a disposable loopback database are accepted.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
const require = createRequire(
  new URL("../../lib/db/package.json", import.meta.url),
);
const { Client } = require("pg");
const database = process.env.OPS_FACILITY_TEST_DATABASE_URL;
if (
  !database ||
  !["localhost", "127.0.0.1"].includes(new URL(database).hostname) ||
  !new URL(database).pathname.startsWith("/facility_phase3_")
)
  throw Error("Disposable loopback facility_phase3_* DB required");
const f = JSON.parse(
  await fs.readFile(process.env.OPS_FACILITY_TEST_FIXTURE_PATH, "utf8"),
);
if (!["localhost", "127.0.0.1"].includes(new URL(f.api).hostname))
  throw Error("Loopback API required");
const pg = new Client({ connectionString: database });
await pg.connect();
async function send(actor, method, path, body, status = 200) {
  const r = await fetch(f.api + "/api/facility" + path, {
    method,
    headers: {
      "content-type": "application/json",
      cookie: "session=" + f.accounts[actor].token,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await r.text();
  let b;
  try {
    b = JSON.parse(raw);
  } catch {
    b = { error: raw.slice(0, 100) };
  }
  assert.equal(r.status, status, JSON.stringify(b));
  return b;
}
const get = (actor, path, status) =>
  send(actor, "GET", path, undefined, status);
const detail = (id) => get("replacement", "/request-management/" + id);
const ref = (id) => "FM-" + String(id).padStart(6, "0");
const snapshot = async (sql) => (await pg.query(sql)).rows;
await pg.query(
  "UPDATE facility_request_deletion_authorities SET enabled=false WHERE user_id=$1",
  [f.accounts.replacement.id],
);
let id, before, history, workflow, ownerCount, templateCount;
try {
  await test("additive migration replays without granting deletion or changing historical records", async () => {
    const before = await snapshot(
      "SELECT * FROM facility_form_submissions ORDER BY id",
    );
    const grants = await snapshot(
      "SELECT * FROM facility_request_deletion_authorities ORDER BY user_id",
    );
    const migration = await fs.readFile(
      new URL(
        "../../lib/db/migrations/20261028_facility_request_archives.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await pg.query(migration);
    await pg.query(migration);
    assert.deepEqual(
      await snapshot("SELECT * FROM facility_form_submissions ORDER BY id"),
      before,
    );
    assert.deepEqual(
      await snapshot(
        "SELECT * FROM facility_request_deletion_authorities ORDER BY user_id",
      ),
      grants,
    );
    await assert.rejects(
      pg.query(
        "INSERT INTO facility_request_deletion_authorities(user_id,verified_by_id,authority_reference) VALUES($1,$1,'self')",
        [f.accounts.admin.id],
      ),
      (e) => e.code === "23514",
    );
  });
  await test("super admin, employee, coordinator, processor and approver have no implicit deletion authority", async () => {
    for (const actor of [
      "admin",
      "employee",
      "coordinator",
      "processor",
      "approver",
      "authority",
    ]) {
      assert.equal(
        (await get(actor, "/request-management/access")).canDelete,
        false,
      );
      await send(
        actor,
        "POST",
        "/request-management/" + f.request.submission.id + "/soft-delete",
        {
          reason: "Unauthorized",
          confirmation: ref(f.request.submission.id),
          revision: 0,
        },
        403,
      );
      await get(actor, "/request-management?view=deleted", 403);
    }
    await send(
      "admin",
      "PATCH",
      "/request-management/configuration/deletion/" + f.accounts.admin.id,
      { enabled: true },
      404,
    );
  });
  await test("independently verified deletion permission enables only its designated account", async () => {
    await pg.query(
      "INSERT INTO facility_request_deletion_authorities(user_id,verified_by_id,authority_reference) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET enabled=true",
      [
        f.accounts.replacement.id,
        f.accounts.admin.id,
        "Synthetic deletion authorization for isolated QA",
      ],
    );
    assert.equal(
      (await get("replacement", "/request-management/access")).canDelete,
      true,
    );
    const s = await send(
      "employee",
      "POST",
      "/my-requests",
      {
        templateId: f.template.id,
        templateUpdatedAt: f.template.updatedAt,
        values: { purpose: "Archive QA " + Date.now() },
      },
      201,
    );
    id = s.submission.id;
    before = await snapshot(
      "SELECT * FROM facility_form_submissions WHERE id=" + id,
    );
    const d = await detail(id);
    workflow = d.workflow;
    history = d.history;
    ownerCount = (await get("employee", "/my-requests")).summary.total;
    templateCount = (await get("employee", "/form-templates")).find(
      (t) => t.id === f.template.id,
    ).submissionCount;
  });
  await test("mandatory trimmed reason, exact confirmation, stale revision and strict body prevent accidental deletion", async () => {
    const body = {
      reason: "QA cleanup",
      confirmation: ref(id),
      revision: workflow.revision,
    };
    for (const patch of [
      { reason: "" },
      { reason: "  " },
      { reason: "x".repeat(5001) },
      { confirmation: "yes" },
      { confirmation: "" },
      { permanent: true },
    ])
      await send(
        "replacement",
        "POST",
        `/request-management/${id}/soft-delete`,
        { ...body, ...patch },
        400,
      );
    await send(
      "replacement",
      "POST",
      `/request-management/${id}/soft-delete`,
      { ...body, revision: workflow.revision + 1 },
      409,
    );
    assert.equal((await detail(id)).archive, null);
  });
  await test("soft delete preserves submission, status and activity and updates every operational counter", async () => {
    await send("replacement", "POST", `/request-management/${id}/soft-delete`, {
      reason: "QA cleanup",
      confirmation: ref(id),
      revision: workflow.revision,
    });
    const d = await detail(id);
    assert.equal(d.archive.reason, "QA cleanup");
    assert.equal(d.archive.deletedById, f.accounts.replacement.id);
    assert.ok(d.archive.deletedAt);
    assert.equal(d.workflow.status, workflow.status);
    assert.equal(d.workflow.approvalDecision, workflow.approvalDecision);
    assert.deepEqual(
      await snapshot("SELECT * FROM facility_form_submissions WHERE id=" + id),
      before,
    );
    assert.deepEqual(d.history.slice(0, history.length), history);
    assert.equal(d.history.at(-1).type, "administrative_delete");
    assert.equal(
      (await get("employee", "/my-requests")).summary.total,
      ownerCount - 1,
    );
    assert.equal(
      (await get("employee", "/form-templates")).find(
        (t) => t.id === f.template.id,
      ).submissionCount,
      templateCount - 1,
    );
    assert.equal(
      (await get("replacement", "/request-management?search=" + ref(id))).total,
      0,
    );
    assert.equal(
      (
        await get(
          "replacement",
          "/request-management?view=deleted&search=" + ref(id),
        )
      ).total,
      1,
    );
    assert.equal(
      (await get("employee", "/form-submissions")).some((s) => s.id === id),
      false,
    );
    await get("employee", "/my-requests/" + id, 404);
    await send("colleague", "POST", `/my-requests/${id}/comments`, {remarks:"Unauthorized probe"}, 404);
    await get("coordinator", "/request-management/" + id, 404);
    await send(
      "employee",
      "POST",
      `/my-requests/${id}/comments`,
      { remarks: "hidden" },
      409,
    );
    await send(
      "coordinator",
      "POST",
      `/request-management/${id}/transition`,
      {
        status: "Under Review",
        revision: d.workflow.revision,
        remarks: "hidden",
      },
      409,
    );
  });
  await test("restoration requires confirmation and preserves delete history while returning original operational state", async () => {
    const d = await detail(id);
    const body = {
      revision: d.workflow.revision,
      reason: "Restore QA",
      confirmation: ref(id),
    };
    await send(
      "replacement",
      "POST",
      `/request-management/${id}/restore`,
      { ...body, reason: " " },
      400,
    );
    await send(
      "employee",
      "POST",
      `/request-management/${id}/restore`,
      body,
      403,
    );
    await send(
      "replacement",
      "POST",
      `/request-management/${id}/restore`,
      body,
    );
    const restored = await detail(id);
    assert.equal(restored.archive, null);
    assert.equal(restored.workflow.status, workflow.status);
    assert.deepEqual(
      await snapshot("SELECT * FROM facility_form_submissions WHERE id=" + id),
      before,
    );
    assert.equal(restored.history.at(-1).type, "administrative_restore");
    assert.equal(restored.history.at(-2).type, "administrative_delete");
    assert.equal(
      (await get("employee", "/my-requests")).summary.total,
      ownerCount,
    );
    assert.equal(
      (await get("employee", "/form-templates")).find(
        (t) => t.id === f.template.id,
      ).submissionCount,
      templateCount,
    );
    assert.equal(
      (await get("replacement", "/request-management?search=" + ref(id))).total,
      1,
    );
    await send(
      "replacement",
      "POST",
      `/request-management/${id}/restore`,
      body,
      409,
    );
  });
  await test("concurrent delete attempts create one archive event; approved/rejected decisions and attachments remain intact", async () => {
    const target = f.blocked.submission.id;
    const d = await detail(target);
    const stored = await snapshot(
      "SELECT * FROM facility_form_submissions WHERE id=" + target,
    );
    const bookings = await snapshot(
      "SELECT * FROM facility_bookings ORDER BY id",
    );
    const payload = {
      revision: d.workflow.revision,
      reason: "Decision retention QA",
      confirmation: ref(target),
    };
    const replies = await Promise.all(
      [1, 2].map(() =>
        fetch(
          f.api + `/api/facility/request-management/${target}/soft-delete`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              cookie: "session=" + f.accounts.replacement.token,
            },
            body: JSON.stringify(payload),
          },
        ),
      ),
    );
    assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
    const deleted = await detail(target);
    for (const key of [
      "approvalDecision",
      "decidedById",
      "decidedAt",
      "decisionRemarks",
      "rejectionRemarks",
      "primaryBookingId",
    ])
      assert.deepEqual(deleted.workflow[key], d.workflow[key]);
    assert.deepEqual(deleted.history.slice(0, d.history.length), d.history);
    assert.deepEqual(
      await snapshot(
        "SELECT * FROM facility_form_submissions WHERE id=" + target,
      ),
      stored,
    );
    assert.deepEqual(
      await snapshot("SELECT * FROM facility_bookings ORDER BY id"),
      bookings,
    );
    await send("replacement", "POST", `/request-management/${target}/restore`, {
      ...payload,
      revision: deleted.workflow.revision,
    });
  });
  await test("future identical submissions receive a new reference after archival without overwriting answers", async () => {
    const forms = await get("employee", "/my-requests/templates");
    const template = forms.find((t) => t.id === f.template.id);
    const payload = {
      templateId: template.id,
      templateUpdatedAt: template.updatedAt,
      values: { purpose: "Archived retry " + Date.now() },
    };
    const first = await send("employee", "POST", "/my-requests", payload, 201);
    const oldId = first.submission.id;
    const d = await detail(oldId);
    await send(
      "replacement",
      "POST",
      `/request-management/${oldId}/soft-delete`,
      {
        revision: d.workflow.revision,
        reason: "Retry preservation QA",
        confirmation: ref(oldId),
      },
    );
    const second = await send("employee", "POST", "/my-requests", payload, 201);
    assert.ok(second.submission.id > oldId);
    assert.deepEqual(second.submission.values, first.submission.values);
    assert.deepEqual(
      (await detail(oldId)).submission,
      first.submission.reference
        ? Object.fromEntries(
            Object.entries(first.submission).filter(([k]) => k !== "reference"),
          )
        : first.submission,
    );
    const archived = await detail(oldId);
    await send("replacement", "POST", `/request-management/${oldId}/restore`, {
      revision: archived.workflow.revision,
      reason: "Restore retry fixture",
      confirmation: ref(oldId),
    });
  });
  await test("revoked deletion grant immediately locks direct mutation and Deleted Requests access", async () => {
    await pg.query(
      "UPDATE facility_request_deletion_authorities SET enabled=false WHERE user_id=$1",
      [f.accounts.replacement.id],
    );
    assert.equal(
      (await get("replacement", "/request-management/access")).canDelete,
      false,
    );
    await send(
      "replacement",
      "POST",
      `/request-management/${id}/soft-delete`,
      { revision: 0, reason: "revoked", confirmation: ref(id) },
      403,
    );
    await get("replacement", "/request-management?view=deleted", 403);
    await pg.query(
      "UPDATE facility_request_deletion_authorities SET enabled=true WHERE user_id=$1",
      [f.accounts.replacement.id],
    );
  });
  await test("pre-migration databases keep existing views available with deletion locked", async () => {
    await pg.query(
      "ALTER TABLE facility_request_archives RENAME TO facility_request_archives_test_hidden",
    );
    try {
      assert.equal(
        (await get("replacement", "/request-management/access")).canDelete,
        false,
      );
      assert.equal(
        (await get("replacement", "/request-management/access"))
          .deletionSchemaReady,
        false,
      );
      await get("employee", "/my-requests");
      await get("employee", "/form-templates");
      await get("coordinator", "/request-management");
      await send(
        "replacement",
        "POST",
        `/request-management/${id}/soft-delete`,
        { revision: 0, reason: "locked", confirmation: ref(id) },
        403,
      );
    } finally {
      await pg.query(
        "ALTER TABLE facility_request_archives_test_hidden RENAME TO facility_request_archives",
      );
    }
  });
  f.deletionRequestId = id;
  await fs.writeFile(
    process.env.OPS_FACILITY_TEST_FIXTURE_PATH,
    JSON.stringify(f),
    { mode: 0o600 },
  );
} finally {
  await pg.end();
}
