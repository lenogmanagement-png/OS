import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { SQL, eq } from "drizzle-orm";
import { getTableConfig, PgDialect, type PgTable } from "drizzle-orm/pg-core";
import { db, pool, contractsTable, icpSrfCostsTable } from "@workspace/db";
import {
  applyIcpSrfCost,
  contractorPayrollStatus,
  deriveIcpPayroll,
  parseIcpSrfCostRecord,
  pullIcpSnapshot,
  revenueBasis,
} from "../src/lib/icpSrfCosts";
import app from "../src/app";

const SECRET = "icp-test-secret-0123456789abcdef0123456789";
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

async function createFixtureTable(table: PgTable) {
  const config = getTableConfig(table);
  const dialect = new PgDialect();
  const columns = config.columns.map((column) => {
    let definition = `${quote(column.name)} ${column.getSQLType()}`;
    if (column.notNull) definition += " NOT NULL";
    if (column.primary) definition += " PRIMARY KEY";
    if (column.default !== undefined) {
      const value = column.default;
      const expression =
        value instanceof SQL
          ? dialect.sqlToQuery(value).sql
          : typeof value === "string"
            ? `'${value.replaceAll("'", "''")}'`
            : typeof value === "object"
              ? `'${JSON.stringify(value)}'`
              : String(value);
      definition += ` DEFAULT ${expression}`;
    }
    return definition;
  });
  await pool.query(`CREATE TABLE ${quote(config.name)} (${columns.join(", ")})`);
}

let origin = "";
let server: ReturnType<typeof app.listen>;

before(async () => {
  for (const table of [contractsTable, icpSrfCostsTable]) await createFixtureTable(table);
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  await pool.end();
});
beforeEach(async () => {
  process.env.ODOS_SYNC_SECRET = SECRET;
  await pool.query(`TRUNCATE contracts, icp_srf_costs`);
  await db.insert(contractsTable).values([
    { id: 10, quotationNo: "Q-10", ctrNumber: "C24-001", description: "PCMSB Maintenance Services, a long description of the work" },
    { id: 11, parentContractId: 10, quotationNo: "Q-11", srfReference: "SRF-100", type: "Daily Manpower", miscCost: "0.1", mcsClaimValue: "10000" },
    { id: 12, parentContractId: 10, quotationNo: "Q-12", srfReference: "SRF-101", type: "Monthly Manpower" },
    { id: 13, parentContractId: 10, quotationNo: "Q-13", srfReference: "SRF-102", type: "Daily Manpower", cancelled: true },
    { id: 20, quotationNo: "Q-20", ctrNumber: "C25-008" },
  ]);
});

