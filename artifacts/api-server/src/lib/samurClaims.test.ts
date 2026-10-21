import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { buildSamurClaim, samurHours, samurDaysFromEntry, samurOvertimeHours, isSamurHourType, samurRateUnit, type SamurRateItem } from "@workspace/db/samur-claims";
import { hoursForDay } from "./timesheetHours";
import { claimTotal, parseClaim, combineClaims } from "@workspace/db/mcs-claims";

const period = { month: 10, year: 2026 };
const worker = { workerName: "Worker", position: "Technician", sorItemId: null, days: {
  1: { normal: 8, ot: 1.5, workingDay: 1 }, 3: { normal: 6 }, 4: { sunPh: 3 },
} };
const item: SamurRateItem = { id: 1, itemDescription: "Technician", lines: [
  { id: 1, label: "Standard", rate: 10, mcsHourType: "normal" },
  { id: 2, label: "Extra", rate: 20, mcsHourType: "ot" },
  { id: 3, label: "Holiday", rate: 30, mcsHourType: "sun_ph" },
  { id: 4, label: "Allowance", rate: 0.01, mcsHourType: "total" },
] };
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const evaluate = (text: string, context: Record<string, unknown>) => runInNewContext(ts.transpileModule(text, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, context);

test("Samur uses explicit hourly sources, fractional hours and per-line invoice rounding", () => {
  assert.deepEqual(samurHours(worker.days, period), { normal: 14, ot: 1.5, sun_ph: 3, ph: 0, total: 18.5 });
  const lines = buildSamurClaim([worker], [item], period);
  assert.deepEqual(lines.map((line) => line.duration), [14, 1.5, 3, 18.5]);
  assert.ok(lines.every((line) => line.durationUnit === "Hours" && line.qty === 1));
  assert.equal(claimTotal(lines), 260.19);
  assert.equal(parseClaim({ value: 260.19, lines }).value, 260.19);
  assert.equal(samurHours({ 1: { workingDay: 1 } } as any, period).normal, 0);
});

test("monthly source assigns exactly one per named pax without adding manhours", () => {
  const monthly = { id: 8, label: "Monthly", rate: "5000.50", mcsHourType: "monthly" };
  const rates = { ...item, lines: [...item.lines, monthly] };
  const second = { ...worker, workerName: "Second Worker", days: {} };
  const lines = buildSamurClaim([worker, second, { ...worker, workerName: "" }], [rates], period);
  const monthlyLines = lines.filter((line) => line.rateType === "Monthly");
  assert.equal(monthlyLines.length, 2);
  assert.ok(monthlyLines.every((line) => line.duration === 1 && line.qty === 1 && line.durationUnit === "Month"));
  assert.equal(claimTotal(monthlyLines), 10001);
  assert.equal(claimTotal(lines), 10261.19);
  assert.equal(samurHours(second.days, period).total, 0);
  assert.equal(parseClaim({ value: claimTotal(lines), lines }).lines.filter((line) => line.durationUnit === "Month").length, 2);
  const partial = buildSamurClaim([second], [rates], { ...period, dateFrom: "2026-10-01", dateTo: "2026-10-03" });
  assert.equal(partial.find((line) => line.rateType === "Monthly")?.duration, 1);
  assert.throws(() => buildSamurClaim([worker], [{ ...item, lines: [{ ...monthly, rate: null }] }], period), /monthly rate/);
});

test("Sunday and PH hours bill separate registered rates and All Hours includes each once", () => {
  const phWorker = { ...worker, days: { ...worker.days, 5: { ph: 4.25 } } };
  const rates = { ...item, lines: [...item.lines.slice(0, 3), { id: 5, label: "Public Holiday", rate: 40, mcsHourType: "ph" }, item.lines[3]] };
  const lines = buildSamurClaim([phWorker], [rates], period);
  assert.deepEqual(lines.map((line) => line.duration), [14, 1.5, 3, 4.25, 22.75]);
  assert.equal(claimTotal(lines), 430.23);
  assert.deepEqual(samurHours(phWorker.days, period), { normal: 14, ot: 1.5, sun_ph: 3, ph: 4.25, total: 22.75 });
  assert.equal(samurDaysFromEntry({ day5Ph: "4.25" })[5].ph, 4.25);
  assert.throws(() => samurHours({ 1: { ph: -1 } }, period), /non-negative/);
});

test("imported holiday hours are placed in PH; Sunday hours remain in Sunday", () => {
  assert.deepEqual(samurOvertimeHours("4.25", true), { sunPh: null, ph: 4.25 });
  assert.deepEqual(samurOvertimeHours(3, false), { sunPh: 3, ph: null });
  const configuredHoliday = hoursForDay("08:00", "17:00", new Date(2026, 9, 1), ["2026-10-01"]);
  assert.equal(configuredHoliday.isPublicHoliday, true);
  assert.deepEqual(samurOvertimeHours(configuredHoliday.sunPh, configuredHoliday.isPublicHoliday), { sunPh: null, ph: 8 });
  const sunday = hoursForDay("08:00", "17:00", new Date(2026, 9, 4), []);
  assert.deepEqual(samurOvertimeHours(sunday.sunPh, sunday.isPublicHoliday), { sunPh: 8, ph: null });
  const holidaySunday = hoursForDay("08:00", "17:00", new Date(2026, 9, 4), ["2026-10-04"]);
  assert.deepEqual(samurOvertimeHours(holidaySunday.sunPh, holidaySunday.isPublicHoliday), { sunPh: null, ph: 8 });
});

test("Samur only bills displayed days, including custom periods across years", () => {
  assert.equal(samurHours({ 1: { normal: 8 }, 3: { normal: 99 } }, { ...period, dateFrom: "2026-12-31", dateTo: "2027-01-01" }).normal, 8);
  assert.equal(samurHours({ 28: { normal: 8 }, 29: { normal: 99 } }, { month: 2, year: 2027 }).normal, 8);
  assert.equal(samurDaysFromEntry({ day1Normal: "8", day1Ot: "1.25" })[1].normal, 8);
  assert.throws(() => samurHours({}, { ...period, dateFrom: "2026-10-05", dateTo: "2026-10-01" }), /period is invalid/);
});

test("Samur validates assigned sources, hours and rates without requiring an assignment", () => {
  const unassigned = buildSamurClaim([worker], [{ ...item, lines: [{ ...item.lines[0], mcsHourType: null }] }], period);
  assert.equal(unassigned[0].duration, 0);
  assert.equal(unassigned[0].unitPrice, 10);
  assert.equal(claimTotal(unassigned), 0);
  assert.throws(() => buildSamurClaim([worker], [{ ...item, lines: [{ ...item.lines[0], mcsHourType: "invalid" }] }], period), /source.*invalid/);
  assert.throws(() => buildSamurClaim([worker], [{ ...item, lines: [{ ...item.lines[0], rate: null }] }], period), /Enter an hourly rate/);
  assert.throws(() => buildSamurClaim([worker], [{ ...item, lines: [{ ...item.lines[0], rate: -1 }] }], period), /non-negative/);
  assert.throws(() => samurHours({ 1: { normal: -1 } }, period), /non-negative/);
  assert.throws(() => samurHours({ 1: { ot: Infinity } }, period), /non-negative/);
  assert.throws(() => buildSamurClaim([], [item], period), /named worker/);
  assert.throws(() => buildSamurClaim([worker], [], period), /Register Samur/);
  const lines = buildSamurClaim([{ ...worker, position: "Other", sorItemId: 1 }], [item], period);
  assert.equal(lines[0].parentPosition, "Technician");
});

test("unassigned rates retain their prices, bill zero hours and do not block mapped rates", () => {
  const rates = { ...item, lines: [...item.lines,
    { id: 5, label: "Unassigned", rate: 50, mcsHourType: null },
    { id: 6, label: "Blank assignment", rate: 75, mcsHourType: "" },
    { id: 7, label: "Incomplete unassigned rate", rate: null, mcsHourType: null },
  ] };
  const before = JSON.stringify(rates);
  const lines = buildSamurClaim([worker], [rates], period);
  assert.deepEqual(lines.slice(-3).map((line) => line.duration), [0, 0, 0]);
  assert.deepEqual(lines.slice(-3).map((line) => line.unitPrice), [50, 75, 0]);
  assert.equal(claimTotal(lines), 260.19);
  assert.equal(JSON.stringify(rates), before);
  const allUnassigned = buildSamurClaim([worker], [{ ...rates, lines: rates.lines.map((line) => ({ ...line, mcsHourType: null })) }], period);
  assert.equal(parseClaim({ value: 0, lines: allUnassigned }).value, 0);
});

const editorSource = source("../../../data-app/src/components/mcs-editor.tsx");
const editorAst = ts.createSourceFile("mcs-editor.tsx", editorSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const helpers = editorAst.statements.filter((statement) => ts.isFunctionDeclaration(statement) && [
  "apiToRow", "rowToApiBody", "periodDateFor", "computeWorkingDay", "dayKey", "matchSorId", "resolveSor", "num", "sumWorker",
].includes(statement.name?.text ?? "")).map((statement) => statement.getText(editorAst)).join("\n");
const editorContext = {
  round2: (value: number) => Math.round(value * 100) / 100,
  fullDayNormalHours: (day: number) => day === 6 ? 6 : 8,
};

test("Samur reload and save keep normal hours; original Direct daily/monthly conversion remains", () => {
  const functions = evaluate(`${helpers}; ({apiToRow, rowToApiBody})`, editorContext) as { apiToRow: Function; rowToApiBody: Function };
  const entry = { id: 1, workerName: "Worker", position: "Technician", day1Normal: "8", day3Normal: "6", day1Ot: "1.5", day4SunPh: "3", day5Ph: "4.25" };
  const samur = functions.apiToRow(entry, 10, 2026, null, true, true);
  assert.equal(samur.days[1].normal, 8); assert.equal(samur.days[1].workingDay, null);
  assert.equal(samur.days[3].normal, 6); assert.equal(samur.days[3].workingDay, null);
  assert.equal(functions.rowToApiBody(samur, 10, 2026).day1Normal, 8);
  assert.equal(functions.rowToApiBody(samur, 10, 2026).day4SunPh, 3);
  assert.equal(functions.rowToApiBody(samur, 10, 2026).day5Ph, 4.25);
  samur.days[5].ph = null;
  assert.equal(functions.rowToApiBody(samur, 10, 2026).day5Ph, null);
  const direct = functions.apiToRow(entry, 10, 2026, null, false);
  assert.equal(direct.days[1].workingDay, 1); assert.equal(direct.days[1].normal, null);
  assert.equal(direct.days[3].normal, 6);
  assert.equal(direct.days[5], undefined);
  assert.equal(Object.hasOwn(functions.rowToApiBody(direct, 10, 2026), "day5Ph"), false);
  const monthlyDirect = functions.apiToRow(entry, 10, 2026, null, true);
  assert.equal(monthlyDirect.days[3].workingDay, 1);
});

test("Samur top-row text survives save and reload without changing billable hours or cost totals", () => {
  const functions = evaluate(`${helpers}; ({apiToRow, rowToApiBody, sumWorker})`, editorContext) as { apiToRow: Function; rowToApiBody: Function; sumWorker: Function };
  const entry = { workerName: "Worker", position: "Technician", day1Normal: "8", day1Ot: "1.5", day4SunPh: "3", day5Ph: "4.25" };
  const original = functions.apiToRow(entry, 10, 2026, null, false, true);
  const values = { 1: "001", 2: "-2.12345", 3: "0", 4: "12345678901234567890", 5: "", 6: "1.5" };
  const edited = { ...original, samurDayValues: values };
  const body = functions.rowToApiBody(edited, 10, 2026);
  assert.deepEqual(body.samurDayValues, values);
  const reloaded = functions.apiToRow(body, 10, 2026, null, false, true);
  assert.deepEqual(reloaded.samurDayValues, values);
  assert.deepEqual(functions.sumWorker(reloaded), functions.sumWorker(original));
  assert.deepEqual(buildSamurClaim([reloaded], [item], period), buildSamurClaim([original], [item], period));
  assert.deepEqual(samurDaysFromEntry(body), samurDaysFromEntry(entry));
  // Clearing the top row saves the empty value without erasing normal hours.
  reloaded.samurDayValues[1] = "";
  const cleared = functions.rowToApiBody(reloaded, 10, 2026);
  assert.equal(cleared.samurDayValues[1], "");
  assert.equal(cleared.day1Normal, 8);
  const direct = functions.apiToRow({ ...entry, samurDayValues: values }, 10, 2026);
  assert.equal(Object.hasOwn(functions.rowToApiBody(direct, 10, 2026), "samurDayValues"), false);
});

test("Samur top-row edits preserve hours and keep the user's text exactly", () => {
  let update: ts.Node | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(editorAst) === "updateSamurDayValue") update = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(editorAst);
  assert.ok(update);
  let workers = [worker];
  const change = evaluate(`const change = ${update!.getText(editorAst)}; change`, {
    setWorkers: (callback: Function) => { workers = callback(workers); },
  }) as Function;
  change(0, 1, "-0.12345");
  change(0, 2, "002");
  assert.equal((workers[0] as any).samurDayValues[1], "-0.12345");
  assert.equal((workers[0] as any).samurDayValues[2], "002");
  assert.deepEqual(workers[0].days, worker.days);
  change(0, 1, "");
  assert.equal((workers[0] as any).samurDayValues[1], "");
});

test("entry create and update persist display-only day values independently of hours", async () => {
  const text = source("../routes/timesheets.ts");
  const ast = ts.createSourceFile("timesheets.ts", text, ts.ScriptTarget.Latest, true);
  const functions = ast.statements.filter((node) => ts.isFunctionDeclaration(node) && ["toIntOrNull", "buildDayFields", "buildSamurDayValues"].includes(node.name?.text ?? "")).map((node) => node.getText(ast)).join("\n");
  let saved: any;
  const db = {
    insert: () => ({ values: (value: unknown) => ({ returning: async () => { saved = value; return [saved]; } }) }),
    update: () => ({ set: (value: unknown) => ({ where: () => ({ returning: async () => { saved = { ...saved, ...value as object }; return [saved]; } }) }) }),
  };
  const handler = (method: string, path: string) => {
    const statement = ast.statements.find((node) => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && node.expression.expression.getText(ast) === `router.${method}` && (node.expression.arguments[0] as ts.StringLiteral)?.text === path) as ts.ExpressionStatement;
    const call = statement.expression as ts.CallExpression;
    return evaluate(`${functions}; const handler = ${call.arguments[1].getText(ast)}; handler`, {
      db, timesheetEntries: {}, assertSheetEditable: async () => {}, recomputeMcsHasOt: async () => {},
      eq: () => ({}), and: () => ({}), handleMcsLocked: () => false,
    }) as Function;
  };
  let status = 200;
  const res: any = { status: (code: number) => { status = code; return res; }, json: (body: unknown) => body };
  const req = { params: { sheetId: "10", entryId: "1" }, body: { workerName: "Worker", ...period, day1Normal: 8, samurDayValues: { 1: "001", 2: "-2.12345", 3: 0, 32: "ignore", day1Normal: "999" } } };
  await handler("post", "/mcs/:sheetId/entries")(req, res);
  assert.equal(status, 201);
  assert.equal(JSON.stringify(saved.samurDayValues), JSON.stringify({ 1: "001", 2: "-2.12345", 3: "0" }));
  assert.equal(saved.day1Normal, "8");
  await handler("put", "/mcs/:sheetId/entries/:entryId")({ ...req, body: { ...req.body, samurDayValues: { 1: "" } } }, res);
  assert.equal(saved.samurDayValues[1], "");
  assert.equal(saved.day1Normal, "8");
});

test("Samur claim follows plotted hours while Direct keeps manual quantities", () => {
  let callback: ts.Node | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(editorAst) === "claimRows" && node.initializer && ts.isCallExpression(node.initializer)) callback = node.initializer.arguments[0];
    ts.forEachChild(node, visit);
  };
  visit(editorAst);
  assert.ok(callback);
  const context = { ...editorContext, workers: [worker], sorRows: [], directSorItems: [item], positionOptions: [item],
    mcsLocked: false, sheetClaimSnapshot: null, isDirectSor: true, isMonthlyManpower: false, monthlyClaimOnly: false,
    claimOverrideKey: (_worker: unknown, _idx: number, rate: string) => `entry:1:${rate}`,
    samurPreview: { rows: [{ worker, idx: 0, lines: buildSamurClaim([worker], [item], period) }] },
  };
  const compute = (isSamurSor: boolean, claimOverrides: Record<string, number>) => evaluate(`${helpers}; const compute = ${callback!.getText(editorAst)}; compute()`, { ...context, isSamurSor, claimOverrides }) as any[];
  assert.equal(compute(true, { "entry:1:direct:1": 999 })[0].visibleSubRows[0].count, 14);
  assert.equal(compute(false, {})[0].visibleSubRows[0].count, 1);
  assert.equal(compute(false, { "entry:1:direct:1": 2 })[0].visibleSubRows[0].count, 2);
  context.samurPreview.rows[0].lines.push(...buildSamurClaim([worker], [{ ...item, lines: [
    { id: 8, label: "Monthly", rate: 5000, mcsHourType: "monthly" },
  ] }], period));
  const monthly = compute(true, { "samur:0:4": 99 })[0].visibleSubRows.at(-1);
  assert.equal(monthly.count, 1);
  assert.equal(monthly.value, 5000);
  assert.equal(monthly.durationUnit, "Month");
});

