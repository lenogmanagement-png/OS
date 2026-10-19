import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { SQL, eq } from "drizzle-orm";
import { getTableConfig, PgDialect, type PgTable } from "drizzle-orm/pg-core";
import {
  db,
  pool,
  usersTable,
  sessionsTable,
  loginLogsTable,
  oebtCapaReportsTable as capa,
  type OebtCapaReport,
} from "@workspace/db";
import app from "../app";

const base = "/api/integrations/capa/v1";
let origin: string;
let server: ReturnType<typeof app.listen>;
let fixture: OebtCapaReport;
let baselineRecords: OebtCapaReport[];
const tokens: Record<string, string> = {};
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

// Derive disposable table columns/defaults from the real schema. This creates
// only four fixture tables in the runner's fresh socket-only PostgreSQL cluster.
async function createFixtureTable(table: PgTable) {
  const config = getTableConfig(table);
  const dialect = new PgDialect();
  const columns = config.columns.map((column) => {
    let definition = `${quote(column.name)} ${column.getSQLType()}`;
    if (column.notNull) definition += " NOT NULL";
    if (column.primary) definition += " PRIMARY KEY";
    if (column.isUnique) definition += " UNIQUE";
    if (column.default !== undefined) {
      const value = column.default;
      const expression =
        value instanceof SQL
          ? dialect.sqlToQuery(value).sql
          : typeof value === "string"
            ? `'${value.replaceAll("'", "''")}'`
            : String(value);
      definition += ` DEFAULT ${expression}`;
    }
    return definition;
  });
  for (const unique of config.uniqueConstraints) {
    columns.push(
      `UNIQUE (${unique.columns.map((column) => quote(column.name)).join(", ")})`,
    );
  }
  await pool.query(
    `CREATE TABLE ${quote(config.name)} (${columns.join(", ")})`,
  );
}

