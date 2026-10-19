import { test } from "node:test";
import assert from "node:assert/strict";
import { mcsRangeError } from "./mcs-periods.ts";

test("MCS ranges accept up to 31 inclusive days across months and leap years", () => {
  for (const [from, to] of [["2026-10-01", "2026-10-31"], ["2026-12-20", "2027-01-19"], ["2028-02-01", "2028-02-29"], ["2026-10-01", "2026-10-01"]]) {
    assert.equal(mcsRangeError(from, to), null);
  }
});

test("MCS ranges reject missing, invalid, reversed and truncated ranges", () => {
  for (const [from, to] of [["", "2026-10-01"], ["2026-10-01", ""], ["2026-02-29", "2026-03-01"], ["2026-10-07", "2026-10-01"], ["2026-10-01", "2026-11-01"]]) {
    assert.ok(mcsRangeError(from, to), `${from} to ${to}`);
  }
});
