import { test } from "node:test";
import assert from "node:assert/strict";
import { claimTotal, combineClaims, parseClaim, matchingLegacyLines } from "@workspace/db/mcs-claims";

const line = (unitPrice: number, duration = 1) => ({
  workerName: "Example Worker", parentPosition: "Technician", itemCode: "A1",
  rateType: "Basic Salary", qty: 1, uom: "Pax", duration,
  durationUnit: "Month", unitPrice,
});
const snapshot = (unitPrice: number) => ({
  value: unitPrice, lines: [line(unitPrice)], acceptedAt: "2026-10-13T00:00:00Z",
  acceptedByUserId: 1, acceptedByName: "Reviewer",
});

test("all accepted periods contribute and replacing one period does not double count", () => {
  assert.equal(combineClaims([snapshot(100), null, snapshot(200)]).value, 300);
  const revised = combineClaims([snapshot(150), snapshot(200)]);
  assert.equal(revised.value, 350);
  assert.equal(revised.lines.length, 2);
});

test("claim amounts use the same per-line rounding as the reviewed panel", () => {
  assert.equal(claimTotal([line(0.01, 1.5), line(0.01, 1.5)]), 0.04);
  assert.equal(parseClaim({ value: 0.04, lines: [line(0.01, 1.5), line(0.01, 1.5)] }).value, 0.04);
});

test("finalisation rejects mismatched totals, missing lines and invalid quantities", () => {
  assert.throws(() => parseClaim({ value: 200, lines: [line(100)] }), /does not match/);
  assert.throws(() => parseClaim({ value: 0, lines: [] }));
  assert.throws(() => parseClaim({ value: 100, lines: [line(100)], claimOverrides: { "entry:7:direct:9": -1 } }));
  assert.throws(() => parseClaim({ value: 100, lines: [line(100)], claimOverrides: { "entry:7:direct:9": Infinity } }));
  assert.throws(() => parseClaim({ value: 100, lines: [line(NaN)] }));
  assert.throws(() => parseClaim({ value: 33.3, lines: [line(100, 0.333)] }), /two decimal places/);
});

test("manual fractional quantities and zero lines survive validation", () => {
  const claim = parseClaim({ value: 50, lines: [line(100, 0.5), line(0)], claimOverrides: { "entry:7:direct:9": 0.5 } });
  assert.equal(claim.claimOverrides["entry:7:direct:9"], 0.5);
  assert.equal(claim.lines.length, 2);
});

test("legacy recovery preserves amounts and refuses missing or different breakdowns", () => {
  assert.deepEqual(matchingLegacyLines("100.00", [line(100)]), [line(100)]);
  assert.equal(matchingLegacyLines("100.00", [line(99)]), null);
  assert.equal(matchingLegacyLines(null, [line(0)]), null);
  assert.equal(matchingLegacyLines("100.00", []), null);
});
