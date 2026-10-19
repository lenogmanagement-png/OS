import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { SUPPORT_COST_CATEGORIES, emptySupportCostCategories, supportCostPlanInputSchema } from "@workspace/db/support-services-cost-plans";

const text = readFileSync("artifacts/api-server/src/routes/supportServicesCostPlans.ts", "utf8");
const ast = ts.createSourceFile("supportServicesCostPlans.ts", text, ts.ScriptTarget.Latest, true);
const parent = ast.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "parentContract")!;
function handlerCode(method: string) {
  const call = (ast.statements.find((node) => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === method) as ts.ExpressionStatement).expression as ts.CallExpression;
  return ts.transpileModule(`${parent.getText(ast)}; const handler = ${call.arguments[1].getText(ast)}; handler`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
}
const get = handlerCode("get"), put = handlerCode("put");
const input = (revision = 0): any => ({ revision, categories: Object.fromEntries(SUPPORT_COST_CATEGORIES.map(({ key }) => [key, { checked: false, price: null, manpowerIds: [] }])) });

function fixture() {
  const contractsTable = { id: "id", parentContractId: "parentContractId", sorType: "sorType", ctrNumber: "ctrNumber" };
  const plans = { contractId: "contractId", revision: "revision" };
  const manpowerTable = { id: "id", contractId: "contractId", discardedAt: "discardedAt", name: "name", position: "position" };
  const activityLogTable = {};
  const contracts: any[] = [
    { id: 42, parentContractId: null, sorType: "Support Services SoR", ctrNumber: "CTR-42", totalCost: "999.00" },
    { id: 43, parentContractId: null, sorType: "Fixed SoR" },
    { id: 44, parentContractId: 42, sorType: "Support Services SoR" },
  ];
  const roster: any[] = [{ id: 1, contractId: 42, name: "Alex", position: "Technician", discardedAt: null }, { id: 2, contractId: 42, name: "Sam", position: "Supervisor", discardedAt: null }, { id: 9, contractId: 999, name: "Other contract", position: "Worker", discardedAt: null }];
  const saved: any[] = [], writes: unknown[] = [];
  let concurrent = false;
  type Filter = (row: any) => boolean;
  const db = {
    select: () => ({ from: (table: unknown) => ({ where: async (filter: Filter) => (table === contractsTable ? contracts : table === plans ? saved : roster).filter(filter) }) }),
    insert: (table: unknown) => ({ values: (value: any) => {
      if (table === activityLogTable) { writes.push({ table: "audit", value }); return Promise.resolve(); }
      return { onConflictDoNothing: () => ({ returning: async () => {
        if (concurrent || saved.some((plan) => plan.contractId === value.contractId)) return [];
        saved.push(value); writes.push({ table: "plans", value }); return [value];
      } }) };
    } }),
    update: (table: unknown) => ({ set: (value: any) => ({ where: (filter: Filter) => ({ returning: async () => {
      assert.equal(table, plans, "the endpoint may only update its separate plan table");
      if (concurrent) return [];
      const matched = saved.filter(filter);
      for (const row of matched) Object.assign(row, value, { revision: row.revision + 1 });
      writes.push({ table: "plans", value }); return matched;
    } }) }) }),
  };
  const context = { db, contractsTable, plans, manpowerTable, activityLogTable, SUPPORT_COST_CATEGORIES, emptySupportCostCategories, supportCostPlanInputSchema,
    eq: (field: string, value: unknown) => (row: any) => row[field] === value,
    isNull: (field: string) => (row: any) => row[field] == null,
    and: (...filters: Filter[]) => (row: any) => filters.every((filter) => filter(row)), sql: () => ({ increment: true }),
  };
  return { contracts, roster, saved, writes, race: () => { concurrent = true; }, run: async (method: "get" | "put", contractId = "42", body?: unknown) => {
    let status = 200, output: any;
    const response = { status: (code: number) => { status = code; return response; }, json: (value: unknown) => { output = value; return response; } };
    await (runInNewContext(method === "get" ? get : put, { ...context }) as Function)({ params: { contractId }, body }, response);
    return { status, body: output };
  } };
}

test("a new plan has the six checklist categories and reading does not create rows", async () => {
  const state = fixture(); const result = await state.run("get");
  assert.equal(result.status, 200); assert.equal(result.body.revision, 0);
  assert.deepEqual(Object.keys(result.body.categories), SUPPORT_COST_CATEGORIES.map((category) => category.key));
  assert.equal(state.writes.length, 0);
});

test("saving persists category prices and canonical roster assignments without changing SRFs or their cost", async () => {
  const state = fixture(); const body = input();
  body.categories.operation = { checked: true, price: "125.5", manpowerIds: [1, 2] };
  body.categories.ppe = { checked: true, price: "50", manpowerIds: [1] };
  const before = JSON.stringify(state.contracts);
  const result = await state.run("put", "42", body);
  assert.equal(result.status, 200); assert.equal(result.body.revision, 1);
  assert.equal(result.body.categories.operation.price, "125.50");
  assert.equal(result.body.categories.operation.manpower[0].name, "Alex");
  assert.equal((await state.run("get")).body.categories.ppe.manpower[0].manpowerId, 1);
  assert.equal(JSON.stringify(state.contracts), before);
  assert.ok(state.writes.every((write: any) => ["plans", "audit"].includes(write.table)));
});

test("cost planning rejects other SOR types, SRF child records and missing contracts", async () => {
  for (const id of ["43", "44", "999", "invalid"]) {
    const state = fixture();
    assert.equal((await state.run("get", id)).status, 404);
    assert.equal((await state.run("put", id, input())).status, 404);
    assert.equal(state.writes.length, 0);
  }
});

test("assignments cannot include another contract's manpower or duplicate a person within a cost", async () => {
  for (const ids of [[9], [1, 1], [999]]) {
    const state = fixture(), body = input(); body.categories.operation.manpowerIds = ids;
    assert.equal((await state.run("put", "42", body)).status, 400);
    assert.equal(state.writes.length, 0);
  }
});

test("prices and payloads are validated without accepting SRF cost fields", async () => {
  for (const price of ["-1", "1.234", "1e5", "NaN", "9999999999999"]) {
    const state = fixture(), body = input(); body.categories.ppe.price = price;
    assert.equal((await state.run("put", "42", body)).status, 400);
    assert.equal(state.writes.length, 0);
  }
  const state = fixture();
  assert.equal((await state.run("put", "42", { ...input(), cost: 999 })).status, 400);
});

test("stale revisions and concurrent first saves never overwrite another session", async () => {
  const state = fixture(); await state.run("put", "42", input());
  const body = input(); body.categories.operation.price = "88";
  assert.equal((await state.run("put", "42", body)).status, 409);
  assert.equal(state.saved[0].categories.operation.price, null);
  state.race(); assert.equal((await state.run("put", "42", input(1))).status, 409);
  const fresh = fixture(); fresh.race(); assert.equal((await fresh.run("put", "42", input())).status, 409);
});

test("existing assignments survive roster discard while newly assigning discarded manpower is rejected", async () => {
  const state = fixture(), body = input(); body.categories.operation.manpowerIds = [1];
  await state.run("put", "42", body);
  state.roster[0].discardedAt = new Date();
  body.revision = 1; body.categories.operation.price = "15";
  assert.equal((await state.run("put", "42", body)).status, 200);
  assert.equal(state.saved[0].categories.operation.manpower[0].name, "Alex");
  body.revision = 2; body.categories.ppe.manpowerIds = [1];
  assert.equal((await state.run("put", "42", body)).status, 400);
});
