import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { closedContractIds } from "../lib/srfRules";

// Exercise the shared dashboard filter without loading the database or routes.
const source = readFileSync(new URL("./dashboard.ts", import.meta.url), "utf8");
const ast = ts.createSourceFile("dashboard.ts", source, ts.ScriptTarget.Latest, true);
const functions = ast.statements.filter(
  (item) => ts.isFunctionDeclaration(item) &&
    ["parseList", "filterRows"].includes(item.name?.text ?? ""),
);
type Row = {
  id: number;
  parentContractId: number | null;
  dateStart?: string | null;
  dateEnd?: string | null;
  cancelled?: boolean;
  section?: string;
  srfSubmission?: string;
};
const filterRows = runInNewContext(ts.transpileModule(
  functions.map((item) => item.getText(ast)).join("\n") + "\nfilterRows;",
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText, { closedContractIds }) as (
  rows: Row[], contractId?: string, sectionName?: string,
  fromDate?: string, toDate?: string, activeOnly?: string,
) => Row[];

const rows: Row[] = [
  { id: 1, parentContractId: null, dateStart: "2026-11-15" },
  { id: 2, parentContractId: 1, dateStart: "2026-10-31", dateEnd: "2026-11-15" },
  { id: 3, parentContractId: 1, dateStart: "2026-11-01", dateEnd: "2026-12-31" },
  { id: 4, parentContractId: 1, dateStart: "2026-11-30", dateEnd: null },
  { id: 5, parentContractId: 1, dateStart: "2026-12-01", dateEnd: "2026-12-15" },
  { id: 6, parentContractId: 1, dateStart: null, dateEnd: "2026-11-15" },
  { id: 7, parentContractId: 1, dateStart: "", dateEnd: "2026-11-15" },
  { id: 8, parentContractId: 1, dateStart: "2026-11-15", cancelled: true },
];
const ids = (result: Row[]) => Array.from(result, (r) => r.id);

test("date range includes both start-date boundaries regardless of end date", () => {
  assert.deepEqual(ids(filterRows(rows, "", "", "2026-11-01", "2026-11-30")), [3, 4]);
});

test("Date From alone filters by SRF start date", () => {
  assert.deepEqual(ids(filterRows(rows, "", "", "2026-11-01")), [3, 4, 5]);
});

test("Date To alone filters by SRF start date and excludes missing starts", () => {
  assert.deepEqual(ids(filterRows(rows, "", "", "", "2026-11-30")), [2, 3, 4]);
});

test("clearing date bounds includes undated SRFs", () => {
  assert.deepEqual(ids(filterRows(rows)), [2, 3, 4, 5, 6, 7]);
});

test("start-date range still respects contract and section selections", () => {
  const scoped = [
    { id: 9, parentContractId: 1, section: "A", dateStart: "2026-11-15" },
    { id: 10, parentContractId: 1, section: "B", dateStart: "2026-11-15" },
    { id: 11, parentContractId: 12, section: "A", dateStart: "2026-11-15" },
  ];
  assert.deepEqual(ids(filterRows(scoped, "1", "A", "2026-11-15", "2026-11-15")), [9]);
});

test("active-only checks all SRFs under the contract before narrowing to one section", () => {
  const families = [
    { id: 1, parentContractId: null },
    { id: 2, parentContractId: 1, section: "A", srfSubmission: "Complete" },
    { id: 3, parentContractId: 1, section: "B" },
    { id: 4, parentContractId: null },
    { id: 5, parentContractId: 4, section: "A", srfSubmission: "Complete" },
  ];
  assert.deepEqual(ids(filterRows(families, "", "A", "", "", "true")), [2]);
});
