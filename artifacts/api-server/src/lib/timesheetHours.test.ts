import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hoursForDay,
  roundDayHours,
  floorHalfHours,
  srfKindFromContractType,
  parseIsoDate,
  flagTimesWithoutHours,
  dayOfMonthFromKey,
  type DayExtras,
  type DayHours,
  type SrfKind,
} from "./timesheetHours";

type Row = [date: string, timeIn: string | null, timeOut: string | null, extras?: DayExtras];

const plot = (rows: Row[], kind: SrfKind) =>
  Object.fromEntries(
    rows.map(([date, tIn, tOut, extras]) => [
      date,
      hoursForDay(tIn, tOut, parseIsoDate(date)!, undefined, { ...extras, kind }),
    ]),
  ) as Record<string, DayHours>;

/** The MCS totals the way the grid counts them: a Day mark is one day, not hours. */
const totals = (days: Record<string, DayHours>) => {
  const t = { workingDays: 0, hourlyNormal: 0, ot: 0, sunPh: 0 };
  for (const d of Object.values(days)) {
    if (d.workingDay) t.workingDays += 1;
    else t.hourlyNormal += d.normal ?? 0;
    t.ot += d.ot ?? 0;
    t.sunPh += d.sunPh ?? 0;
  }
  return t;
};

// Azman Bin Jaafar, November 2026. Reference result confirmed on 7 December
// 2026: Monthly Day 23, Hourly Normal 0, OT 29.5, Sun/PH 2. As daily manpower:
// Day 20, Hourly Normal 18, OT 29.5, Sun/PH 2.
const AZMAN: Row[] = [
  ["2026-11-02", "730", "1927", { writtenNormal: 8, writtenOt: 3 }],
  ["2026-11-03", "730", "1925", { writtenNormal: 8, writtenOt: 3 }],
  ["2026-11-04", "730", "1921", { writtenNormal: 8, writtenOt: 3 }],
  ["2026-11-05", "730", "1624", { writtenNormal: 8 }],
  ["2026-11-06", "730", "2335", { writtenNormal: 8, writtenOt: 7 }],
  ["2026-11-07", "730", "1635", { writtenNormal: 6, otCrossedOut: true }],
  ["2026-11-10", "730", "1633", { writtenNormal: 8 }],
  ["2026-11-11", "730", "1636", { writtenNormal: 8 }],
  ["2026-11-12", "730", "1634", { writtenNormal: 8 }],
  ["2026-11-13", "730", "2040", { writtenNormal: 8, writtenOt: 4 }],
  ["2026-11-16", "730", "1634", { writtenNormal: 8 }],
  ["2026-11-17", "730", "1833", { writtenNormal: 8, writtenOt: 2 }],
  ["2026-11-18", "730", "1640", { writtenNormal: 8 }],
  ["2026-11-19", "730", "1645", { writtenNormal: 8 }],
  ["2026-11-20", "730", "1631", { writtenNormal: 8 }],
  ["2026-11-21", "730", "1634", { writtenNormal: 6, writtenOt: 2 }],
  ["2026-11-23", "730", "1832", { writtenNormal: 8, writtenOt: 2 }],
  ["2026-11-24", "730", "1634", { writtenNormal: 8 }],
  ["2026-11-25", "730", "1633", { writtenNormal: 8 }],
  ["2026-11-26", "730", "1831", { writtenNormal: 8, writtenOt: 2 }],
  ["2026-11-27", "730", "1632", { writtenNormal: 8 }],
  ["2026-11-28", "730", "1635", { writtenNormal: 6, writtenOt: 2 }],
  ["2026-11-29", "1934", "2134", { writtenSunPh: 2 }],
  ["2026-11-30", "730", "1834", { writtenNormal: 8, writtenOt: 2 }],
];

