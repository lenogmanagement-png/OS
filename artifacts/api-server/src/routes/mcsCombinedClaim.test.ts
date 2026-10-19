import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { parseClaim, combineClaims } from "@workspace/db/mcs-claims";

// Run the real finalisation handler against in-memory rows, without importing
// the production router or connecting to a database.
const source = readFileSync("artifacts/api-server/src/routes/timesheets.ts", "utf8");
const ast = ts.createSourceFile("timesheets.ts", source, ts.ScriptTarget.Latest, true);
const call = (ast.statements.find((node) => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === "post" && (node.expression.arguments[0] as ts.StringLiteral)?.text === "/mcs/:sheetId/accept-claim") as ts.ExpressionStatement).expression as ts.CallExpression;
const code = ts.transpileModule(`const handler = ${call.arguments[1].getText(ast)}; handler`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

function fixture(populated: boolean, approved = false) {
  const line = (value: number) => ({ workerName: "Worker", parentPosition: "Technician", itemCode: null, rateType: "Normal", qty: 1, uom: "Pax", duration: 1, durationUnit: "Hours", unitPrice: value });
  const sheet: any = { id: 1, contractId: 7, claimSnapshot: { value: 50, lines: [line(50)] } };
  const srf: any = { id: 7, mcsDocStatus: approved ? "Approved" : "Draft", mcsRevision: 0 };
  const contractsTable = { id: "contract" }, mcsSheets = { id: "sheet", contractId: "contractId", claimSnapshot: "snapshot", year: "year", month: "month" }, timesheetEntries = { mcsSheetId: "mcsSheetId" };
  const otherSnapshot = { value: 100, lines: [line(100)] };
  let writes = 0;
  const query = (rows: unknown[]) => Object.assign(Promise.resolve(rows), { for: async () => rows, orderBy: async () => rows });
  const tx = {
    select: () => ({ from: (table: unknown) => ({ where: () => query(table === contractsTable ? [srf] : table === timesheetEntries ? populated ? [{ workerName: "Worker" }] : [] : [{ snapshot: sheet.claimSnapshot }, { snapshot: otherSnapshot }]) }) }),
    update: (table: unknown) => ({ set: (patch: unknown) => ({ where: () => {
      writes++;
      Object.assign(table === mcsSheets ? sheet : srf, patch);
      return Object.assign(Promise.resolve(), { returning: async () => [srf] });
    } }) }),
  };
  const handler = runInNewContext(code, {
    db: { select: () => ({ from: () => ({ where: async () => [sheet] }) }), transaction: async (fn: Function) => fn(tx) },
    contractsTable, mcsSheets, timesheetEntries, parseClaim, combineClaims,
    eq: () => ({}), usesMcsStage: async () => true, sorTypeOf: async () => "Fixed SoR",
    MCS_FINALISED: "Finalised", McsLockedError: class extends Error {}, SamurClaimError: class extends Error {},
    handleMcsLocked: (_error: unknown, response: any) => approved ? (response.status(423).json({ error: "Locked" }), true) : false,
  }) as Function;
  return { sheet, srf, writes: () => writes, run: async () => {
    let status = 200, body: any;
    await handler({ params: { sheetId: "1" }, body: { value: 0, lines: [] } }, { status: (value: number) => { status = value; return { json: (value: unknown) => { body = value; } }; }, json: (value: unknown) => { body = value; } });
    return { status, body };
  } };
}

test("finalising an emptied range removes its old amount from the combined claim", async () => {
  const state = fixture(false);
  const result = await state.run();
  assert.equal(result.status, 200);
  assert.equal(state.sheet.claimSnapshot, null);
  assert.equal(result.body.mcsClaimValue, 100);
  assert.equal(state.srf.jobCompletionLines.length, 1);
  assert.equal((await state.run()).body.mcsClaimValue, 100);
});

test("a populated range cannot erase its claim by submitting no lines", async () => {
  const state = fixture(true);
  assert.equal((await state.run()).status, 400);
  assert.equal(state.writes(), 0);
  assert.equal(state.sheet.claimSnapshot.value, 50);
});

test("combined finalisation retains approval locks", async () => {
  const state = fixture(false, true);
  assert.equal((await state.run()).status, 423);
  assert.equal(state.writes(), 0);
});
