import { test } from "node:test";
import assert from "node:assert/strict";
import { taCostTotals } from "./mcs-ta-cost.ts";

const day = (dayOfWeek, fields = {}) => ({ dayOfWeek, workingDay: null, normal: null, ot: null, sunPh: null, ...fields });
test("TA weekdays use 11 hours and only cost OT beyond the first three each day", () => {
  assert.deepEqual(taCostTotals([day(1, { workingDay: 1, ot: 3 }), day(2, { workingDay: 1, ot: 4 })]),
    { workingDays: 2, normal: 0, ot: 1, sunPh: 0 });
});
test("TA Saturdays use 11 hours and the sixth OT hour is the first costed hour", () => {
  assert.deepEqual(taCostTotals([day(6, { normal: 6, ot: 5 }), day(6, { normal: 6, ot: 6 })]),
    { workingDays: 2, normal: 0, ot: 1, sunPh: 0 });
});
test("TA Sunday and weekday public holidays each cost 11 hours with no normal-day OT", () => {
  assert.deepEqual(taCostTotals([day(0, { sunPh: 8 }), day(3, { sunPh: 8, ot: 4 })]),
    { workingDays: 0, normal: 0, ot: 0, sunPh: 22 });
});
test("TA excludes empty days, preserves short attendance and supports fractional OT", () => {
  assert.deepEqual(taCostTotals([day(0), day(1), day(2, { normal: 4 }), day(3, { workingDay: 1, ot: 3.5 })]),
    { workingDays: 1, normal: 4, ot: 0.5, sunPh: 0 });
});
