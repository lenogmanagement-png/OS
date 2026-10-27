import { test } from "node:test";
import assert from "node:assert/strict";
import { invoicePages } from "./invoice-pagination.ts";
const group = (worker, from, to) => [worker, [{ serviceDateFrom: from, serviceDateTo: to }]];

test("different MCS ranges start on separate pages even when both fit on one", () => {
  const first = group("Ali", "2026-10-01", "2026-10-15");
  const second = group("Ali", "2026-10-16", "2026-10-31");
  assert.deepEqual(invoicePages([first, second], 6), [[first], [second]]);
});
test("workers from the same range stay together when input ranges are interleaved", () => {
  const first = group("Ali", "2026-10-01", "2026-10-15");
  const second = group("Ali", "2026-10-16", "2026-10-31");
  const third = group("Abu", "2026-10-01", "2026-10-15");
  assert.deepEqual(invoicePages([first, second, third], 6), [[first, third], [second]]);
});
test("large ranges overflow without mixing in the next range or losing items", () => {
  const groups = Array.from({ length: 7 }, (_, index) => group(String(index), "2026-10-01", "2026-10-15"));
  const next = group("Next range", "2026-10-16", "2026-10-31");
  assert.deepEqual(invoicePages([...groups, next], 6), [groups.slice(0, 6), groups.slice(6), [next]]);
});
test("undated invoices keep existing pagination, and empty invoices have no item pages", () => {
  const groups = Array.from({ length: 7 }, (_, index) => group(String(index), null, null));
  assert.deepEqual(invoicePages(groups, 6), [groups.slice(0, 6), groups.slice(6)]);
  assert.deepEqual(invoicePages([], 6), []);
});
