// Run with: pnpm --filter @workspace/api-server run test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  plotDay,
  plotDays,
  totals,
  normalizeTime,
  roundDayHours,
  floorHalfHours,
  srfKindFromContractType,
  type TranscribedDay,
} from "../src/lib/timesheet-hours.ts";
import { LABUAN_PUBLIC_HOLIDAYS as PH } from "../src/lib/labuan-holidays.ts";

const d = (
  date: string,
  timeIn: string | null,
  timeOut: string | null,
  extra: Partial<TranscribedDay> = {},
): TranscribedDay => ({ date, timeIn, timeOut, ...extra });

// Azman Bin Jaafar, November 2026, Monthly Manpower. Reference case confirmed
// by the owner on 7 December 2026: Day 23, Hourly Normal 0, OT 29.5, Sun/PH 2.
const AZMAN: TranscribedDay[] = [
  d("2026-11-02", "730", "1927", { writtenNormal: 8, writtenOt: 3 }),
  d("2026-11-03", "730", "1925", { writtenNormal: 8, writtenOt: 3 }),
  d("2026-11-04", "730", "1921", { writtenNormal: 8, writtenOt: 3 }),
  d("2026-11-05", "730", "1624", { writtenNormal: 8 }),
  d("2026-11-06", "730", "2335", { writtenNormal: 8, writtenOt: 7 }),
  d("2026-11-07", "730", "1635", { writtenNormal: 6, otCrossedOut: true }),
  d("2026-11-10", "730", "1633", { writtenNormal: 8 }),
  d("2026-11-11", "730", "1636", { writtenNormal: 8 }),
  d("2026-11-12", "730", "1634", { writtenNormal: 8 }),
  d("2026-11-13", "730", "2040", { writtenNormal: 8, writtenOt: 4 }),
  d("2026-11-16", "730", "1634", { writtenNormal: 8 }),
  d("2026-11-17", "730", "1833", { writtenNormal: 8, writtenOt: 2 }),
  d("2026-11-18", "730", "1640", { writtenNormal: 8 }),
  d("2026-11-19", "730", "1645", { writtenNormal: 8 }),
  d("2026-11-20", "730", "1631", { writtenNormal: 8 }),
  d("2026-11-21", "730", "1634", { writtenNormal: 6, writtenOt: 2 }),
  d("2026-11-22", null, null),
  d("2026-11-23", "730", "1832", { writtenNormal: 8, writtenOt: 2 }),
  d("2026-11-24", "730", "1634", { writtenNormal: 8 }),
  d("2026-11-25", "730", "1633", { writtenNormal: 8 }),
  d("2026-11-26", "730", "1831", { writtenNormal: 8, writtenOt: 2 }),
  d("2026-11-27", "730", "1632", { writtenNormal: 8 }),
  d("2026-11-28", "730", "1635", { writtenNormal: 6, writtenOt: 2 }),
  d("2026-11-29", "1934", "2134", { writtenSunPh: 2 }),
  d("2026-11-30", "730", "1834", { writtenNormal: 8, writtenOt: 2 }),
];

test("Azman November 2026 (Monthly Manpower) matches the confirmed result", () => {
  const plotted = plotDays(AZMAN, "monthly", PH);
  assert.deepEqual(totals(plotted), {
    workingDays: 23,
    hourlyNormal: 0,
    ot: 29.5,
    sunPh: 2,
  });
  const by = Object.fromEntries(plotted.map((p) => [p.date, p]));
  assert.equal(by["2026-11-02"].ot, 2.5); // did not reach 19:30
  assert.equal(by["2026-11-05"].workingDay, 1); // 7 h 54 m counts as a day
  assert.equal(by["2026-11-06"].ot, 6.5); // Friday OT from 17:00
  assert.equal(by["2026-11-07"].ot, null); // crossed out
  assert.ok(by["2026-11-07"].flags.some((f) => f.includes("crossed out")));
  assert.equal(by["2026-11-13"].ot, 3.5);
  assert.equal(by["2026-11-19"].ot, null); // 15 minutes is not a half hour
  assert.equal(by["2026-11-29"].sunPh, 2); // evening call out, no lunch
  assert.equal(by["2026-11-22"], undefined); // blank day stays blank
  // Sheet over claims on 2, 3, 4, 6 and 13 Nov: those rows are flagged.
  for (const date of [
    "2026-11-02",
    "2026-11-03",
    "2026-11-04",
    "2026-11-06",
    "2026-11-13",
  ])
    assert.ok(
      by[date].flags.some((f) => f.startsWith("Sheet says")),
      date,
    );
  // Days that agree with the sheet carry no flags.
  assert.deepEqual(by["2026-11-17"].flags, []);
});

test("Saturday: Monthly Manpower is Day 1 for any hours, daily manpower uses Hourly Normal", () => {
  const short = d("2026-11-07", "0730", "1100");
  assert.equal(plotDay(short, "monthly", PH)?.workingDay, 1);
  assert.equal(plotDay(short, "daily", PH)?.hourlyNormal, 3.5);
  assert.equal(plotDay(short, "daily", PH)?.workingDay, null);
  const full = d("2026-11-21", "0730", "1634");
  const daily = plotDay(full, "daily", PH)!;
  assert.equal(daily.workingDay, null);
  assert.equal(daily.hourlyNormal, 6);
  assert.equal(daily.ot, 2);
  assert.equal(plotDay(full, "monthly", PH)?.ot, 2);
});

