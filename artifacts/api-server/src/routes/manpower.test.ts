import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import type { AddressInfo } from "node:net";
import {
  manpowerTable,
  hrmsExternalManpowerTable,
  type PublicUser,
} from "@workspace/db";
import router from "./manpower";
import { requireAuth, requireModule } from "../middlewares/auth";
import { applyHrmsUpsert, parseHrmsRecord } from "../lib/hrmsSync";

function fixture(linked = true) {
  let row: any = {
    id: 1,
    contractId: 42,
    name: "Fixture",
    nric: null,
    position: "Technician",
    attachedTo: "Site",
    contractOwner: "Manager",
    hrmsId: linked ? 71 : null,
    contractStartDate: "2026-01-01",
    contractEndDate: "2026-12-31",
    salary: "2500.00",
    basicCosting: "0.10",
    contractItemRate: "4000.00",
    claimMarkup: "100.00",
    profitMargin: "1350.00",
    status: "Active",
  };
  let external: any = { hrmsId: 71, seq: 1, deletedAt: null };
  const updates: any[] = [];
  const db: any = {
    select: () => ({
      from: (table: unknown) => ({
        where: async () =>
          table === hrmsExternalManpowerTable
            ? linked
              ? [external]
              : []
            : [row],
      }),
    }),
    update: (table: unknown) => ({
      set: (values: any) => ({
        where: () => ({
          then: (resolve: any) => Promise.resolve().then(resolve),
          returning: async () => {
            if (table === manpowerTable) {
              updates.push(values);
              row = { ...row, ...values };
              return [row];
            }
            return [];
          },
        }),
      }),
    }),
    insert: () => ({
      values: (values: any) => ({
        onConflictDoUpdate: () => ({
          returning: async () => {
            external = { ...external, ...values };
            return [{ id: 1 }];
          },
        }),
      }),
    }),
    delete: () => ({ where: async () => undefined }),
    transaction: async (run: any) => run(db),
  };
  (globalThis as any).__opsTestDb = db;
  return { row: () => ({ ...row }), updates };
}

async function patch(data: unknown, role: PublicUser["role"] = "super_admin") {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = {
      id: 11,
      role,
      status: "approved",
      moduleAccess: ["contract_management"],
      moduleViewOnly: [],
    } as unknown as PublicUser;
    next();
  });
  app.use("/api", requireAuth, requireModule("contract_management"), router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const response = await fetch(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/manpower/1`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      },
    );
    return { status: response.status, body: await response.json() };
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("existing authorized admin roles can update linked and unlinked periods without financial changes", async () => {
  for (const linked of [true, false])
    for (const role of ["super_admin", "dc_super_admin"] as const) {
      const f = fixture(linked),
        before = f.row();
      const result = await patch(
        { contractStartDate: "2026-02-01", contractEndDate: "2027-01-31" },
        role,
      );
      assert.equal(result.status, 200);
      assert.deepEqual(f.row(), {
        ...before,
        contractStartDate: "2026-02-01",
        contractEndDate: "2027-01-31",
      });
      assert.equal(f.updates.length, 1);
    }
});

test("invalid periods and malformed dates reject the whole update", async () => {
  for (const data of [
    { contractStartDate: "2027-01-01" },
    { contractEndDate: "2025-01-01" },
    { contractEndDate: "2026-02-30" },
    { contractStartDate: 123 },
  ]) {
    const f = fixture(),
      before = f.row();
    const result = await patch({ ...data, status: "Inactive" });
    assert.equal(result.status, 400);
    assert.equal(f.updates.length, 0);
    assert.deepEqual(f.row(), before);
  }
});

test("ordinary users cannot change periods and linked HRMS fields remain protected", async () => {
  const f = fixture(),
    before = f.row();
  assert.equal(
    (await patch({ contractEndDate: "2027-01-01" }, "user")).status,
    403,
  );
  assert.equal(f.updates.length, 0);
  assert.equal(
    (
      await patch({
        contractEndDate: "2027-01-01",
        position: "Other",
        attachedTo: "Other",
        contractOwner: "Other",
      })
    ).status,
    200,
  );
  assert.deepEqual(f.row(), { ...before, contractEndDate: "2027-01-01" });
});

test("null dates are allowed and unrelated edits do not revalidate untouched legacy dates", async () => {
  const f = fixture();
  assert.equal(
    (await patch({ contractStartDate: null, contractEndDate: null })).status,
    200,
  );
  assert.equal(f.row().contractStartDate, null);
  assert.equal(f.row().contractEndDate, null);
  assert.equal((await patch({ status: "Inactive" })).status, 200);
  assert.equal(f.row().status, "Inactive");
});

test("a later HRMS upsert retains admin dates and financials while syncing its other owned fields", async () => {
  const f = fixture();
  await patch({
    contractStartDate: "2026-02-01",
    contractEndDate: "2027-01-31",
  });
  const before = f.row();
  const incoming = parseHrmsRecord({
    hrmsId: 71,
    seq: 2,
    odosManpowerIds: [],
    position: "HRMS Position",
    attachedTo: { name: "HRMS Site" },
    contractPic: "HRMS Manager",
    contractStartDate: "2020-01-01",
    contractEndDate: "2020-12-31",
  });
  assert.ok(incoming);
  assert.equal(await applyHrmsUpsert(incoming), "applied");
  assert.deepEqual(f.row(), {
    ...before,
    position: "HRMS Position",
    attachedTo: "HRMS Site",
    contractOwner: "HRMS Manager",
  });
});