async function request(
  path: string,
  identity?: string,
  method = "GET",
  extraHeaders: Record<string, string> = {},
  body?: unknown,
) {
  const response = await fetch(`${origin}${path}`, {
    method,
    headers: {
      ...(identity
        ? { cookie: `session=${tokens[identity] ?? identity}` }
        : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    text,
    body: text ? JSON.parse(text) : undefined,
  };
}

before(async () => {
  // Fail closed before any SQL if this entry point bypasses its safe runner.
  const connection = new URL(process.env.APP_DATABASE_URL ?? "http://invalid");
  assert.ok(process.env.CAPA_TEST_SOCKET?.startsWith("/tmp/lenog-capa-read-"));
  assert.equal(
    connection.searchParams.get("host"),
    process.env.CAPA_TEST_SOCKET,
  );
  for (const table of [usersTable, sessionsTable, loginLogsTable, capa])
    await createFixtureTable(table);
  const identities = [
    {
      key: "reader",
      role: "user",
      status: "approved",
      moduleAccess: ["oebt"],
      moduleViewOnly: ["oebt"],
    },
    { key: "writer", role: "user", status: "approved", moduleAccess: ["oebt"] },
    { key: "none", role: "user", status: "approved", moduleAccess: [] },
    { key: "pending", role: "user", status: "pending", moduleAccess: ["oebt"] },
    {
      key: "rejected",
      role: "super_admin",
      status: "rejected",
      moduleAccess: ["oebt"],
    },
    { key: "admin", role: "super_admin", status: "approved", moduleAccess: [] },
    { key: "dc", role: "dc_super_admin", status: "approved", moduleAccess: [] },
    {
      key: "hse",
      role: "hse_super_admin",
      status: "approved",
      moduleAccess: ["hse"],
    },
    {
      key: "hr",
      role: "hr_super_admin",
      status: "approved",
      moduleAccess: ["hrms"],
    },
    { key: "legacy", role: "user", status: "approved", moduleAccess: null },
    {
      key: "expired",
      role: "user",
      status: "approved",
      moduleAccess: ["oebt"],
    },
    { key: "idle", role: "user", status: "approved", moduleAccess: ["oebt"] },
  ];
  for (const { key, ...permissions } of identities) {
    const [user] = await db
      .insert(usersTable)
      .values({
        ...permissions,
        firstName: "Synthetic",
        lastName: key,
        companyType: "lenog",
        email: `${key}@example.invalid`,
        phone: "",
        passwordHash: "fixture-only",
      })
      .returning();
    tokens[key] = `synthetic-session-${key}`;
    await db.insert(sessionsTable).values({
      token: tokens[key],
      userId: user.id,
      expiresAt: new Date(Date.now() + (key === "expired" ? -1000 : 3600000)),
      lastActiveAt: new Date(Date.now() - (key === "idle" ? 13 * 3600000 : 0)),
    });
  }
  const [first] = await db
    .insert(capa)
    .values({
      capaNo: "007",
      runningNumber: 7,
      dateIssued: "2026-01-10",
      capaType: "Data Entry",
      issuedBy: "Synthetic QA",
      issuedTo: "Synthetic Owner",
      nonconformityDescription: "Synthetic pump issue",
      status: "Open",
      problemDescription: "100%_literal\\ evidence",
      eventTitle: "Synthetic event",
      correctiveActions: [
        {
          action: "Check pump",
          byWhom: "Synthetic Owner",
          byDate: "2026-02-01",
        },
      ],
      preventiveRequired: true,
      preventiveActions: [
        {
          action: "Train staff",
          specific: "Review",
          measurable: "Once",
          achievable: "Yes",
          relevant: "Yes",
          timeBound: "January",
          byWhom: "Synthetic QA",
          byDate: "2026-02-01",
        },
      ],
      approvedByName: "Recorded Approver",
      approvedByTitle: "QA",
      approvedDate: "2026-01-15",
      approverComments: "Recorded comment only",
    })
    .returning();
  fixture = first;
  await db.insert(capa).values([
    {
      capaNo: "003",
      runningNumber: 3,
      dateIssued: "2025-12-01",
      capaType: "Miscommunication",
      issuedBy: "Synthetic QA",
      issuedTo: "Other Owner",
      nonconformityDescription: "Synthetic historic issue",
      status: "Closed",
      dateClosed: "2026-01-02",
    },
    {
      capaNo: "012",
      runningNumber: 12,
      dateIssued: "2026-02-01",
      capaType: "Data Entry",
      issuedBy: "Other QA",
      issuedTo: "Synthetic Owner",
      nonconformityDescription: "Synthetic third issue",
      status: "Open",
    },
  ]);
  baselineRecords = await db.select().from(capa).orderBy(capa.id);
  process.env.NODE_ENV = "development";
  process.env.OPS_CAPA_READ_API_ENABLED = "true";
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await pool.end();
});

test("development API is off by default and unavailable outside development", async () => {
  for (const mode of ["production", "test", ""]) {
    process.env.NODE_ENV = mode;
    assert.equal((await request(`${base}/reports`, "reader")).status, 404);
  }
  process.env.NODE_ENV = "development";
  for (const enabled of ["", "false", "TRUE"]) {
    process.env.OPS_CAPA_READ_API_ENABLED = enabled;
    assert.equal((await request(`${base}/reports`, "reader")).status, 404);
  }
  process.env.OPS_CAPA_READ_API_ENABLED = "true";
});

test("real sessions and live OPS permissions gate both endpoints", async () => {
  for (const path of [`${base}/reports`, `${base}/reports/${fixture.id}`]) {
    for (const identity of [undefined, "unknown", "expired", "idle"]) {
      assert.equal((await request(path, identity)).status, 401);
    }
    for (const identity of ["none", "pending", "rejected", "dc", "hse", "hr"]) {
      assert.equal((await request(path, identity)).status, 403, identity);
    }
    for (const identity of ["reader", "writer", "admin", "legacy"]) {
      assert.equal((await request(path, identity)).status, 200, identity);
    }
  }
  assert.equal(
    (
      await request(`${base}/reports`, undefined, "GET", {
        authorization: "Bearer untrusted-management-token",
        "x-user-role": "super_admin",
      })
    ).status,
    401,
  );
  const [reader] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, "reader@example.invalid"));
  await db
    .update(usersTable)
    .set({ moduleAccess: [] })
    .where(eq(usersTable.id, reader.id));
  assert.equal((await request(`${base}/reports`, "reader")).status, 403);
  await db
    .update(usersTable)
    .set({ moduleAccess: ["oebt"] })
    .where(eq(usersTable.id, reader.id));
});

test("listing uses stable order, bounded pages and total counts", async () => {
  const result = await request(`${base}/reports?pageSize=2`, "reader");
  assert.equal(result.status, 200);
  assert.deepEqual(
    result.body.data.map((row: OebtCapaReport) => row.runningNumber),
    [3, 7],
  );
  assert.deepEqual(result.body.pagination, {
    page: 1,
    pageSize: 2,
    total: 3,
    totalPages: 2,
  });
  const second = await request(`${base}/reports?page=2&pageSize=2`, "reader");
  assert.deepEqual(
    second.body.data.map((row: OebtCapaReport) => row.runningNumber),
    [12],
  );
  assert.equal(
    (await request(`${base}/reports?page=10`, "reader")).body.data.length,
    0,
  );
  assert.equal(result.headers.get("cache-control"), "private, no-store");
});

test("single record preserves identifiers, report data, action arrays and recorded comments", async () => {
  const result = await request(`${base}/reports/${fixture.id}`, "reader");
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.data, JSON.parse(JSON.stringify(fixture)));
  assert.equal(result.body.capabilities.attachments, "not_linked_to_capa");
  assert.equal(result.body.capabilities.approvalProgress, "not_tracked");
  assert.equal(result.body.capabilities.auditHistory, "not_tracked");
  assert.equal(result.body.capabilities.activityHistory, "not_tracked");
  assert.equal(result.body.capabilities.commentThreads, "not_tracked");
  assert.equal(
    (await request(`${base}/reports/2147483647`, "reader")).status,
    404,
  );
});

