import { requireModule } from "../middlewares/auth";
import type { PublicUser } from "@workspace/db";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { parseClaim, combineClaims } from "@workspace/db/mcs-claims";
import { UpdateContractBody, UpdateContractParams } from "@workspace/api-zod";
import { applySrfClosureDates } from "./srfClosureDates";
import { withMcsInvoicePeriods } from "./mcsInvoicePeriods";

const source = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
function evaluate(text: string, context: Record<string, unknown>) {
  return runInNewContext(ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context);
}

test("ordinary saves cannot approve or undo document approvals", async () => {
  const text = source("../routes/contracts.ts");
  const ast = ts.createSourceFile("contracts.ts", text, ts.ScriptTarget.Latest, true);
  const statement = ast.statements.find((item) => ts.isExpressionStatement(item) && ts.isCallExpression(item.expression) && ts.isPropertyAccessExpression(item.expression.expression) && item.expression.expression.name.text === "patch" && (item.expression.arguments[0] as ts.StringLiteral)?.text === "/contracts/:id") as ts.ExpressionStatement;
  const call = statement.expression as ts.CallExpression;
  for (const approved of [true, false]) {
    const row: any = { id: 1, parentContractId: null, invoiceStatus: approved ? "Approved" : "Draft", invoiceApproved: approved, mcsDocStatus: approved ? "Approved" : null, mcsApproved: approved, description: "Before" };
    const db = {
      select: () => ({ from: () => ({ where: async () => [row] }) }),
      update: () => ({ set: (patch: object) => ({ where: () => ({ returning: async () => { Object.assign(row, patch); return [row]; } }) }) }),
    };
    const handler = evaluate(`const handler = ${call.arguments[1].getText(ast)}; handler`, {
      db, contractsTable: { id: "id" }, UpdateContractBody, UpdateContractParams,
      UpdateContractResponse: { parse: (value: unknown) => value },
      canAdministerContracts: () => false, hasModuleAccess: () => true, isLockedByOther: () => null,
      usesMcsStage: async () => true, eq: () => ({}), isPaid: () => false,
      applySrfClosureDates, todayStrKL: () => "2026-11-24",
      logActivity: async () => {}, labelOf: () => "Example", computeFields: (value: unknown) => value,
      broadcastContractUpdate() {}, broadcastChildrenChanged() {},
    }) as Function;
    let code = 200;
    await handler({ params: { id: "1" }, user: { id: 1 }, body: { description: "After", srfSubmission: "Returned", invoiceStatus: approved ? "Draft" : "Approved", invoiceApproved: !approved, mcsDocStatus: approved ? "" : "Approved", mcsApproved: !approved } }, { status: (status: number) => { code = status; return { json() {} }; }, json() {} });
    assert.equal(code, 200);
    assert.equal(row.description, "After");
    assert.equal(row.srfSubmission, "Returned");
    assert.equal(row.invoiceApproved, approved);
    assert.equal(row.mcsApproved, approved);
    assert.equal(row.invoiceStatus, approved ? "Approved" : "Draft");
    assert.equal(row.mcsDocStatus, approved ? "Approved" : null);
  }
});