test("Azman November 2026 as Monthly Manpower matches the confirmed result", () => {
  const by = plot(AZMAN, "monthly");
  assert.deepEqual(totals(by), { workingDays: 23, hourlyNormal: 0, ot: 29.5, sunPh: 2 });
  assert.equal(by["2026-11-02"]!.ot, 2.5); // did not reach 19:30
  assert.equal(by["2026-11-05"]!.workingDay, 1); // 7 h 54 m counts as a day
  assert.equal(by["2026-11-06"]!.ot, 6.5); // Friday OT from 17:00
  assert.equal(by["2026-11-07"]!.ot, null); // crossed out
  assert.ok(by["2026-11-07"]!.flags.some((f) => f.includes("crossed out")));
  assert.equal(by["2026-11-13"]!.ot, 3.5);
  assert.equal(by["2026-11-19"]!.ot, null); // 15 minutes is not a half hour
  assert.equal(by["2026-11-29"]!.sunPh, 2); // evening call out, no lunch
  for (const date of ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-06", "2026-11-13"])
    assert.ok(by[date]!.flags.some((f) => f.startsWith("Sheet says")), date);
  assert.deepEqual(by["2026-11-17"]!.flags, []);
});

test("Azman November 2026 as daily manpower matches the confirmed result", () => {
  assert.deepEqual(totals(plot(AZMAN, "daily")), {
    workingDays: 20,
    hourlyNormal: 18,
    ot: 29.5,
    sunPh: 2,
  });
});

test("A working day is stored as 8 weekday hours or 6 Saturday hours", () => {
  const by = plot(AZMAN, "monthly");
  assert.equal(by["2026-11-05"]!.normal, 8);
  assert.equal(by["2026-11-07"]!.normal, 6);
  assert.equal(by["2026-11-07"]!.workingDay, 1);
});

test("Saturday: Monthly Manpower is Day 1 for any hours, daily uses Hourly Normal", () => {
  const sat = parseIsoDate("2026-11-07")!;
  assert.equal(hoursForDay("0730", "1100", sat, undefined, { kind: "monthly" }).workingDay, 1);
  const shortDaily = hoursForDay("0730", "1100", sat, undefined, { kind: "daily" });
  assert.equal(shortDaily.workingDay, null);
  assert.equal(shortDaily.normal, 3.5);
  const full = hoursForDay("0730", "1634", parseIsoDate("2026-11-21")!, undefined, { kind: "daily" });
  assert.equal(full.normal, 6);
  assert.equal(full.ot, 2);
});

test("Weekday under 8 hours goes to Hourly Normal for both kinds", () => {
  for (const kind of ["daily", "monthly"] as const) {
    const p = hoursForDay("0730", "1530", parseIsoDate("2026-11-10")!, undefined, { kind });
    assert.equal(p.workingDay, null);
    assert.equal(p.normal, 7);
    assert.equal(p.ot, null);
  }
});

test("Lunch is deducted only when the shift covers 12:00 to 13:00", () => {
  const morning = hoursForDay("0730", "1200", parseIsoDate("2026-11-10")!);
  assert.equal(morning.normal, 4.5);
  const covers = hoursForDay("0730", "1300", parseIsoDate("2026-11-10")!);
  assert.equal(covers.normal, 4.5);
});

test("Labuan public holiday worked goes to Sun/PH with its name (17 June 2026)", () => {
  const p = hoursForDay("7:30 AM", "4:30 PM", parseIsoDate("2026-06-17")!);
  assert.equal(p.dayType, "holiday");
  assert.equal(p.sunPh, 8);
  assert.equal(p.workingDay, null);
  assert.ok(p.flags.some((f) => f.includes("Awal Muharram")));
});

test("OT start shifts with Time In", () => {
  const fri = parseIsoDate("2026-11-13")!;
  assert.equal(hoursForDay("0800", "1800", fri).ot, 0.5); // Friday OT from 17:30
  assert.equal(hoursForDay("0730", "1800", fri).ot, 1);
  const mon = hoursForDay("0800", "1700", parseIsoDate("2026-11-16")!);
  assert.equal(mon.ot, null);
  assert.equal(mon.workingDay, 1);
});

test("Unreadable times are flagged, never guessed", () => {
  const p = hoursForDay("7?0", null, parseIsoDate("2026-11-10")!);
  assert.equal(p.issue, "unreadable-time");
  assert.equal(p.normal, null);
  assert.ok(p.flags[0]!.includes("could not be read"));
});

test("Overnight shift is handled and flagged", () => {
  const p = hoursForDay("2000", "0400", parseIsoDate("2026-11-10")!);
  assert.equal(p.worked, 8);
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

test("SRF type mapping", () => {
  assert.equal(srfKindFromContractType("Monthly Manpower"), "monthly");
  assert.equal(srfKindFromContractType("Manpower Supply"), "daily");
  assert.equal(srfKindFromContractType(null), "daily");
});

test("A misread time out that invents OT is flagged when the OT box is empty", () => {
  // 5 Nov is 07:30 to 16:24 on the paper; the model read 19:24.
  const p = hoursForDay("730", "1924", parseIsoDate("2026-11-05")!, undefined, { writtenNormal: 8 });
  assert.equal(p.ot, 2.5);
  assert.ok(p.flags.some((f) => f.includes("no OT is written")));
  // The real reading raises nothing.
  assert.deepEqual(
    hoursForDay("730", "1624", parseIsoDate("2026-11-05")!, undefined, { writtenNormal: 8 }).flags,
    [],
  );
});

test("Times on a bare row are flagged when the sheet writes its hours elsewhere", () => {
  const rows = AZMAN.map(([date, tIn, tOut, extras]) => ({
    ...hoursForDay(tIn, tOut, parseIsoDate(date)!, undefined, { ...extras, kind: "monthly" }),
    writtenNormal: extras?.writtenNormal ?? null,
    writtenOt: extras?.writtenOt ?? null,
    writtenSunPh: extras?.writtenSunPh ?? null,
  }));
  // 22 Nov is blank on the paper; the model copied 23 Nov's times onto it.
  const invented = {
    ...hoursForDay("730", "1832", parseIsoDate("2026-11-22")!),
    writtenNormal: null,
    writtenOt: null,
    writtenSunPh: null,
  };
  flagTimesWithoutHours([...rows, invented]);
  assert.ok(invented.flags.some((f) => f.includes("no hours written")));
  assert.ok(rows.every((r) => !r.flags.some((f) => f.includes("no hours written"))));
  // A times-only sheet is left alone.
  const timesOnly = { ...invented, flags: [] as string[] };
  flagTimesWithoutHours([timesOnly]);
  assert.deepEqual(timesOnly.flags, []);
});

test("Row keys are accepted in the forms a timesheet prints them", () => {
  for (const [key, day] of [
    ["2", 2], ["02", 2], ["13-Nov", 13], ["2 Nov", 2], ["02/11", 2],
    ["02.11.2026", 2], ["Nov 2", 2], ["2026-11-02", 2], ["31", 31],
  ] as const)
    assert.equal(dayOfMonthFromKey(key), day, key);
  for (const key of ["", "Nov", "32", "0", "abc"])
    assert.equal(dayOfMonthFromKey(key), null, key);
});
