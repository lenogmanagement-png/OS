import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("./supportServicesSor.ts", import.meta.url), "utf8");
const ast = ts.createSourceFile("supportServicesSor.ts", source, ts.ScriptTarget.Latest, true);
const code = ts.transpileModule(
  ast.statements.filter((node) => !ts.isImportDeclaration(node) && !ts.isExportAssignment(node))
    .map((node) => node.getText(ast)).join("\n"),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;

function fixture() {
  const handlers: Record<string, Function> = {};
  const rows: any[] = [];
  const router = Object.fromEntries(["get", "post", "patch", "delete"].map((method) => [
    method, (_path: string, ...callbacks: Function[]) => { handlers[method] = callbacks.at(-1)!; },
  ]));
  const db = {
    select: () => ({ from: () => ({ where: async (id: number) => rows.filter((row) => row.id === id) }) }),
    insert: () => ({ values: (values: any) => ({ returning: async () => {
      const row = { ...values, id: rows.length + 1 }; rows.push(row); return [row];
    } }) }),
    update: () => ({ set: (patch: any) => ({ where: (id: number) => ({ returning: async () => {
      const row = rows.find((row) => row.id === id);
      if (!row) return [];
      Object.assign(row, patch); return [row];
    } }) }) }),
  };
  runInNewContext(code, { Router: () => router, requireContractSuperAdmin: () => {}, db,
    supportServicesSorTable: { id: "id" }, eq: (_column: string, id: number) => id });
  return { rows, request: async (method: string, body: any, id = "1") => {
    let status = 200;
    let output: any;
    const res = { status: (value: number) => { status = value; return res; }, json: (value: any) => { output = value; } };
    await handlers[method]({ params: { id }, body }, res);
    return { status, body: output };
  } };
}

test("salary range survives create, edit, partial edit, and clearing", async () => {
  const f = fixture();
  let result = await f.request("post", { itemDescription: "Supervisor", salaryRangeFrom: "2000.50", salaryRangeTo: 4000 });
  assert.equal(result.status, 201);
  assert.equal(result.body.salaryRangeFrom, 2000.5);
  assert.equal(result.body.salaryRangeTo, 4000);
  result = await f.request("patch", { salaryRangeFrom: 2500, salaryRangeTo: 4500 });
  assert.equal(result.status, 200);
  assert.equal(result.body.salaryRangeFrom, 2500);
  result = await f.request("patch", { salaryRangeTo: 5000 });
  assert.equal(result.status, 200);
  assert.equal(result.body.salaryRangeFrom, 2500);
  assert.equal(result.body.salaryRangeTo, 5000);
  result = await f.request("patch", { salaryRangeFrom: null, salaryRangeTo: null });
  assert.equal(result.status, 200);
  assert.equal(result.body.salaryRangeFrom, null);
  assert.equal(result.body.salaryRangeTo, null);
});

test("blank ranges remain compatible with existing imports and unrelated edits", async () => {
  const f = fixture();
  const created = await f.request("post", { itemDescription: "Technician", basicSalaryRate: 1 });
  assert.equal(created.status, 201);
  assert.equal(created.body.salaryRangeFrom, null);
  const edited = await f.request("patch", { managementFeeRate: 200 });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.salaryRangeTo, null);
  assert.equal(edited.body.managementFeeRate, 200);
});

test("invalid salary ranges cannot create or change a saved row", async () => {
  const f = fixture();
  await f.request("post", { itemDescription: "Supervisor", salaryRangeFrom: 2000, salaryRangeTo: 4000 });
  for (const range of [
    { salaryRangeFrom: 5000, salaryRangeTo: 2000 },
    { salaryRangeFrom: -1, salaryRangeTo: 2000 },
    { salaryRangeFrom: 1000 },
    { salaryRangeFrom: "invalid", salaryRangeTo: 2000 },
    { salaryRangeFrom: false, salaryRangeTo: 2000 },
    { salaryRangeFrom: Infinity, salaryRangeTo: 2000 },
    { salaryRangeFrom: " ", salaryRangeTo: 2000 },
  ]) {
    assert.equal((await f.request("post", { itemDescription: "Invalid", ...range })).status, 400);
  }
  assert.equal((await f.request("patch", { salaryRangeFrom: 5000 })).status, 400);
  assert.equal(f.rows.length, 1);
  assert.equal(f.rows[0].salaryRangeFrom, 2000);
  assert.equal((await f.request("patch", { salaryRangeFrom: 0, salaryRangeTo: 0 })).status, 200);
});
