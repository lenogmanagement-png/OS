import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";
import { PgDialect } from "drizzle-orm/pg-core";
import forms from "./facilityForms";
import { facilityRequestReference } from "./facilityRequests";
import { requireAuth } from "../middlewares/auth";

const user = {
  id: 11,
  firstName: "Test",
  lastName: "Employee",
  email: "test@example.invalid",
  role: "user",
  status: "approved",
  moduleAccess: ["facility_management"],
  moduleViewOnly: [],
};
const fields = [
  {
    key: "trip",
    label: "Trip",
    type: "radio",
    required: true,
    options: ["Standard", "Other"],
    validation: {},
  },
  {
    key: "detail",
    label: "Route details",
    type: "text",
    required: true,
    validation: { minLength: 3 },
    showWhen: { fieldKey: "trip", operator: "equals", value: "Other" },
  },
];
const template = {
  id: 71,
  name: "Transport request",
  updatedAt: new Date("2026-10-27T01:00:00Z"),
  category: "transport",
  status: "Published",
  fields,
};
const dialect = new PgDialect();
const compile = (value: any) => dialect.sqlToQuery(value);
const records = [
  {
    id: 91,
    submittedById: 11,
    templateId: 71,
    formName: "Transport request",
    category: "transport",
    createdAt: new Date(),
    status: null,
    values: { trip: "Standard" },
    fieldSnapshot: fields,
    currentFields: fields,
    remark: null,
  },
  {
    id: 92,
    submittedById: 22,
    templateId: 71,
    formName: "Private colleague request",
    category: "transport",
    createdAt: new Date(),
    status: "Pending",
    values: { trip: "Other", detail: "Confidential" },
    fieldSnapshot: fields,
  },
];
function fakeDb(results: any[][] = []) {
  const calls: any[] = [],
    writes: any[] = [];
  const makeQuery = (result: any[]) => {
    const q: any = {
      then: (ok: any, fail: any) => Promise.resolve(result).then(ok, fail),
    };
    for (const name of [
      "from",
      "innerJoin",
      "where",
      "orderBy",
      "limit",
      "offset",
      "for",
    ])
      q[name] = (...args: any[]) => {
        calls.push({ name, args });
        return q;
      };
    return q;
  };
  const db: any = {
    select: (columns: unknown) => {
      calls.push({ name: "select", columns });
      return makeQuery(results.shift() ?? []);
    },
    execute: async (query: any) => {
      calls.push({ name: "execute", query: compile(query) });
    },
    insert: (table: any) => ({
      values: (data: any) => {
        writes.push({ table, data });
        return {
          returning: async () => [{ id: 99, createdAt: new Date(), ...data }],
        };
      },
    }),
    transaction: async (run: any) => run(db),
  };
  (globalThis as any).__opsTestDb = db;
  return { db, calls, writes };
}
async function request(
  path: string,
  method = "GET",
  body?: unknown,
  identity: any = user,
) {
  if (
    path === "my-requests" &&
    method === "POST" &&
    body &&
    typeof body === "object"
  )
    body = { templateUpdatedAt: template.updatedAt.toISOString(), ...body };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = identity;
    next();
  });
  app.use("/api", requireAuth, forms);
  app.use((err: Error, _req: any, res: any, _next: any) =>
    res.status(500).json({ error: err.message }),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  try {
    const response = await fetch(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/facility/${path}`,
      {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
    return { status: response.status, body: (await response.json()) as any };
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
}
function ownedPredicates(calls: any[]) {
  const predicates = calls
    .filter((c) => c.name === "where")
    .map((c) => compile(c.args[0]));
  for (const p of predicates) {
    assert.match(p.sql, /"submitted_by_id" = \$/);
    assert.ok(p.params.includes(user.id));
  }
  return predicates;
}
test("published template picker filters on Published in SQL, independent of client parameters", async () => {
  const mock = fakeDb([[template]]);
  const response = await request("my-requests/templates?status=Draft");
  assert.equal(response.status, 200);
  assert.equal(response.body[0].id, 71);
  const where = compile(mock.calls.find((c) => c.name === "where").args[0]);
  assert.deepEqual(where.params, ["Published"]);
  assert.equal(mock.writes.length, 0);
});
test("directory, filtered count and statistics all apply the authenticated owner in SQL", async () => {
  const mock = fakeDb([
    [records[0]],
    [{ total: 1 }],
    [{ total: 1, pending: 0, completed: 0 }],
  ]);
  const result = await request(
    "my-requests?submittedById=22&category=transport&search=FM-000091&page=2&pageSize=10&sort=formName&direction=asc",
  );
  assert.equal(result.status, 200);
  assert.equal(result.body.items[0].reference, "FM-000091");
  assert.equal(result.body.summary.inProgress, null);
  assert.equal(result.body.total, 1);
  assert.equal(ownedPredicates(mock.calls).length, 3);
  assert.equal(mock.calls.find((c) => c.name === "offset").args[0], 10);
  assert.equal(mock.calls.find((c) => c.name === "limit").args[0], 10);
  assert.equal(mock.writes.length, 0);
});
test("status filtering uses only an existing booking status or the absence of tracking", async () => {
  for (const status of ["Pending", "Completed", "untracked"]) {
    const mock = fakeDb([
      [],
      [{ total: 0 }],
      [{ total: 0, pending: 0, completed: 0 }],
    ]);
    assert.equal((await request(`my-requests?status=${status}`)).status, 200);
    const where = ownedPredicates(mock.calls)[0];
    assert.match(where.sql, /facility_bookings/);
    if (status === "untracked") assert.match(where.sql, /is null/);
    else assert.ok(where.params.includes(status));
  }
});
test("details and legacy submission reads cannot bypass ownership; super admin legacy visibility remains", async () => {
  const mock = fakeDb([[records[0]], [], [records[0]]]);
  const own = await request("my-requests/91?submittedById=22");
  assert.equal(own.status, 200);
  assert.equal(own.body.values.trip, "Standard");
  const other = await request("my-requests/92");
  assert.equal(other.status, 404);
  assert.equal(other.body.error, "Request not found.");
  await request("form-submissions?templateId=71&submittedById=22");
  assert.equal(ownedPredicates(mock.calls).length, 3);
  const adminMock = fakeDb([[...records]]);
  const admin = await request("form-submissions", "GET", undefined, {
    ...user,
    role: "super_admin",
  });
  assert.equal(admin.status, 200);
  assert.equal(admin.body.length, 2);
  assert.equal(
    adminMock.calls.find((c) => c.name === "where").args[0],
    undefined,
  );
});
test("invalid sort, status, identifiers and pagination are rejected before database access", async () => {
  for (const query of [
    "page=0",
    "page=-1",
    "pageSize=1000",
    "sort=constructor",
    "sort=invalid",
    "direction=sideways",
    "direction=asc&direction=desc",
    "status=Unknown",
    "category=unknown",
  ]) {
    const mock = fakeDb();
    assert.equal((await request(`my-requests?${query}`)).status, 400, query);
    assert.equal(mock.calls.length, 0);
  }
  for (const id of ["abc", "0", "-1", "2147483648"]) {
    fakeDb();
    assert.equal((await request(`my-requests/${id}`)).status, 400);
  }
});
test("anonymous, unapproved, ungranted, and view-only writes are blocked before queries", async () => {
  for (const identity of [
    null,
    { ...user, status: "pending" },
    { ...user, moduleAccess: [] },
  ]) {
    const mock = fakeDb();
    for (const path of [
      "my-requests",
      "my-requests/templates",
      "my-requests/91",
    ])
      assert.ok(
        [401, 403].includes(
          (await request(path, "GET", undefined, identity)).status,
        ),
      );
    assert.equal(mock.calls.length, 0);
  }
  const mock = fakeDb();
  assert.equal(
    (
      await request(
        "my-requests",
        "POST",
        { templateId: 71, values: {} },
        { ...user, moduleViewOnly: ["facility_management"] },
      )
    ).status,
    403,
  );
  assert.equal(mock.writes.length, 0);
});
test("submission uses existing table, validated visible values, session ownership and complete snapshots; no booking writes", async () => {
  const mock = fakeDb([[template], []]);
  const result = await request("my-requests", "POST", {
    templateId: 71,
    values: { trip: "Standard", detail: "stale" },
    submittedById: 22,
    fieldSnapshot: [],
    remark: "  airport transport  ",
  });
  assert.equal(result.status, 201);
  assert.equal(result.body.submission.reference, "FM-000099");
  assert.equal(result.body.duplicate, false);
  assert.equal(mock.writes.length, 1);
  assert.deepEqual(mock.writes[0].data.values, { trip: "Standard" });
  assert.deepEqual(mock.writes[0].data.fieldSnapshot, fields);
  assert.equal(mock.writes[0].data.submittedById, 11);
  assert.equal(mock.writes[0].data.remark, "airport transport");
  assert.match(
    mock.calls.find((c) => c.name === "execute").query.sql,
    /pg_advisory_xact_lock/,
  );
  assert.equal(mock.calls.find((c) => c.name === "for").args[0], "share");
});
test("recent identical retry returns original submission and reference without inserting again", async () => {
  const mock = fakeDb([[template], [records[0]]]);
  const result = await request("my-requests", "POST", {
    templateId: 71,
    values: { trip: "Standard" },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.duplicate, true);
  assert.equal(result.body.submission.reference, "FM-000091");
  assert.equal(mock.writes.length, 0);
  const dedup = compile(
    mock.calls.filter((c) => c.name === "where")[1].args[0],
  );
  assert.match(dedup.sql, /"values" =/);
  assert.match(dedup.sql, /"field_snapshot" =/);
  assert.match(dedup.sql, /"created_at" >=/);
  assert.ok(dedup.params.includes(11));
});
test("conditional required questions and unpublished forms fail without inserts", async () => {
  const mock = fakeDb([[template]]);
  const invalid = await request("my-requests", "POST", {
    templateId: 71,
    values: { trip: "Other" },
  });
  assert.equal(invalid.status, 400);
  assert.ok(invalid.body.fieldErrors.detail);
  assert.equal(mock.writes.length, 0);
  for (const status of ["Draft", "Archived"]) {
    const m = fakeDb([[{ ...template, status }]]);
    assert.equal(
      (
        await request("my-requests", "POST", {
          templateId: 71,
          values: { trip: "Standard" },
        })
      ).status,
      400,
    );
    assert.equal(m.writes.length, 0);
  }
});
test("references are stable and collision-free for existing submission primary keys", () => {
  assert.equal(facilityRequestReference(1), "FM-000001");
  assert.equal(facilityRequestReference(1000001), "FM-1000001");
  assert.equal(new Set([1, 99, 1000001].map(facilityRequestReference)).size, 3);
});

test("simultaneous identical submissions wait for the transaction lock and create only one record", async () => {
  let tail = Promise.resolve();
  const saved: any[] = [];
  const mock = fakeDb();
  mock.db.transaction = async (run: any) => {
    let release = () => {};
    let locked = false;
    const tx = {
      execute: async (query: any) => {
        if (compile(query).sql.includes('to_regclass')) return { rows: [{ ready: false }] };
        const previous = tail;
        tail = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        locked = true;
        return undefined;
      },
      select: () => {
        let table: any;
        const q: any = {
          then: (ok: any, fail: any) => {
            assert.equal(
              locked,
              true,
              "queries must wait until the advisory lock is acquired",
            );
            const name = table[Symbol.for("drizzle:Name")];
            return Promise.resolve(
              name === "facility_form_templates" ? [template] : saved.slice(-1),
            ).then(ok, fail);
          },
        };
        q.from = (value: any) => {
          table = value;
          return q;
        };
        for (const name of ["where", "for", "orderBy", "limit"])
          q[name] = () => q;
        return q;
      },
      insert: (table: any) => ({
        values: (data: any) => ({
          returning: async () => {
            assert.equal(locked, true);
            assert.equal(
              table[Symbol.for("drizzle:Name")],
              "facility_form_submissions",
            );
            const row = { id: 100, createdAt: new Date(), ...data };
            saved.push(row);
            return [row];
          },
        }),
      }),
    };
    try {
      return await run(tx);
    } finally {
      release();
    }
  };
  const payload = { templateId: 71, values: { trip: "Standard" } };
  const results = await Promise.all([
    request("my-requests", "POST", payload),
    request("my-requests", "POST", payload),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
  assert.equal(saved.length, 1);
  assert.equal(
    results[0].body.submission.reference,
    results[1].body.submission.reference,
  );
});

test("stale or missing template versions cannot submit answers against different questions", async () => {
  const mock = fakeDb([[template]]);
  const stale = await request("my-requests", "POST", {
    templateId: 71,
    templateUpdatedAt: "2026-10-26T00:00:00Z",
    values: { trip: "Standard" },
  });
  assert.equal(stale.status, 409);
  assert.match(stale.body.error, /form changed/);
  assert.equal(mock.writes.length, 0);
  const missing = await request("my-requests", "POST", {
    templateId: 71,
    templateUpdatedAt: undefined,
    values: { trip: "Standard" },
  });
  assert.equal(missing.status, 400);
});
