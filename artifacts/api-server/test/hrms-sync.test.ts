import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import {
  db,
  pool,
  manpowerTable,
  employeesTable,
  manpowerPersonalDetailsTable,
  hrmsExternalManpowerTable,
  hrManpowerRemarksTable,
} from "@workspace/db";
import {
  applyHrmsUpsert,
  applyHrmsDelete,
  parseHrmsRecord,
  pullFromHrms,
  sweepInactiveDates,
  verifyHrmsSignature,
} from "../src/lib/hrmsSync";
import {
  activeInMonth,
  inactiveFromFor,
  lastWorkingDayOf,
  leaverLabel,
} from "@workspace/db/manpower-activity";

// No actual HTTP request is permitted, even if a future sync path adds fetch.
const originalFetch = globalThis.fetch;
const denyFetch: typeof fetch = async () => {
  throw new Error("Network disabled in sync regression test");
};
globalThis.fetch = denyFetch;
const tables = [
  manpowerTable,
  employeesTable,
  manpowerPersonalDetailsTable,
  hrmsExternalManpowerTable,
  hrManpowerRemarksTable,
];
before(async () => {
  for (const table of tables) {
    const config = getTableConfig(table);
    // Isolated fixture DDL only, never migrations or an existing database.
    await pool.query(
      `CREATE TABLE "${config.name}" (${config.columns
        .map((c) => {
          const defaultValue = [
            "created_at",
            "updated_at",
            "received_at",
          ].includes(c.name)
            ? " DEFAULT now()"
            : "";
          return `"${c.name}" ${c.getSQLType()}${c.primary ? " PRIMARY KEY" : c.isUnique ? " UNIQUE" : ""}${defaultValue}`;
        })
        .join(", ")})`,
    );
  }
});
after(async () => {
  globalThis.fetch = originalFetch;
  await pool.end();
});
beforeEach(async () => {
  globalThis.fetch = denyFetch;
  delete process.env.ODOS_SYNC_SECRET;
  delete process.env.HRMS_SNAPSHOT_URL;
  for (const table of tables)
    await pool.query(
      `TRUNCATE "${getTableConfig(table).name}" RESTART IDENTITY`,
    );
  await db
    .insert(employeesTable)
    .values({
      id: 91,
      empCode: "ISOLATED-91",
      fullName: "Employee Fixture",
      nric: "910101145678",
      employmentType: "FTE",
    });
  await db
    .insert(hrmsExternalManpowerTable)
    .values({ hrmsId: 71, seq: 1, name: "HRMS Original", odosManpowerIds: [] });
  await db.insert(manpowerTable).values(
    [1, 2, 3].map((id) => ({
      id,
      employeeId: 91,
      contractId: 40 + id,
      name: `ODOS Fixture ${id}`,
      nric: `90010${id}145678`,
      position: "ODOS Position",
      attachedTo: "ODOS Site",
      reportingSection: "Section",
      contractOwner: "ODOS Owner",
      hrmsId: id === 3 ? null : 71,
      contractStartDate: id === 1 ? "2026-02-01" : "2026-03-01",
      contractEndDate: id === 1 ? "2027-02-01" : "2027-03-01",
      salary: "2500.00",
      basicCosting: "0.10",
      contractItem: "Technician",
      contractItemRate: "4000.00",
      claimMarkup: "100.00",
      profitMargin: "1350.0000",
      status: "Active",
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
  );
  await db.insert(manpowerPersonalDetailsTable).values(
    [1, 2, 3].map((manpowerId) => ({
      manpowerId,
      telephoneNumber: "Original Phone",
      bankAccNumber: "FIXTURE-ACCOUNT",
      emergency1Name: "Fixture Contact",
    })),
  );
  await db
    .insert(hrManpowerRemarksTable)
    .values(
      [1, 2, 3].map((manpowerId) => ({
        manpowerId,
        remark: "Original remark",
        updatedByName: "Fixture",
      })),
    );
});
const placements = () =>
  db.select().from(manpowerTable).orderBy(manpowerTable.id);
const external = () =>
  db
    .select()
    .from(hrmsExternalManpowerTable)
    .orderBy(hrmsExternalManpowerTable.hrmsId);
const employee = () => db.select().from(employeesTable);
const details = () =>
  db
    .select()
    .from(manpowerPersonalDetailsTable)
    .orderBy(manpowerPersonalDetailsTable.manpowerId);
const remarks = () =>
  db
    .select()
    .from(hrManpowerRemarksTable)
    .orderBy(hrManpowerRemarksTable.manpowerId);
const incoming = (overrides: Record<string, unknown> = {}) => {
  const result = parseHrmsRecord({
    hrmsId: 71,
    seq: 2,
    name: "HRMS New Name",
    icNumber: null,
    basicSalary: 9000,
    position: "HRMS Position",
    attachedTo: { name: "HRMS Site" },
    contractPic: "HRMS Owner",
    contractStartDate: "2020-01-01",
    contractEndDate: "2020-12-31",
    phone: "New HRMS Phone",
    remark: "New HRMS remark",
    odosManpowerIds: [],
    ...overrides,
  });
  assert.ok(result);
  return result;
};
const snapshot = async () => ({
  placements: await placements(),
  external: await external(),
  employee: await employee(),
  details: await details(),
  remarks: await remarks(),
});

test("upsert retains both admin periods and every ODOS-owned field on multiple contracts; HRMS-owned fields and external mirror still sync", async () => {
  const before = await snapshot();
  assert.equal(await applyHrmsUpsert(incoming()), "applied");
  const after = await snapshot();
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(after.placements[i], {
      ...before.placements[i],
      position: "HRMS Position",
      attachedTo: "HRMS Site",
      contractOwner: "HRMS Owner",
      updatedAt: after.placements[i].updatedAt,
    });
    assert.deepEqual(after.details[i], {
      ...before.details[i],
      telephoneNumber: "New HRMS Phone",
      updatedAt: after.details[i].updatedAt,
    });
    assert.deepEqual(after.remarks[i], {
      ...before.remarks[i],
      remark: "New HRMS remark",
      updatedByName: "HRMS",
      updatedAt: after.remarks[i].updatedAt,
    });
  }
  assert.deepEqual(after.placements[2], before.placements[2]);
  assert.deepEqual(after.details[2], before.details[2]);
  assert.deepEqual(after.remarks[2], before.remarks[2]);
  assert.deepEqual(after.employee, before.employee);
  const mirror = after.external[0];
  assert.equal(mirror.contractStartDate, "2020-01-01");
  assert.equal(mirror.contractEndDate, "2020-12-31");
  assert.equal(mirror.name, "HRMS New Name");
  assert.equal(mirror.basicSalary, "9000.00");
  assert.equal(mirror.seq, 2);
});

test("repeated and older upserts/deletes remain complete no-ops", async () => {
  await applyHrmsUpsert(incoming());
  const before = await snapshot();
  for (const seq of [2, 1, 0]) {
    assert.equal(
      await applyHrmsUpsert(
        incoming({ seq, contractStartDate: null, contractEndDate: null }),
      ),
      "stale",
    );
    assert.equal(await applyHrmsDelete(71, seq), "stale");
    assert.deepEqual(await snapshot(), before);
  }
});

test("missing HRMS dates cannot clear ODOS dates; blank position, phone and remark preserve existing sync behavior", async () => {
  const before = await snapshot();
  await applyHrmsUpsert(
    incoming({
      contractStartDate: null,
      contractEndDate: null,
      position: null,
      phone: null,
      remark: null,
    }),
  );
  const after = await snapshot();
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(after.placements[i], {
      ...before.placements[i],
      attachedTo: "HRMS Site",
      contractOwner: "HRMS Owner",
      updatedAt: after.placements[i].updatedAt,
    });
    assert.equal(after.details[i].telephoneNumber, null);
    assert.equal(
      after.details[i].bankAccNumber,
      before.details[i].bankAccNumber,
    );
  }
  assert.deepEqual(after.remarks, [before.remarks[2]]);
  assert.deepEqual(after.employee, before.employee);
});

test("HRMS deletion retains records, dates and financials; newer upsert still works without reactivating status", async () => {
  const before = await snapshot();
  assert.equal(await applyHrmsDelete(71, 3), "applied");
  const removed = await snapshot();
  for (let i = 0; i < 2; i++)
    assert.deepEqual(removed.placements[i], {
      ...before.placements[i],
      status: "Inactive",
      updatedAt: removed.placements[i].updatedAt,
    });
  assert.ok(removed.external[0].deletedAt);
  assert.equal(removed.placements.length, 3);
  assert.deepEqual(removed.employee, before.employee);
  assert.deepEqual(removed.details, before.details);
  assert.deepEqual(removed.remarks, before.remarks);
  assert.equal(await applyHrmsUpsert(incoming({ seq: 4 })), "applied");
  const restored = await placements();
  assert.equal(restored[0].status, "Inactive");
  assert.equal(
    restored[0].contractStartDate,
    before.placements[0].contractStartDate,
  );
  assert.equal(
    restored[0].contractEndDate,
    before.placements[0].contractEndDate,
  );
  assert.equal((await external())[0].deletedAt, null);
});

async function pullFixture(body: unknown) {
  process.env.ODOS_SYNC_SECRET = "isolated-test-secret";
  process.env.HRMS_SNAPSHOT_URL = "https://isolated-fixture.invalid/snapshot";
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(url, process.env.HRMS_SNAPSHOT_URL);
    assert.equal(
      (options?.headers as Record<string, string>).Authorization,
      "Bearer isolated-test-secret",
    );
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const result = await pullFromHrms();
  assert.equal(calls, 1);
  return result;
}

test("mocked snapshot pull and later IC linking preserve independent contract dates and employee data", async () => {
  const before = await snapshot();
  const record = {
    hrmsId: 71,
    seq: 2,
    position: "Pull Position",
    attachedTo: { name: "Pull Site" },
    contractPic: "Pull Owner",
    contractStartDate: "2010-01-01",
    contractEndDate: "2010-12-31",
    icNumber: "990101145678",
    odosManpowerIds: [],
  };
  const first = await pullFixture({ seq: 2, records: [record] });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.applied, 1);
  assert.equal(first.linkedByIc, 0);
  // Model a local placement acquiring this IC after HRMS already sent it.
  await db
    .update(manpowerTable)
    .set({ nric: record.icNumber })
    .where(eq(manpowerTable.id, 3));
  const result = await pullFixture({ seq: 2, records: [record] });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.applied, 0);
  assert.equal(result.linkedByIc, 1);
  const after = await placements();
  for (let i = 0; i < 3; i++)
    assert.deepEqual(after[i], {
      ...before.placements[i],
      ...(i === 2 ? { nric: record.icNumber } : {}),
      hrmsId: 71,
      position: "Pull Position",
      attachedTo: "Pull Site",
      contractOwner: "Pull Owner",
      updatedAt: after[i].updatedAt,
    });
  assert.deepEqual(await employee(), before.employee);
  assert.equal((await external())[0].contractStartDate, "2010-01-01");
});