test("Samur finalisation derives saved hours and rates, rejects stale totals and ignores supplied overrides", async () => {
  const text = source("../routes/timesheets.ts");
  const ast = ts.createSourceFile("timesheets.ts", text, ts.ScriptTarget.Latest, true);
  const statement = ast.statements.find((node) => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && (node.expression.arguments[0] as ts.StringLiteral)?.text === "/mcs/:sheetId/accept-claim") as ts.ExpressionStatement;
  const call = statement.expression as ts.CallExpression;
  const contractsTable = { id: "contract" }, mcsSheets = { id: "sheet", contractId: "contract" }, timesheetEntries = {}, directSorItemsTable = {}, directSorLinesTable = {};
  const contract: any = { id: 100, parentContractId: 99, mcsDocStatus: "Draft" };
  const sheet: any = { id: 10, contractId: 100, ...period, claimSnapshot: null };
  const entries = [{ id: 7, workerName: "Saved Worker", position: "Technician", sorItemId: 1, day1Normal: "8", day2Ph: "2" }];
  const registeredRates = [{ ...item.lines[0], directSorItemId: 1 }, { id: 5, directSorItemId: 1, label: "Public Holiday", rate: "40", mcsHourType: "ph" }, { id: 6, directSorItemId: 1, label: "Unassigned", rate: "50", mcsHourType: null }];
  const otherLine = { workerName: "Earlier Worker", parentPosition: "Technician", itemCode: null, rateType: "Standard", qty: 1, uom: "Pax", duration: 2, durationUnit: "Hours", unitPrice: 10 };
  const db: any = {
    select: () => ({ from: (table: unknown) => ({ where: (condition: any) => {
      const rows = table === contractsTable ? [contract] : table === timesheetEntries ? entries : table === directSorItemsTable ? [item] : table === directSorLinesTable ? registeredRates : condition.column === "sheet" ? [sheet] : [{ snapshot: sheet.claimSnapshot }, { snapshot: { lines: [otherLine] } }];
      return { then: (resolve: Function) => resolve(rows), for: async () => rows, orderBy: async () => rows };
    } }) }),
    update: (table: unknown) => ({ set: (patch: object) => ({ where: () => { const row = table === contractsTable ? contract : sheet; Object.assign(row, patch); return { returning: async () => [row] }; } }) }),
    transaction: (run: Function) => run(db),
  };
  class SamurClaimError extends Error {}
  const handler = evaluate(`const handler = ${call.arguments[1].getText(ast)}; handler`, {
    db, contractsTable, mcsSheets, timesheetEntries, directSorItemsTable, directSorLinesTable,
    parseClaim, combineClaims, claimTotal, buildSamurClaim, samurDaysFromEntry,
    usesMcsStage: async () => true, sorTypeOf: async () => "Samur SOR", SamurClaimError,
    eq: (column: string, value: number) => ({ column, value }), inArray: () => ({}),
    MCS_FINALISED: "Finalised", McsLockedError: class extends Error {}, handleMcsLocked: () => false,
  }) as Function;
  const finalise = async (value: number) => {
    let status = 200;
    await handler({ params: { sheetId: "10" }, body: { value, lines: [{ ...otherLine, workerName: "Altered Worker", duration: 1, unitPrice: value }], claimOverrides: { "entry:7:direct:1": 999 } } }, { status: (code: number) => { status = code; return { json() {} }; }, json() {} });
    return status;
  };
  assert.equal(await finalise(999), 400);
  assert.equal(sheet.claimSnapshot, null);
  assert.equal(await finalise(160), 200);
  assert.equal(sheet.claimSnapshot.lines[0].workerName, "Saved Worker");
  assert.equal(sheet.claimSnapshot.lines[0].duration, 8);
  assert.equal(sheet.claimSnapshot.lines[0].unitPrice, 10);
  assert.equal(sheet.claimSnapshot.lines[1].duration, 2);
  assert.equal(sheet.claimSnapshot.lines[1].unitPrice, 40);
  assert.equal(sheet.claimSnapshot.lines[2].duration, 0);
  assert.equal(sheet.claimSnapshot.lines[2].unitPrice, 50);
  assert.deepEqual(Object.keys(sheet.claimOverrides), []);
  assert.equal(contract.mcsClaimValue, "180.00");
  assert.equal(contract.mcsDocStatus, "Finalised");
  registeredRates.push({ id: 7, directSorItemId: 1, label: "Monthly", rate: "5000", mcsHourType: "monthly" });
  assert.equal(await finalise(160), 400);
  assert.equal(await finalise(5160), 200);
  const monthly = sheet.claimSnapshot.lines.find((line: any) => line.rateType === "Monthly");
  assert.equal(monthly.duration, 1);
  assert.equal(monthly.durationUnit, "Month");
  assert.equal(monthly.unitPrice, 5000);
  assert.equal(contract.mcsClaimValue, "5180.00");
});

