import { test } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { buildSorWorkbook } from "./sor-export";

function readExport(
  type: string,
  data: Parameters<typeof buildSorWorkbook>[1],
) {
  const original = buildSorWorkbook(type, data);
  const workbook = XLSX.read(
    XLSX.write(original, { type: "buffer", bookType: "xlsx" }),
    { type: "buffer", cellNF: true },
  );
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return {
    sheet,
    rows: XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: "",
    }),
  };
}

test("Fixed export preserves numeric zero, blank rates, and text item codes", () => {
  const { rows, sheet } = readExport("Fixed SoR", [
    {
      itemDescription: "Supervisor",
      hourlyNormal: "50.50",
      hourlyNormalCode: "00123",
      dailyNormal: 0,
      monthlyRate: null,
      otHourlyNormal: 75,
      otHourlySunday: 100,
    },
    { itemDescription: "=Position", hourlyNormalCode: "=CODE" },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]["Hourly Normal (RM)"], 50.5);
  assert.equal(rows[0]["Hourly Normal Code"], "00123");
  assert.equal(rows[0]["Daily Normal (RM)"], 0);
  assert.equal(rows[0]["Monthly Rate (RM)"], "");
  assert.equal(sheet.B2.z, "#,##0.00");
  assert.equal(sheet.A3.t, "s");
  assert.equal(sheet.C3.f, undefined);
  assert.equal(sheet.C3.v, "=CODE");
});

test("Support Services export includes formatted salary range after Position and all six rate/code pairs", () => {
  const { rows } = readExport("Support Services SoR", [
    {
      itemDescription: "Supervisor",
      salaryRangeFrom: 5000,
      salaryRangeTo: 10000,
      basicSalaryRate: 1,
      basicSalaryCode: "001",
      managementFeeRate: 500,
      managementFeeCode: "002",
      statutoryContributionRate: 1,
      statutoryContributionCode: "003",
      normalOtRate: 15,
      normalOtCode: "004",
      sunPhOtRate: 25,
      sunPhOtCode: "005",
      trainingAllocationRate: 100,
      trainingAllocationCode: "006",
    },
  ]);
  assert.equal(Object.keys(rows[0])[1], "Salary Range (RM)");
  assert.equal(rows[0]["Salary Range (RM)"], "RM 5,000.00 - RM 10,000.00");
  assert.equal(Object.keys(rows[0]).length, 14);
  assert.equal(rows[0]["Monthly Training Allocation Code"], "006");
});

test("Direct export includes every rate line and positions without lines", () => {
  const { rows } = readExport("Direct SoR", [
    {
      itemDescription: "Supervisor",
      lines: [
        {
          label: "Basic Salary",
          itemCode: "01",
          rate: "5000",
          unit: "RM/Month",
        },
        { label: "Travel", itemCode: "02", rate: 100, unit: "RM/Trip" },
      ],
    },
    { itemDescription: "Technician", lines: [] },
  ]);
  assert.equal(rows.length, 3);
  assert.equal(rows[0]["Rate (RM)"], 5000);
  assert.equal(rows[1].Position, "Supervisor");
  assert.equal(rows[1].Unit, "RM/Trip");
  assert.equal(rows[2].Position, "Technician");
  assert.equal(rows[2]["Rate (RM)"], "");
  assert.equal("MCS Hours Source" in rows[0], false);
});

test("Samur export includes human-readable MCS sources and the Hours unit", () => {
  const { rows } = readExport("Samur SOR", [
    {
      itemDescription: "Technician",
      lines: [
        { label: "Normal", rate: 10, mcsHourType: "normal" },
        { label: "PH", rate: 20, mcsHourType: "ph" },
        { label: "Allowance", rate: 30, mcsHourType: null },
      ],
    },
  ]);
  assert.equal(rows[0]["MCS Hours Source"], "Normal Hours");
  assert.equal(rows[1]["MCS Hours Source"], "Public Holiday OT Hours");
  assert.equal(rows[2]["MCS Hours Source"], "Not assigned");
  assert.ok(rows.every((row) => row.Unit === "Hours"));
});


test("Samur monthly export uses Month and Assign 1 per pax", () => {
  const { rows } = readExport("Samur SOR", [{ itemDescription: "Technician", lines: [
    { label: "Monthly", rate: 5000, mcsHourType: "monthly" },
  ] }]);
  assert.equal(rows[0].Unit, "Month");
  assert.equal(rows[0]["MCS Hours Source"], "Monthly (Assign 1 per pax)");
  assert.equal(rows[0]["Rate (RM)"], 5000);
});