test("Weekday under 8 hours goes to Hourly Normal, no Day mark", () => {
  const p = plotDay(d("2026-11-10", "0730", "1530"), "daily", PH)!;
  assert.equal(p.workingDay, null);
  assert.equal(p.hourlyNormal, 7);
  assert.equal(p.ot, null);
});

test("Public holiday worked goes to OT Sun/PH and is flagged (Jasman, 17 June 2026)", () => {
  const p = plotDay(d("2026-06-17", "7:30 AM", "4:30 PM"), "daily", PH)!;
  assert.equal(p.dayType, "holiday");
  assert.equal(p.sunPh, 8);
  assert.equal(p.workingDay, null);
  assert.ok(p.flags[0].includes("Awal Muharram"));
});

test("Jasman June 2026, times only, 07:30 to 16:30: no phantom OT", () => {
  const days: TranscribedDay[] = [];
  for (const n of [
    4, 5, 6, 8, 9, 10, 11, 12, 15, 16, 17, 18, 19, 20, 22, 23, 24, 25, 26, 29,
    30,
  ])
    days.push(d(`2026-06-${String(n).padStart(2, "0")}`, "7:30 AM", "4:30 PM"));
  assert.deepEqual(totals(plotDays(days, "daily", PH)), {
    workingDays: 18,
    hourlyNormal: 12,
    ot: 4,
    sunPh: 8,
  });
  assert.deepEqual(totals(plotDays(days, "monthly", PH)), {
    workingDays: 20,
    hourlyNormal: 0,
    ot: 4,
    sunPh: 8,
  });
});

test("Ajen June 2026 written columns agree with the times (no flags)", () => {
  const p = plotDays(
    [
      d("2026-06-04", "0730", "1630", { writtenNormal: 8 }),
      d("2026-06-06", "0730", "1630", { writtenNormal: 6, writtenOt: 2 }),
      d("2026-06-22", "0730", "1830", { writtenNormal: 8, writtenOt: 2 }),
      d("2026-06-20", "0730", "1830", { writtenNormal: 6, writtenOt: 4 }),
    ],
    "monthly",
    PH,
  );
  assert.deepEqual(totals(p), {
    workingDays: 4,
    hourlyNormal: 0,
    ot: 8,
    sunPh: 0,
  });
  for (const row of p) assert.deepEqual(row.flags, [], row.date);
});

test("OT start shifts with Time In (08:00 start, Friday OT from 17:30)", () => {
  const late = plotDay(d("2026-11-13", "0800", "1800"), "daily", PH)!;
  assert.equal(late.ot, 0.5); // 17:30 to 18:00
  const normal = plotDay(d("2026-11-13", "0730", "1800"), "daily", PH)!;
  assert.equal(normal.ot, 1); // 17:00 to 18:00
  const mon = plotDay(d("2026-11-16", "0800", "1700"), "daily", PH)!;
  assert.equal(mon.ot, null); // OT would start 17:00, not 16:30
  assert.equal(mon.workingDay, 1);
});

test("Unreadable times are flagged, never guessed", () => {
  const p = plotDay(
    d("2026-11-10", "7?0", null, { writtenNormal: 8 }),
    "daily",
    PH,
  )!;
  assert.equal(p.workingDay, null);
  assert.equal(p.hourlyNormal, null);
  assert.ok(p.flags[0].includes("could not be read"));
});

test("Overnight shift is handled and flagged", () => {
  const p = plotDay(d("2026-11-10", "2000", "0400"), "daily", PH)!;
  assert.equal(p.workedMinutes, 8 * 60);
  assert.equal(p.workingDay, 1);
  assert.ok(p.flags.some((f) => f.includes("midnight")));
});

test("Rounding helpers", () => {
  assert.equal(roundDayHours(7 * 60 + 54), 8);
  assert.equal(roundDayHours(8 * 60 + 15), 8); // tie rounds down
  assert.equal(roundDayHours(8 * 60 + 16), 8.5);
  assert.equal(floorHalfHours(2 * 60 + 57), 2.5);
  assert.equal(floorHalfHours(29), 0);
});

test("Time normalisation", () => {
  assert.equal(normalizeTime("730"), "07:30");
  assert.equal(normalizeTime("1927"), "19:27");
  assert.equal(normalizeTime("7.30"), "07:30");
  assert.equal(normalizeTime("4:30 PM"), "16:30");
  assert.equal(normalizeTime("12:15am"), "00:15");
  assert.equal(normalizeTime("2575"), null);
  assert.equal(normalizeTime(""), null);
});

test("SRF type mapping", () => {
  assert.equal(srfKindFromContractType("Monthly Manpower"), "monthly");
  assert.equal(srfKindFromContractType("Manpower Supply"), "daily");
  assert.equal(srfKindFromContractType(null), "daily");
});