test("rate registration saves Samur sources and derives hourly or monthly units while preserving Direct units", async () => {
  const text = source("../routes/directSor.ts");
  const ast = ts.createSourceFile("directSor.ts", text, ts.ScriptTarget.Latest, true);
  const functions = ast.statements.filter((node) => ts.isFunctionDeclaration(node)).map((node) => node.getText(ast)).join("\n");
  const handlerSource = (path: string) => {
    const statement = ast.statements.find((node) => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && (node.expression.arguments[0] as ts.StringLiteral)?.text === path) as ts.ExpressionStatement;
    return (statement.expression as ts.CallExpression).arguments[2].getText(ast);
  };
  const contractsTable = {}, directSorItemsTable = {}, directSorLinesTable = {};
  let sorType = "Samur SOR", saved: any = { id: 9, directSorItemId: 1, label: "Standard", rate: "10", unit: "Hours", mcsHourType: "normal", sortOrder: 0 };
  const db = {
    select: () => ({ from: (table: unknown) => ({ where: async () => table === contractsTable ? [{ sorType }] : table === directSorItemsTable ? [{ id: 1, contractId: 100 }] : [saved] }) }),
    insert: () => ({ values: (value: object) => ({ returning: async () => { saved = { id: 9, ...value }; return [saved]; } }) }),
    update: () => ({ set: (value: object) => ({ where: () => ({ returning: async () => { saved = { ...saved, ...value }; return [saved]; } }) }) }),
  };
  const context = { db, contractsTable, directSorItemsTable, directSorLinesTable, isSamurHourType, samurRateUnit, eq: () => ({}) };
  const post = evaluate(`${functions}; const handler=${handlerSource("/direct-sor/:id/lines")}; handler`, { ...context }) as Function;
  const patch = evaluate(`${functions}; const handler=${handlerSource("/direct-sor-lines/:id")}; handler`, { ...context }) as Function;
  const invoke = async (handler: Function, body: object) => {
    let code = 200, result: any;
    const res = { status: (value: number) => { code = value; return res; }, json: (value: unknown) => { result = value; } };
    await handler({ params: { id: "1" }, body }, res);
    return { code, result };
  };
  const unassigned = await invoke(post, { label: "Standard", rate: 10, unit: "Day" });
  assert.equal(unassigned.code, 201); assert.equal(unassigned.result.mcsHourType, null);
  assert.equal(unassigned.result.rate, 10);
  const created = await invoke(post, { label: "Standard", rate: 10, unit: "Day", mcsHourType: "ot" });
  assert.equal(created.code, 201); assert.equal(created.result.unit, "Hours"); assert.equal(created.result.mcsHourType, "ot");
  const updated = await invoke(patch, { mcsHourType: "sun_ph", unit: "Month" });
  assert.equal(updated.result.unit, "Hours"); assert.equal(updated.result.mcsHourType, "sun_ph");
  assert.equal((await invoke(patch, { mcsHourType: "ph" })).result.mcsHourType, "ph");
  const monthly = await invoke(patch, { mcsHourType: "monthly" });
  assert.equal(monthly.code, 200); assert.equal(monthly.result.unit, "Month");
  assert.equal((await invoke(patch, { rate: 5000 })).result.unit, "Month");
  assert.equal((await invoke(patch, { mcsHourType: "normal" })).result.unit, "Hours");
  const monthlyCreated = await invoke(post, { label: "Monthly", rate: 5000, mcsHourType: "monthly" });
  assert.equal(monthlyCreated.code, 201); assert.equal(monthlyCreated.result.unit, "Month");
  const cleared = await invoke(patch, { mcsHourType: "" });
  assert.equal(cleared.code, 200); assert.equal(cleared.result.mcsHourType, null); assert.equal(cleared.result.rate, 5000);
  assert.equal((await invoke(patch, { rate: -1 })).code, 400);
  assert.equal((await invoke(patch, { mcsHourType: "daily" })).code, 400);
  assert.equal((await invoke(post, { label: "Incomplete unassigned", rate: null })).code, 201);
  assert.equal((await invoke(patch, { mcsHourType: "normal" })).code, 400);
  sorType = "Direct SoR";
  const direct = await invoke(post, { label: "Daily", rate: 100, unit: "RM/Day", mcsHourType: "total" });
  assert.equal(direct.code, 201); assert.equal(direct.result.unit, "RM/Day"); assert.equal(direct.result.mcsHourType, null);
});