test("empty/unreadable snapshots retain existing deletion safeguards without changing protected dates", async () => {
  const before = await snapshot();
  for (const records of [[], [{}]]) {
    const result = await pullFixture({ seq: 5, records });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.deletionsWithheld, 1);
    assert.equal(result.deleted, 0);
    assert.deepEqual(await snapshot(), before);
  }
});

test("explicit placement-ID linking updates only its intended fixture and retains its saved period", async () => {
  const before = await snapshot();
  await applyHrmsUpsert(incoming({ hrmsId: 72, odosManpowerIds: [3] }));
  const after = await placements();
  assert.deepEqual(after[0], before.placements[0]);
  assert.deepEqual(after[1], before.placements[1]);
  assert.deepEqual(after[2], {
    ...before.placements[2],
    hrmsId: 72,
    position: "HRMS Position",
    attachedTo: "HRMS Site",
    contractOwner: "HRMS Owner",
    updatedAt: after[2].updatedAt,
  });
  assert.deepEqual(await employee(), before.employee);
});

test("signature verification still accepts authentic fixture messages and rejects tampering/replays", () => {
  process.env.ODOS_SYNC_SECRET = "isolated-test-secret";
  const rawBody = Buffer.from(JSON.stringify({ event: "ping" }));
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature =
    "sha256=" +
    createHmac("sha256", "isolated-test-secret")
      .update(`${timestamp}.`)
      .update(rawBody)
      .digest("hex");
  const request = (body: Buffer, time = timestamp) =>
    ({
      rawBody: body,
      get: (key: string) => (key === "X-HRMS-Timestamp" ? time : signature),
    }) as any;
  assert.deepEqual(verifyHrmsSignature(request(rawBody)), { ok: true });
  assert.equal(verifyHrmsSignature(request(Buffer.from("tampered"))).ok, false);
  assert.equal(
    verifyHrmsSignature(request(rawBody, String(Number(timestamp) - 600))).ok,
    false,
  );
});