test("search is case-insensitive, literal, parameterized and combines filters", async () => {
  for (const q of ["PUMP", "007", "Synthetic event", "100%_literal\\"]) {
    const result = await request(
      `${base}/reports?q=${encodeURIComponent(q)}`,
      "reader",
    );
    assert.equal(result.status, 200);
    assert.deepEqual(
      result.body.data.map((row: OebtCapaReport) => row.id),
      [fixture.id],
    );
  }
  assert.equal(
    (
      await request(
        `${base}/reports?q=${encodeURIComponent("' OR 1=1 --")}`,
        "reader",
      )
    ).body.pagination.total,
    0,
  );
  const filters = new URLSearchParams({
    status: "Open",
    capaType: "Data Entry",
    issuedBy: "Synthetic QA",
    issuedTo: "Synthetic Owner",
    dateIssuedFrom: "2026-01-10",
    dateIssuedTo: "2026-01-10",
  });
  const result = await request(`${base}/reports?${filters}`, "reader");
  assert.deepEqual(
    result.body.data.map((row: OebtCapaReport) => row.id),
    [fixture.id],
  );
  const empty = await request(
    `${base}/reports?status=Closed&issuedTo=Synthetic`,
    "reader",
  );
  assert.deepEqual(empty.body.pagination, {
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 0,
  });
});

test("invalid queries and IDs fail before retrieving records", async () => {
  for (const query of [
    "page=0",
    "page=-1",
    "page=1.5",
    "page=1e2",
    "page=100001",
    "pageSize=101",
    "pageSize=0",
    "page=1&page=2",
    "status=Approved",
    "q=",
    "q=" + "x".repeat(201),
    "dateIssuedFrom=2026-02-30",
    "dateIssuedFrom=2026-02-01&dateIssuedTo=2026-01-01",
    "sort=secret",
    "issuedTo[x]=a",
  ]) {
    assert.equal(
      (await request(`${base}/reports?${query}`, "reader")).status,
      400,
      query,
    );
  }
  for (const id of ["0", "-1", "1.5", "1e2", "2147483648", "abc"]) {
    assert.equal(
      (await request(`${base}/reports/${id}`, "reader")).status,
      400,
      id,
    );
  }
  assert.equal(
    (await request(`${base}/reports/${fixture.id}?include=all`, "reader"))
      .status,
    400,
  );
});

test("all mutation methods and action-like paths are rejected, even for OPS super admins", async () => {
  const beforeRows = await db.select().from(capa).orderBy(capa.id);
  for (const identity of ["reader", "writer", "admin"]) {
    for (const path of [
      "/reports",
      `/reports/${fixture.id}`,
      `/reports/${fixture.id}/approve`,
      `/reports/${fixture.id}/attachments`,
    ]) {
      for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
        const response = await request(`${base}${path}`, identity, method);
        assert.equal(response.status, 405, `${identity} ${method} ${path}`);
        assert.equal(response.headers.get("allow"), "GET, HEAD");
      }
    }
  }
  assert.deepEqual(await db.select().from(capa).orderBy(capa.id), beforeRows);
});