test("entry writes retain separate PH values and can clear them without touching older fields", () => {
  const text = source("../routes/timesheets.ts"), ast = ts.createSourceFile("timesheets.ts", text, ts.ScriptTarget.Latest, true);
  const fn = ast.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "buildDayFields")!;
  const build = evaluate(`${fn.getText(ast)}; buildDayFields`, {}) as Function;
  assert.equal(build({ day1Ph: 4.25, day1SunPh: 3 }).day1Ph, "4.25");
  assert.equal(build({ day1Ph: null }).day1Ph, null);
  assert.equal(Object.hasOwn(build({ day1SunPh: 3 }), "day1Ph"), false);
});

test("Samur's Sunday or PH overtime triggers its OT requirement", async () => {
  const text = source("../routes/timesheets.ts"), ast = ts.createSourceFile("timesheets.ts", text, ts.ScriptTarget.Latest, true);
  const fn = ast.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "recomputeMcsHasOt")!;
  for (const field of ["day1SunPh", "day1Ph", "day1Ot"]) {
    const mcsSheets = {}, timesheetEntries = {}, contractsTable = {};
    let patch: any;
    const db = {
      select: () => ({ from: (table: unknown) => ({ where: async () => table === contractsTable ? [{ id: 100 }] : table === timesheetEntries ? [{ [field]: "2" }] : [{ id: 1, contractId: 100 }] }) }),
      update: () => ({ set: (value: object) => ({ where: async () => { patch = value; } }) }),
    };
    const compute = evaluate(`${fn.getText(ast)}; recomputeMcsHasOt`, { db, mcsSheets, timesheetEntries, contractsTable, eq: () => ({}), inArray: () => ({}), sorTypeOf: async () => "Samur SOR" }) as Function;
    await compute(1);
    assert.equal(patch.mcsHasOt, true, field);
  }
});
