import { test } from "node:test";
import assert from "node:assert/strict";
import { mcsCompletionDate, mcsPlottedDates } from "./mcsCompletionDate";

const sheet = { id: 1, month: 10, year: 2026, dateFrom: "2026-10-01", dateTo: "2026-10-31" };
const entry = (fields: Record<string, unknown>, mcsSheetId = 1) => ({ mcsSheetId, workerName: "Worker", ...fields });

test("completion uses the last plotted work day, excluding blank and zero trailing dates", () => {
  assert.equal(mcsCompletionDate([sheet], [entry({ day3Normal: "8.00", day7Ot: "2.00", day28Normal: "0", day31Ot: null })]), "2026-10-07");
});

test("completion considers all workers and all date ranges, independent of their order", () => {
  const later = { ...sheet, id: 2, dateFrom: "2026-10-15", dateTo: "2026-10-21" };
  assert.equal(mcsCompletionDate([later, sheet], [entry({ day6Ph: "1.50" }, 2), entry({ day31Normal: 8 }), entry({ day7SunPh: 1 }, 2)]), "2026-10-31");
});

test("custom ranges cross months and years using relative day slots", () => {
  assert.equal(mcsCompletionDate([{ ...sheet, dateFrom: "2026-12-25", dateTo: "2027-01-10" }], [entry({ day10Normal: 8 })]), "2027-01-03");
});

test("calendar-month sheets respect leap years and ignore slots outside the plotted range", () => {
  assert.equal(mcsCompletionDate([{ id: 1, month: 2, year: 2028 }], [entry({ day29Normal: 8, day30Normal: 8, day31Normal: 8 })]), "2028-02-29");
  assert.equal(mcsCompletionDate([{ ...sheet, dateTo: "2026-10-07" }], [entry({ day3Ot: 2, day8Normal: 8 })]), "2026-10-03");
});

test("blank ranges, unplotted text, unnamed rows and foreign sheet IDs do not create completion dates", () => {
  assert.equal(mcsCompletionDate([sheet], [entry({ samurDayValues: { 31: "8" }, day31Normal: "0" }), entry({ workerName: "", day31Normal: 8 }), entry({ day31Ot: 8 }, 9)]), null);
  assert.equal(mcsCompletionDate([], []), null);
  assert.equal(mcsCompletionDate([{ ...sheet, dateFrom: "2026-02-30" }], [entry({ day1Normal: 8 })]), null);
});

// Exercise the read endpoint as well: its sheet/entry queries must stay on
// the requested SRF even when a different SRF has later plotted work.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
const routeSource = readFileSync("artifacts/api-server/src/routes/timesheets.ts", "utf8");
const routeAst = ts.createSourceFile("timesheets.ts", routeSource, ts.ScriptTarget.Latest, true);
const routeCall = (routeAst.statements.find((node) => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === "get" && (node.expression.arguments[0] as ts.StringLiteral)?.text === "/mcs/completion-date") as ts.ExpressionStatement).expression as ts.CallExpression;
const handlerCode = ts.transpileModule(`const handler = ${routeCall.arguments[1].getText(routeAst)}; handler`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

async function endpoint(contractId: unknown) {
  const mcsSheets = { id: "id", month: "month", year: "year", dateFrom: "dateFrom", dateTo: "dateTo", contractId: "contractId" };
  const timesheetEntries = { mcsSheetId: "mcsSheetId" };
  const sheets = [{ ...sheet, contractId: 7 }, { ...sheet, id: 2, contractId: 8, year: 2099, dateFrom: "2099-10-01", dateTo: "2099-10-31" }];
  const entries = [entry({ day12Normal: 8 }), entry({ day31Normal: 8 }, 2)];
  let queries = 0;
  const handler = runInNewContext(handlerCode, {
    mcsSheets, timesheetEntries, mcsPlottedDates,
    eq: (field: string, value: unknown) => ({ field, values: [value] }),
    inArray: (field: string, values: unknown[]) => ({ field, values }),
    db: { select: () => ({ from: (table: unknown) => ({ where: async (filter: { field: string; values: unknown[] }) => {
      queries++;
      const data = table === mcsSheets ? sheets : entries;
      return data.filter((row) => filter.values.includes((row as Record<string, unknown>)[filter.field]));
    } }) }) },
  }) as Function;
  let status = 200, body: any;
  const response = { status: (code: number) => { status = code; return response; }, json: (data: unknown) => { body = data; return response; } };
  await handler({ query: { contractId } }, response);
  return { status, body, queries };
}

test("completion endpoint scopes plotted work to the requested SRF", async () => {
  const response = await endpoint("7");
  assert.equal(response.status, 200);
  assert.equal(response.body.date, "2026-10-12");
  assert.equal(response.body.startDate, "2026-10-12");
  assert.equal(response.queries, 2);
});

test("completion endpoint handles missing MCS pages and rejects invalid SRF IDs", async () => {
  const response = await endpoint("9");
  assert.equal(response.body.date, null);
  assert.equal(response.queries, 1);
  for (const value of [undefined, "abc", "0", "-1", "1.5"]) {
    const invalid = await endpoint(value);
    assert.equal(invalid.status, 400);
    assert.equal(invalid.queries, 0);
  }
});


test("JCT dates span the first and last actual work across unordered ranges", () => {
  const later = { ...sheet, id: 2, dateFrom: "2026-11-10", dateTo: "2026-11-20" };
  assert.deepEqual(mcsPlottedDates([later, sheet], [
    entry({ day6Ph: 2 }, 2), entry({ day3Normal: 8, day1Normal: 0 }),
  ]), { startDate: "2026-10-03", date: "2026-11-15" });
  assert.deepEqual(mcsPlottedDates([sheet], [entry({ day1Normal: 0 })]), { startDate: null, date: null });
  assert.deepEqual(mcsPlottedDates([{ ...sheet, dateFrom: "2026-12-25", dateTo: "2027-01-10" }], [entry({ day2Normal: 8, day10Ph: 2 })]), { startDate: "2026-12-26", date: "2027-01-03" });
});
