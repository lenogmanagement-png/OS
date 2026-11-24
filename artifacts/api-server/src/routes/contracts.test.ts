import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { hasStarted, isAwaitingSc, isJobCompleted, isWithinJobPeriod } from "../lib/srfRules";

// Exercise the actual Contract Record rollup with in-memory query results.
// No database connection or route dependencies are loaded.
const source = readFileSync("artifacts/api-server/src/routes/contracts.ts", "utf8");
const ast = ts.createSourceFile("contracts.ts", source, ts.ScriptTarget.Latest, true);
const statement = ast.statements.find((item) =>
  ts.isExpressionStatement(item) &&
  ts.isCallExpression(item.expression) &&
  ts.isPropertyAccessExpression(item.expression.expression) &&
  item.expression.expression.name.text === "get" &&
  (item.expression.arguments[0] as ts.StringLiteral)?.text === "/contracts",
) as ts.ExpressionStatement;
const call = statement.expression as ts.CallExpression;
const handlerSource = ts.transpileModule(
  `const handler = ${call.arguments[1].getText(ast)}; handler`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;

type Srf = {
  srfSubmission?: string | null;
  scSubmissionDate?: string | null;
  dateStart?: string | null;
  dateEnd?: string | null;
  jobCompleted?: string | null;
  cancelled?: boolean;
  invoiceAmount?: number;
  profit?: number;
  supportServicesFinancials?: { managementFee: number; totalCost: number; profit: number };
};

async function rollup(srfs: Srf[]) {
  const results = [
    [{ count: srfs.length }],
    [{ id: 1, parentContractId: null }],
    srfs.map((srf, index) => ({ id: index + 2, parentContractId: 1, ...srf })),
  ];
  const handler = runInNewContext(handlerSource, {
    db: {
      select: () => ({
        from: () => ({
          where: () => {
            const rows = results.shift();
            return Object.assign(Promise.resolve(rows), { orderBy: async () => rows });
          },
        }),
      }),
    },
    contractsTable: {},
    ListContractsQueryParams: { safeParse: () => ({ success: true, data: {} }) },
    ListContractsResponse: { parse: (value: unknown) => value },
    sql: () => ({}), isNotNull: () => ({}), inArray: () => ({}),
    and: () => ({}), desc: () => ({}),
    computeFields: (row: unknown) => row,
    computeRows: async (rows: unknown[]) => rows,
    isPaid: () => false,
    isAwaitingSc, isJobCompleted, hasStarted, isWithinJobPeriod,
  }) as Function;
  let response: any;
  await handler({ query: {} }, { json: (value: unknown) => { response = value; } });
  return response[0];
}

const currentWindow = { dateStart: "2000-01-01", dateEnd: "2999-12-31" };

test("contract totals count only completed submissions waiting on an SC", async () => {
  const result = await rollup([
    { srfSubmission: "Complete" },
    { srfSubmission: "Complete", scSubmissionDate: "2026-10-01" },
    { srfSubmission: "Returned", invoiceAmount: 5000 },
    { srfSubmission: "Invoiced", invoiceAmount: 1000 },
    { srfSubmission: "Complete", cancelled: true },
  ]);
  assert.equal(result.srfPendingToSc, 1);
});

test("completed submission is closed, never ongoing, even inside its job window", async () => {
  const result = await rollup([{ ...currentWindow, srfSubmission: "Complete", jobCompleted: "No" }]);
  assert.equal(result.srfReceived, 1);
  assert.equal(result.srfClosed, 1);
  assert.equal(result.srfOngoing, 0);
  assert.equal(result.srfPendingToClose, 0);
  assert.equal(result.allSrfsClosed, true);
});

test("completed submission with blank dates is not ongoing", async () => {
  const result = await rollup([{ srfSubmission: "Complete" }]);
  assert.equal(result.srfClosed, 1);
  assert.equal(result.srfOngoing, 0);
});

test("ongoing counts only open, non-cancelled SRFs within their job window", async () => {
  const result = await rollup([
    { ...currentWindow, srfSubmission: "Pending" },
    { ...currentWindow, srfSubmission: "Complete" },
    { ...currentWindow, srfSubmission: "Pending", cancelled: true },
    { dateStart: "2999-01-01", dateEnd: "2999-12-31" },
    { dateStart: "2000-01-01", dateEnd: "2000-12-31" },
    { srfSubmission: null },
  ]);
  assert.equal(result.srfReceived, 5);
  assert.equal(result.srfClosed, 1);
  assert.equal(result.srfOngoing, 2);
  assert.equal(result.srfYetToStart, 1);
  assert.equal(result.allSrfsClosed, false);
});


test("Support Services parent margin uses total profit over total cost plus profit and preserves invoice totals", async () => {
  const result = await rollup([
    { invoiceAmount: 10000, profit: 1000, supportServicesFinancials: { managementFee: 1000, totalCost: 9000, profit: 1000 } },
    { invoiceAmount: 6000, profit: 500, supportServicesFinancials: { managementFee: 500, totalCost: 5500, profit: 500 } },
  ]);
  assert.equal(result.invoiceAmount, 16000);
  assert.equal(result.profit, 1500);
  assert.equal(result.margin, 1500 / 16000);
});