function sign(body: string) {
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", SECRET).update(`${ts}.${body}`).digest("hex");
  return { "X-HRMS-Timestamp": String(ts), "X-HRMS-Signature": `sha256=${sig}` };
}
async function push(record: unknown) {
  const body = JSON.stringify({ event: "icp_srf_cost.upserted", eventId: "e", record });
  const res = await fetch(`${origin}/api/integrations/hrms/v1/external-manpower`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...sign(body) },
    body,
  });
  return { status: res.status, body: await res.json() };
}
async function read(path: string, token: string | null = SECRET) {
  const res = await fetch(`${origin}/api/integrations/hrms/v1${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, body: await res.json() };
}

const record = (seq: number, over: Record<string, unknown> = {}) => ({
  srfId: 11,
  seq,
  preparing: "100",
  approved: "2000",
  paid: "3000.5",
  workers: 3,
  groups: [
    { groupId: 7, reference: "SRF-100", category: "C24-001", year: 2026, month: 11, workers: 3, preparing: "100", approved: "2000", paid: "3000.50", additional: false },
  ],
  ...over,
});

test("parse refuses a record with no SRF or seq and reads money leniently", () => {
  assert.equal(parseIcpSrfCostRecord({ seq: 1 }), null);
  assert.equal(parseIcpSrfCostRecord({ srfId: 11 }), null);
  const r = parseIcpSrfCostRecord({ srfId: 11, seq: 0, approved: "abc", paid: 12.345 })!;
  assert.equal(r.approved, "0.00");
  assert.equal(r.paid, "12.35");
  assert.deepEqual(r.groups, []);
});

test("a newer seq replaces the totals and an older one is ignored", async () => {
  assert.equal(await applyIcpSrfCost(parseIcpSrfCostRecord(record(5))!), "applied");
  assert.equal(await applyIcpSrfCost(parseIcpSrfCostRecord(record(3, { paid: "1" }))!), "stale");
  let [row] = await db.select().from(icpSrfCostsTable).where(eq(icpSrfCostsTable.srfId, 11));
  assert.equal(row.paidTotal, "3000.50");
  assert.equal(await applyIcpSrfCost(parseIcpSrfCostRecord(record(9, { approved: "0", paid: "0", preparing: "0" }))!), "applied");
  [row] = await db.select().from(icpSrfCostsTable).where(eq(icpSrfCostsTable.srfId, 11));
  // Kept at zero, not deleted, so a late older push cannot revive it.
  assert.equal(row.paidTotal, "0.00");
  assert.equal(row.seq, 9);
});

test("misc cost goes on top, margin uses the claim and never the PO", () => {
  const cost = {
    preparingTotal: "500",
    approvedTotal: "2000",
    paidTotal: "3000",
    workers: 2,
    groups: [],
    receivedAt: new Date(),
  };
  const withClaim = deriveIcpPayroll(cost, { miscCost: "0.1", mcsClaimValue: "10000", poValue: "99999" } as never);
  assert.equal(withClaim.payrollCost, 5000);
  assert.equal(withClaim.actualTotalCost, 5500);
  assert.equal(withClaim.revenueSource, "mcs_claim");
  assert.equal(withClaim.actualProfit, 4500);
  assert.equal(withClaim.actualMargin, 0.45);
  assert.equal(withClaim.status, "Partly paid");

  const noClaim = deriveIcpPayroll(cost, { miscCost: null, poValue: "99999" } as never);
  assert.equal(noClaim.miscRate, 0.1, "Misc defaults to 10%");
  assert.equal(noClaim.actualMargin, null, "no claim plotted means Not yet prepared");

  assert.deepEqual(revenueBasis({ approvedInvoiceAmount: "9000", invoiceAmount: "8000", mcsClaimValue: "7000" }), { revenue: 9000, source: "approved_invoice" });
  assert.deepEqual(revenueBasis({ invoiceAmount: "8000", mcsClaimValue: "7000" }), { revenue: 8000, source: "invoice" });
  assert.equal(revenueBasis({ invoiceAmount: "0" }), null);

  assert.equal(contractorPayrollStatus({ preparing: 0, approved: 0, paid: 10 }), "Paid");
  assert.equal(contractorPayrollStatus({ preparing: 5, approved: 0, paid: 10 }), "Partly paid");
  assert.equal(contractorPayrollStatus({ preparing: 0, approved: 10, paid: 0 }), "Approved");
  assert.equal(contractorPayrollStatus({ preparing: 10, approved: 0, paid: 0 }), "In preparation");
  assert.equal(contractorPayrollStatus({ preparing: 0, approved: 0, paid: 0 }), "Not started");
});

test("the signed push applies an ICP cost and refuses a bad signature", async () => {
  const ok = await push(record(4));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.outcome, "applied");
  const again = await push(record(4));
  assert.equal(again.body.outcome, "stale");

  const body = JSON.stringify({ event: "icp_srf_cost.upserted", record: record(8) });
  const res = await fetch(`${origin}/api/integrations/hrms/v1/external-manpower`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-HRMS-Timestamp": String(Math.floor(Date.now() / 1000)), "X-HRMS-Signature": `sha256=${"0".repeat(64)}` },
    body,
  });
  assert.equal(res.status, 401);
  const bad = await push({ seq: 2 });
  assert.equal(bad.status, 400);
});

test("HRMS reads need the secret", async () => {
  assert.equal((await read("/icp/contracts", null)).status, 401);
  assert.equal((await read("/icp/contracts", "wrong")).status, 401);
  delete process.env.ODOS_SYNC_SECRET;
  assert.equal((await read("/icp/contracts", SECRET)).status, 401);
});

test("contracts and their Daily Manpower SRFs are listed for the picker", async () => {
  const contracts = await read("/icp/contracts");
  assert.equal(contracts.status, 200);
  const c10 = contracts.body.contracts.find((c: { id: number }) => c.id === 10);
  assert.match(c10.label, /^C24-001 · PCMSB Maintenance Services/);
  assert.equal(c10.dailyManpowerSrfs, 2);

  const srfs = await read("/icp/srfs?contractId=10");
  assert.equal(srfs.status, 200);
  assert.deepEqual(
    srfs.body.srfs.map((s: { id: number; status: string }) => [s.id, s.status]),
    [
      [11, "Ongoing"],
      [13, "Cancelled"],
    ],
  );
  assert.equal(srfs.body.srfs[0].cmPath, "/contracts/10?srf=11");
  assert.equal((await read("/icp/srfs?contractId=11")).status, 404, "an SRF is not a contract");
  assert.equal((await read("/icp/srfs")).status, 400);
});

test("the summary carries revenue, misc rate and what ODOS received", async () => {
  await push(record(4));
  const res = await read("/icp/srfs/summary?ids=11,12,999");
  assert.equal(res.status, 200);
  const s11 = res.body.srfs.find((s: { id: number }) => s.id === 11);
  assert.equal(s11.revenue, 10000);
  assert.equal(s11.revenueSource, "mcs_claim");
  assert.equal(s11.miscRate, 0.1);
  assert.equal(s11.icpReceived.paid, 3000.5);
  assert.equal(s11.icpReceived.actualTotalCost, 5500.55);
  const s12 = res.body.srfs.find((s: { id: number }) => s.id === 12);
  assert.equal(s12.revenue, null);
  assert.equal(s12.icpReceived, null);
});

test("the pull reads HRMS's ICP snapshot beside the manpower one", async () => {
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ seq: 12, records: [record(12), { seq: 1 }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    const r = await pullIcpSnapshot("https://hrms.example/api/integrations/odos/v1/external-manpower", SECRET, 1000);
    assert.deepEqual(r, { ok: true, received: 2, applied: 1 });
    assert.deepEqual(urls, ["https://hrms.example/api/integrations/odos/v1/icp-srf-costs"]);
    const skipped = await pullIcpSnapshot("https://hrms.example/other", SECRET, 1000);
    assert.equal(skipped.error, "no_icp_url");
    assert.equal(urls.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});
