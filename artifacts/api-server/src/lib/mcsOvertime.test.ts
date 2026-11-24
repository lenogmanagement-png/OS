import assert from "node:assert/strict";
import { test } from "node:test";
import { mcsOvertimeByMonth } from "./mcsOvertime";

test("overtime is split by category, work month, and SRF across saved MCS sheets", () => {
  const range = { id: 1, month: 12, year: 2026, dateFrom: "2026-12-30", dateTo: "2027-01-02" };
  const january = { id: 2, month: 1, year: 2027 };
  assert.deepEqual(mcsOvertimeByMonth([
    {
      srfId: 7,
      sheet: range,
      entry: { workerName: "Worker A", day1Ot: "1.25", day2SunPh: "2.50", day3Ph: "3.75", day4Ot: "0.50", day5Ot: "99" },
    },
    { srfId: 7, sheet: range, entry: { workerName: "Worker B", day2Ot: "2" } },
    { srfId: 7, sheet: january, entry: { workerName: "Worker A", day25SunPh: "1.25" } },
    { srfId: 8, sheet: { ...january, id: 3 }, entry: { workerName: "Worker C", day1Ot: "4.50" } },
  ]), [
    { srfId: 7, month: "2026-12", normalOtHours: 3.25, sunPhOtHours: 2.5 },
    { srfId: 7, month: "2027-01", normalOtHours: 0.5, sunPhOtHours: 5 },
    { srfId: 8, month: "2027-01", normalOtHours: 4.5, sunPhOtHours: 0 },
  ]);
});

test("normal hours, unplotted slots and invalid periods do not create OT", () => {
  const sheet = { id: 1, month: 2, year: 2026 };
  assert.deepEqual(mcsOvertimeByMonth([
    { srfId: 7, sheet, entry: { workerName: "Worker A", day1Normal: "8", day2Ot: "0", day29Ot: "2" } },
    { srfId: 7, sheet, entry: { workerName: "", day1Ot: "3" } },
    { srfId: 7, sheet: { ...sheet, id: 2, month: 13 }, entry: { workerName: "Worker A", day1Ot: "4" } },
  ]), []);
});