/* ── Termination (2026-12-14) ─────────────────────────────────────────── */

const FUTURE_LAST_DAY = "2099-06-15";
const PAST_LAST_DAY = "2020-06-30";
const terminated = (lastWorkingDay: string, seq: number, extra: Record<string, unknown> = {}) =>
  incoming({ seq, termination: { lastWorkingDay, reason: "resignation" }, ...extra });

test("month rule: a dated leaver counts up to the month of the last working day", () => {
  const p = { status: "Inactive", inactiveFrom: inactiveFromFor("2026-12-15") };
  assert.equal(p.inactiveFrom, "2026-12-16");
  assert.equal(lastWorkingDayOf(p.inactiveFrom), "2026-12-15");
  assert.equal(activeInMonth(p, "2026-11"), true);
  assert.equal(activeInMonth(p, "2026-12"), true);
  assert.equal(activeInMonth(p, "2027-01"), false);
  // Last day on the last day of a month: off from the next month.
  const eom = { status: "Inactive", inactiveFrom: inactiveFromFor("2026-12-31") };
  assert.equal(eom.inactiveFrom, "2027-01-01");
  assert.equal(activeInMonth(eom, "2026-12"), true);
  assert.equal(activeInMonth(eom, "2027-01"), false);
  // Undated keeps the old meaning of the flag; discarded is never active.
  assert.equal(activeInMonth({ status: "Inactive" }, "2020-01"), false);
  assert.equal(activeInMonth({ status: "Active" }, "2099-01"), true);
  assert.equal(activeInMonth({ status: "Active", discardedAt: new Date() }, "2026-12"), false);
  assert.equal(leaverLabel({ inactiveFrom: "2026-12-16", inactiveSource: "hrms_termination" }, "2026-12-14"), "Leaving 15 Dec 2026 (HRMS)");
  assert.equal(leaverLabel({ inactiveFrom: "2026-12-16", inactiveSource: "manual" }, "2026-12-20"), "Left 15 Dec 2026");
  assert.equal(leaverLabel({ inactiveFrom: null }), null);
});

