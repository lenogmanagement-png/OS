import { test } from "node:test";
import assert from "node:assert/strict";
import { withMcsInvoicePeriods } from "./mcsInvoicePeriods";
const line = { workerName: "Ali", parentPosition: "Technician", itemCode: null, rateType: "Normal Days", qty: 1, uom: "Pax", duration: 5, durationUnit: "Day", unitPrice: 100 };
const snapshot = { value: 500, lines: [line], acceptedAt: "2026-10-20T00:00:00Z", acceptedByUserId: null, acceptedByName: null };
const period = { year: 2026, month: 10, dateFrom: "2026-10-01", dateTo: "2026-10-15", claimSnapshot: snapshot };
test("same worker and position retain separate ranges, even with identical amounts", () => {
  const result = withMcsInvoicePeriods([line, line], [period, { ...period, dateFrom: "2026-10-16", dateTo: "2026-10-31" }]);
  assert.deepEqual(result.map((row) => [row.serviceDateFrom, row.serviceDateTo]), [["2026-10-01", "2026-10-15"], ["2026-10-16", "2026-10-31"]]);
  assert.equal(result.reduce((sum, row) => sum + row.qty * row.duration * row.unitPrice, 0), 1000);
});
test("calendar-month MCS ranges include the last day in leap years", () => {
  const [result] = withMcsInvoicePeriods([line], [{ ...period, year: 2028, month: 2, dateFrom: null, dateTo: null }]);
  assert.equal(result.serviceDateFrom, "2028-02-01");
  assert.equal(result.serviceDateTo, "2028-02-29");
});
test("unmatched lines and dirty claims never get a guessed date range", () => {
  assert.equal(withMcsInvoicePeriods([{ ...line, duration: 9 }], [period])[0].serviceDateFrom, null);
  assert.equal(withMcsInvoicePeriods([line], [{ ...period, claimSnapshot: { ...snapshot, dirty: true } }])[0].serviceDateFrom, null);
  assert.equal(withMcsInvoicePeriods([line], [])[0].serviceDateFrom, null);
});