test("cross-origin credential use is blocked without changing existing OPS CORS", async () => {
  const response = await request(`${base}/reports`, "reader", "GET", {
    origin: "https://untrusted.example",
  });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.equal(response.headers.get("access-control-allow-credentials"), null);
  for (const site of ["same-site", "cross-site"]) {
    assert.equal(
      (
        await request(`${base}/reports`, "reader", "GET", {
          "sec-fetch-site": site,
        })
      ).status,
      403,
    );
  }
  const preflight = await request(`${base}/reports`, undefined, "OPTIONS", {
    origin: "https://untrusted.example",
    "access-control-request-method": "GET",
  });
  assert.equal(preflight.headers.get("access-control-allow-origin"), null);
  const existing = await request("/api/oebt/capa", "reader", "GET", {
    origin: "https://existing.example",
  });
  assert.equal(existing.status, 200);
  assert.equal(
    existing.headers.get("access-control-allow-origin"),
    "https://existing.example",
  );
});

test("HEAD, unknown paths, no-store and sanitized database errors", async () => {
  const head = await request(`${base}/reports/${fixture.id}`, "reader", "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.text, "");
  assert.equal((await request(`${base}/unknown`, "reader")).status, 404);
  // Deliberately break only the disposable fixture table to exercise real DB errors.
  await pool.query("ALTER TABLE oebt_capa_reports RENAME TO hidden_fixture");
  try {
    for (const path of ["/reports", `/reports/${fixture.id}`]) {
      const result = await request(`${base}${path}`, "reader");
      assert.equal(result.status, 500);
      assert.deepEqual(result.body, {
        error: "Unable to retrieve CAPA records",
      });
      assert.equal(result.headers.get("cache-control"), "private, no-store");
      assert.doesNotMatch(result.text, /SELECT|oebt_capa|postgres|Synthetic/);
    }
  } finally {
    await pool.query("ALTER TABLE hidden_fixture RENAME TO oebt_capa_reports");
  }
});

test("existing OPS list/create/update/delete and view-only permissions remain operational", async () => {
  assert.deepEqual(
    await db.select().from(capa).orderBy(capa.id),
    baselineRecords,
    "all preceding integration reads and rejected requests must preserve CAPA rows",
  );
  const list = await request("/api/oebt/capa", "reader");
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.body));
  assert.deepEqual(
    list.body.map((row: OebtCapaReport) => row.runningNumber),
    [3, 7, 12],
  );
  const payload = {
    dateIssued: "2026-03-01",
    capaType: "Synthetic regression",
    issuedBy: "QA",
    issuedTo: "Owner",
    nonconformityDescription: "Disposable regression fixture",
    status: "Open",
  };
  assert.equal(
    (await request("/api/oebt/capa", "reader", "POST", {}, payload)).status,
    403,
  );
  const created = await request(
    "/api/oebt/capa",
    "writer",
    "POST",
    {},
    payload,
  );
  assert.equal(created.status, 201);
  const id = created.body.id;
  const patched = await request(
    `/api/oebt/capa/${id}`,
    "writer",
    "PATCH",
    {},
    {
      status: "Closed",
      dateClosed: "2026-03-02",
      capaNo: "changed",
      runningNumber: 99,
    },
  );
  assert.equal(patched.status, 200);
  assert.equal(patched.body.capaNo, created.body.capaNo);
  assert.equal(patched.body.runningNumber, created.body.runningNumber);
  assert.equal(patched.body.status, "Closed");
  assert.equal(
    (await request(`${base}/reports/${id}`, "reader")).body.data.status,
    "Closed",
  );
  assert.equal(
    (await request(`/api/oebt/capa/${id}`, "writer", "DELETE")).status,
    403,
  );
  assert.equal(
    (await request(`/api/oebt/capa/${id}`, "admin", "DELETE")).status,
    200,
  );
  assert.equal((await request(`${base}/reports/${id}`, "reader")).status, 404);
  assert.deepEqual(
    await db.select().from(capa).orderBy(capa.id),
    baselineRecords,
  );
});