test("an older HRMS without the termination field changes nothing about status", async () => {
  assert.equal(await applyHrmsUpsert(incoming()), "applied");
  for (const p of (await placements()).slice(0, 2)) {
    assert.equal(p.status, "Active");
    assert.equal(p.inactiveFrom, null);
    assert.equal(p.inactiveSource, null);
  }
});

test("a termination dates every linked placement; notice keeps them Active, a past day makes them Inactive", async () => {
  assert.equal(await applyHrmsUpsert(terminated(FUTURE_LAST_DAY, 2)), "applied");
  let rows = await placements();
  for (const p of rows.slice(0, 2)) {
    assert.equal(p.inactiveFrom, "2099-06-16");
    assert.equal(p.inactiveSource, "hrms_termination");
    assert.equal(p.status, "Active");
  }
  // The unlinked placement is not touched.
  assert.equal(rows[2].inactiveFrom, null);
  assert.equal(rows[2].status, "Active");
  const [mirror] = await external();
  assert.equal(mirror.lastWorkingDay, FUTURE_LAST_DAY);
  assert.equal(mirror.terminationReason, "resignation");

  // HR corrects the date to one already passed.
  assert.equal(await applyHrmsUpsert(terminated(PAST_LAST_DAY, 3)), "applied");
  rows = await placements();
  for (const p of rows.slice(0, 2)) {
    assert.equal(p.inactiveFrom, "2020-07-01");
    assert.equal(p.status, "Inactive");
  }
  // A retry of the earlier record is stale and changes nothing.
  assert.equal(await applyHrmsUpsert(terminated(FUTURE_LAST_DAY, 2)), "stale");
  assert.equal((await placements())[0].inactiveFrom, "2020-07-01");
});

