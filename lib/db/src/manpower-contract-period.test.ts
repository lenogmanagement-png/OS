import assert from "node:assert/strict";
import { test } from "node:test";
import { manpowerContractPeriodError } from "./manpower-contract-period";

test("optional and valid calendar periods retain the existing nullable convention", () => {
  for (const [start, end] of [
    [null, null],
    ["", ""],
    [null, "2026-12-31"],
    ["2026-01-01", null],
    ["2026-01-01", "2026-01-01"],
    ["2028-02-29", "2028-03-01"],
  ]) {
    assert.equal(manpowerContractPeriodError(start, end), null);
  }
});

test("impossible, malformed and reversed dates are rejected", () => {
  for (const [start, end] of [
    ["2026-02-29", null],
    [null, "2026-04-31"],
    ["not-a-date", null],
    [20260101, null],
    ["2026-1-1", null],
    ["0000-01-01", null],
    ["2026-02-01", "2026-01-31"],
  ]) {
    assert.ok(manpowerContractPeriodError(start, end), `${start} / ${end}`);
  }
});
