import assert from "node:assert/strict";
import { test } from "node:test";
import { cumulativeProgress } from "./weeklyProgressCumulative";

const event = (date: string, closureAmount = 0, scAmount = 0, paidAmount = 0) =>
  ({ date, closureAmount, scAmount, paidAmount });

test("fills quiet days and months while SC and paid catch up to closure", () => {
  const result = cumulativeProgress([
    event("2026-01-10", 1250.5),
    event("2026-03-15", 0, 1250.5),
    event("2026-06-20", 0, 0, 1250.5),
  ], "2026-06-30");
  assert.equal(result.series.length, 181);
  assert.deepEqual(result.series[0], { date: "2026-01-01", month: "2026-01", closureAmount: 0, scAmount: 0, paidAmount: 0 });
  assert.equal(result.series.find((row) => row.date === "2026-01-09")?.closureAmount, 0);
  assert.equal(result.series.find((row) => row.date === "2026-02-20")?.closureAmount, 1250.5);
  assert.equal(result.series.find((row) => row.date === "2026-03-14")?.scAmount, 0);
  assert.equal(result.series.find((row) => row.date === "2026-03-15")?.scAmount, 1250.5);
  assert.deepEqual(result.series.at(-1), { date: "2026-06-30", month: "2026-06", closureAmount: 1250.5, scAmount: 1250.5, paidAmount: 1250.5 });
});

test("shows the latest six calendar months and carries forward earlier amounts", () => {
  const rows = [event("2026-09-10", 90000), event("2026-02-10", 100)];
  const result = cumulativeProgress(rows, "2026-11-20");
  assert.equal(result.totalMonths, 10);
  assert.deepEqual([...new Set(result.series.map((row) => row.month))], ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
  assert.deepEqual(result.series[0], { date: "2026-06-01", month: "2026-06", closureAmount: 100, scAmount: 0, paidAmount: 0 });
  assert.deepEqual(result.series.at(-1), { date: "2026-11-20", month: "2026-11", closureAmount: 90100, scAmount: 0, paidAmount: 0 });
  assert.equal(rows[0].date, "2026-09-10", "does not mutate input");
});

test("carries totals through the report cutoff, including days after last activity", () => {
  const result = cumulativeProgress([event("2026-11-03", 100), event("2026-11-30", 900)], "2026-11-20");
  assert.equal(result.series.length, 20);
  assert.equal(result.series.at(-1)?.date, "2026-11-20");
  assert.equal(result.series.at(-1)?.closureAmount, 100);
});

test("handles leap days and year boundaries on a daily scale", () => {
  const result = cumulativeProgress([event("2023-12-31", 10), event("2024-03-01", 20)], "2024-03-02");
  const leapDay = result.series.findIndex((row) => row.date === "2024-02-29");
  assert.ok(leapDay > 0);
  assert.equal(result.series[leapDay].closureAmount, 10);
  assert.equal(result.series[leapDay + 1].date, "2024-03-01");
  assert.equal(result.series[leapDay + 1].closureAmount, 30);
});

test("empty or invalid dated activity produces no synthetic range", () => {
  assert.deepEqual(cumulativeProgress([], "2026-11-20"), { series: [], totalMonths: 0 });
  assert.deepEqual(cumulativeProgress([event("invalid"), event("2026-02-30")]), { series: [], totalMonths: 0 });
});