test("a placement already ended in ODOS keeps its own date unless HRMS's is earlier", async () => {
  // Placement 1 left its contract by hand, with no date; placement 2 has a
  // manual date after HRMS's.
  await db.update(manpowerTable).set({ status: "Inactive" }).where(eq(manpowerTable.id, 1));
  await db
    .update(manpowerTable)
    .set({ inactiveFrom: "2099-12-01", inactiveSource: "manual" })
    .where(eq(manpowerTable.id, 2));
  assert.equal(await applyHrmsUpsert(terminated(FUTURE_LAST_DAY, 2)), "applied");
  const [one, two] = await placements();
  assert.equal(one.inactiveFrom, null);
  assert.equal(one.status, "Inactive");
  assert.equal(two.inactiveFrom, "2099-06-16");
  assert.equal(two.inactiveSource, "manual");
});

test("undo makes HRMS's terminated placements Active again; a manual Inactive stays", async () => {
  await db.update(manpowerTable).set({ status: "Inactive" }).where(eq(manpowerTable.id, 2));
  assert.equal(await applyHrmsUpsert(terminated(PAST_LAST_DAY, 2)), "applied");
  assert.equal(await applyHrmsUpsert(incoming({ seq: 3, termination: null })), "applied");
  const [one, two] = await placements();
  assert.equal(one.status, "Active");
  assert.equal(one.inactiveFrom, null);
  assert.equal(one.inactiveSource, null);
  assert.equal(two.status, "Inactive");
  assert.equal(two.inactiveSource, null);
});

test("a rehire leaves the earlier engagement's placements Inactive and no longer overwrites them", async () => {
  assert.equal(await applyHrmsUpsert(terminated(PAST_LAST_DAY, 2)), "applied");
  assert.equal(
    await applyHrmsUpsert(
      incoming({ seq: 3, termination: null, rehiredOn: "2021-01-04", position: "New Engagement Role" }),
    ),
    "applied",
  );
  for (const p of (await placements()).slice(0, 2)) {
    assert.equal(p.status, "Inactive");
    assert.equal(p.inactiveFrom, "2020-07-01");
    assert.equal(p.position, "HRMS Position");
  }
  // A placement for the new engagement is followed as usual.
  await db.update(manpowerTable).set({ hrmsId: 71 }).where(eq(manpowerTable.id, 3));
  assert.equal(
    await applyHrmsUpsert(
      incoming({ seq: 4, termination: null, rehiredOn: "2021-01-04", position: "New Engagement Role" }),
    ),
    "applied",
  );
  const three = (await placements())[2];
  assert.equal(three.position, "New Engagement Role");
  assert.equal(three.status, "Active");
  // Terminating again ends only the new engagement.
  assert.equal(
    await applyHrmsUpsert(terminated("2022-03-31", 5, { rehiredOn: "2021-01-04" })),
    "applied",
  );
  const rows = await placements();
  assert.equal(rows[0].inactiveFrom, "2020-07-01");
  assert.equal(rows[2].inactiveFrom, "2022-04-01");
  assert.equal(rows[2].status, "Inactive");
});

test("nobody links to a terminated person by IC", async () => {
  // Placement 3 carries this IC and belongs to no one.
  await db.update(manpowerTable).set({ hrmsId: null }).where(eq(manpowerTable.id, 3));
  assert.equal(
    await applyHrmsUpsert(
      incoming({ hrmsId: 72, seq: 2, icNumber: "900103145678", termination: { lastWorkingDay: PAST_LAST_DAY, reason: "resignation" } }),
    ),
    "applied",
  );
  assert.equal((await placements())[2].hrmsId, null);
  assert.equal(await applyHrmsUpsert(incoming({ hrmsId: 72, seq: 3, icNumber: "900103145678" })), "applied");
  assert.equal((await placements())[2].hrmsId, 72);
});

test("the sweep ends a notice period on the day it runs out", async () => {
  await db
    .update(manpowerTable)
    .set({ inactiveFrom: "2020-01-01", inactiveSource: "manual", status: "Active" })
    .where(eq(manpowerTable.id, 3));
  await db
    .update(manpowerTable)
    .set({ inactiveFrom: "2099-01-01", inactiveSource: "manual", status: "Active" })
    .where(eq(manpowerTable.id, 2));
  assert.equal(await sweepInactiveDates(), 1);
  const rows = await placements();
  assert.equal(rows[2].status, "Inactive");
  assert.equal(rows[1].status, "Active");
  assert.equal(await sweepInactiveDates(), 0);
});