for (const sorType of ["Direct SoR", "Samur SOR"]) test(`${sorType} approval requires a contract super admin`, async () => {
  const text = source("../routes/contracts.ts");
  const ast = ts.createSourceFile("contracts.ts", text, ts.ScriptTarget.Latest, true);
  const fn = ast.statements.find((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === "approveMcs")!;
  const row: any = { id: 1, srfSubmission: "Returned", mcsDocStatus: "Finalised", mcsClaimValue: "100", jobCompletionLines: [{ workerName: "Example", parentPosition: "Technician", itemCode: null, rateType: "Month", qty: 1, uom: "Pax", duration: 1, durationUnit: "Month", unitPrice: 100 }] };
  let writes = 0;
  let periods: { snapshot: { dirty?: boolean } | null }[] = [];
  const handler = evaluate(`${fn.getText(ast)}; approveMcs`, {
    loadSrf: async () => row, usesMcsStage: async () => true, sorTypeOf: async () => sorType,
    canAdministerContracts: (user: { role: string }) => ["super_admin", "dc_super_admin"].includes(user.role),
    claimTotal: () => 100, isMcsFinalised: () => true, MCS_APPROVED: "Approved",
    mcsSheets: {}, timesheetEntries: {}, contractsTable: {}, eq: () => ({}), and: () => ({}), sql: () => ({}),
    db: { select: () => ({ from: () => ({ where: async () => periods }) }), update: () => ({ set: (patch: object) => ({ where: () => ({ returning: async () => { writes++; return [{ ...row, ...patch }]; } }) }) }) },
    logActivity: async () => {}, labelOf: () => "Example", computeFields: (value: unknown) => value,
  }) as Function;
  for (const [role, expected] of [["user", 403], ["super_admin", 200], ["dc_super_admin", 200]] as const) {
    let code = 200;
    let result: { srfSubmission?: string } | undefined;
    await handler({ params: { id: "1" }, user: { role } }, { status: (status: number) => { code = status; return { json() {} }; }, json(value: typeof result) { result = value; } });
    assert.equal(code, expected);
    if (expected === 200) assert.equal(result?.srfSubmission, "Returned");
  }
  assert.equal(writes, 2);
  for (const snapshot of [null, { dirty: true }]) {
    periods = [{ snapshot }];
    let code = 200;
    await handler({ params: { id: "1" }, user: { role: "super_admin" } }, { status: (status: number) => { code = status; return { json() {} }; }, json() {} });
    assert.equal(code, 400);
  }
  assert.equal(writes, 2);
});

test("invoice import preserves the reviewed per-line amounts and total", async () => {
  const text = source("../routes/contracts.ts");
  const ast = ts.createSourceFile("contracts.ts", text, ts.ScriptTarget.Latest, true);
  const statement = ast.statements.find((item) => ts.isExpressionStatement(item) && ts.isCallExpression(item.expression) && (item.expression.arguments[0] as ts.StringLiteral)?.text === "/contracts/:id/invoice-import") as ts.ExpressionStatement;
  const call = statement.expression as ts.CallExpression;
  const line = { workerName: "Example", parentPosition: "Technician", itemCode: null, rateType: "Hourly", qty: 1, uom: "Pax", duration: 1.5, durationUnit: "Hours", unitPrice: 0.01 };
  const row: any = { id: 1, invoiceStatus: "Draft", invoiceDate: null, jobCompletionLines: [line, line] };
  let invoiceLines: any[] = [];
  const tx = {
    delete: () => ({ where: async () => {} }), insert: () => ({ values: async (values: any[]) => { invoiceLines = values; } }),
    update: () => ({ set: (patch: object) => ({ where: () => ({ returning: async () => [{ ...row, ...patch }] }) }) }),
  };
  const handler = evaluate(`const handler = ${call.arguments[1].getText(ast)}; handler`, {
    loadSrf: async () => row, jobCompletionState: async () => ({ approved: true, isSupportServices: false, label: "MCS" }),
    claimTotal: (lines: typeof line[]) => combineClaims([{ value: 0, lines, acceptedAt: "", acceptedByUserId: null, acceptedByName: null }]).value,
    withMcsInvoicePeriods,
    db: { transaction: (run: Function) => run(tx) }, contractsTable: {}, manpowerProposalsTable: {},
    eq: () => ({}), and: () => ({}), todayStr: () => "2026-10-13", logActivity: async () => {}, labelOf: () => "Example", computeFields: (value: unknown) => value,
  }) as Function;
  let imported: any;
  await handler({ params: { id: "1" } }, { json: (result: unknown) => { imported = result; } });
  assert.equal(imported.invoiceAmount, "0.04");
  assert.equal(invoiceLines[0].totalAmount, "0.02");
  assert.equal(invoiceLines[1].totalAmount, "0.02");
  const proposals = source("../routes/manpowerProposals.ts");
  const proposalsAst = ts.createSourceFile("proposals.ts", proposals, ts.ScriptTarget.Latest, true);
  const compute = proposalsAst.statements.find((item) => ts.isFunctionDeclaration(item) && item.name?.text === "computeProposal")!;
  const computeProposal = evaluate(`${compute.getText(proposalsAst)}; computeProposal`, {}) as Function;
  assert.equal(computeProposal(invoiceLines[0]).totalAmount, 0.02);
});

test("view-only Contract Management blocks MCS changes, including cost and signatures", () => {
  const guard = requireModule("contract_management");
  const user = { id: 1, role: "user", status: "approved", moduleAccess: ["contract_management"], moduleViewOnly: ["contract_management"] } as PublicUser;
  for (const path of ["/mcs", "/mcs/1/accept-claim", "/mcs/1/entries/2", "/mcs/1/cost/accept", "/mcs/1/sign"]) {
    let status = 0; let continued = false;
    guard({ user, method: "POST", path } as any, { status: (code: number) => { status = code; return { json() {} }; } } as any, () => { continued = true; });
    assert.equal(status, 403, path); assert.equal(continued, false, path);
  }
  let readable = false;
  guard({ user, method: "GET", path: "/mcs" } as any, {} as any, () => { readable = true; });
  assert.equal(readable, true);
});

test("approved Direct, Fixed and Samur SOR sheets refuse writes", async () => {
  const records = new Map([[1, { id: 1, sorType: "Direct SoR", parentContractId: null, mcsDocStatus: "Approved", mcsRevision: 0 }], [2, { id: 2, sorType: "Fixed SoR", parentContractId: null, mcsDocStatus: "Approved", mcsRevision: 1 }], [3, { id: 3, sorType: "Samur SOR", parentContractId: null, mcsDocStatus: "Approved", mcsRevision: 0 }]]);
  let writes = 0;
  const db = { select: () => ({ from: () => ({ where: async (condition: { value: number }) => [records.get(condition.value)] }) }), update: () => { writes++; throw new Error("Unexpected write"); } };
  const module = { exports: {} as { assertMcsEditable: (id: number) => Promise<void> } };
  const require = createRequire(import.meta.url);
  evaluate(source("./mcsStage.ts"), { module, exports: module.exports, require: (name: string) => name === "drizzle-orm" ? { eq: (column: unknown, value: number) => ({ column, value }) } : name === "@workspace/db" ? { db, contractsTable: { id: "id" }, mcsSheets: { id: "id" } } : require(name) });
  await assert.rejects(module.exports.assertMcsEditable(1), /approved and locked/);
  await assert.rejects(module.exports.assertMcsEditable(2), /approved and locked/);
  await assert.rejects(module.exports.assertMcsEditable(3), /approved and locked/);
  assert.equal(writes, 0);
});

test("route finalisation preserves other periods and resets approval", async () => {
  const text = source("../routes/timesheets.ts");
  const ast = ts.createSourceFile("timesheets.ts", text, ts.ScriptTarget.Latest, true);
  const statement = ast.statements.find((item) => ts.isExpressionStatement(item) && ts.isCallExpression(item.expression) && (item.expression.arguments[0] as ts.StringLiteral)?.text === "/mcs/:sheetId/accept-claim") as ts.ExpressionStatement;
  const call = statement.expression as ts.CallExpression;
  const contractsTable = { id: "contract-id" }, mcsSheets = { id: "sheet-id", contractId: "contract-id" };
  const contract: any = { id: 100, mcsDocStatus: "Draft", mcsApproved: false, mcsClaimValue: null };
  const sheets = new Map<number, any>([[10, { id: 10, contractId: 100, claimSnapshot: null }], [11, { id: 11, contractId: 100, claimSnapshot: null }]]);
  const db: any = {
    select: () => ({ from: (table: unknown) => ({ where: (condition: { column: string; value: number }) => {
      const rows = table === contractsTable ? [contract] : condition.column === "sheet-id" ? [sheets.get(condition.value)] : [...sheets.values()].map((sheet) => ({ snapshot: sheet.claimSnapshot }));
      return { then: (resolve: Function) => resolve(rows), for: async () => rows, orderBy: async () => rows };
    } }) }),
    update: (table: unknown) => ({ set: (patch: object) => ({ where: (condition: { value: number }) => {
      const row = table === contractsTable ? contract : sheets.get(condition.value);
      Object.assign(row, patch); return { returning: async () => [row] };
    } }) }),
    transaction: (run: Function) => run(db),
  };
  class LockedError extends Error {}
  const handler = evaluate(`const handler = ${call.arguments[1].getText(ast)}; handler`, {
    db, contractsTable, mcsSheets, parseClaim, combineClaims, usesMcsStage: async () => true, sorTypeOf: async () => "Direct SoR", SamurClaimError: class extends Error {},
    eq: (column: string, value: number) => ({ column, value }), MCS_FINALISED: "Finalised",
    McsLockedError: LockedError, handleMcsLocked: (error: unknown, res: any) => { if (!(error instanceof LockedError)) return false; res.status(423).json({ error: "locked" }); return true; },
  }) as Function;
  const line = (value: number) => ({ workerName: "Example", parentPosition: "Technician", rateType: "Month", qty: 1, uom: "Pax", duration: 1, durationUnit: "Month", unitPrice: value });
  for (const [sheetId, value] of [[10, 100], [11, 200], [10, 150]]) {
    let code = 200;
    await handler({ params: { sheetId: String(sheetId) }, body: { value, lines: [line(value)] }, user: { id: 1, firstName: "Example", lastName: "Reviewer" } }, { status: (status: number) => { code = status; return { json() {} }; }, json() {} });
    assert.equal(code, 200);
  }
  assert.equal(contract.mcsClaimValue, "350.00");
  assert.equal(contract.jobCompletionLines.length, 2);
  assert.equal(contract.mcsApproved, false);
  assert.equal(contract.mcsDocStatus, "Finalised");
  contract.mcsDocStatus = "Approved";
  let code = 200;
  await handler({ params: { sheetId: "10" }, body: { value: 999, lines: [line(999)] } }, { status: (status: number) => { code = status; return { json() {} }; }, json() {} });
  assert.equal(code, 423);
  assert.equal(contract.mcsClaimValue, "350.00");
});
