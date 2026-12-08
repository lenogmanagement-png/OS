import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeStripRows } from "./ocrStripMerge";

const row = (label: string, timeIn: string | null, timeOut: string | null, extra: Record<string, unknown> = {}) =>
  ({ label, timeIn, timeOut, ...extra });

// Azman, 8 Dec 2026 Replit test: the whole-page read skipped the blank 22 Nov
// row and slid 23 to 29 Nov up a day (22 got 23's times, 29 was lost).
const slippedPage = {
  "21": { timeIn: "730", timeOut: "1634", normal: 6, ot: 2 },
  "22": { timeIn: "730", timeOut: "1832", normal: 8, ot: 2 },
  "23": { timeIn: "730", timeOut: "1634", normal: 8 },
  "24": { timeIn: "730", timeOut: "1633", normal: 8 },
  "25": { timeIn: "730", timeOut: "1831", normal: 8, ot: 2 },
  "26": { timeIn: "730", timeOut: "1632", normal: 8 },
  "27": { timeIn: "730", timeOut: "1635", normal: 6, ot: 2 },
  "30": { timeIn: "730", timeOut: "1834", normal: 8, ot: 2 },
};
const bottomStrip = {
  rows: [
    row("21-Nov", "730", "1634", { normal: 6, ot: 2 }),
    row("22-Nov", null, null),
    row("23-Nov", "730", "1832", { normal: 8, ot: 2 }),
    row("24-Nov", "730", "1634", { normal: 8 }),
    row("25-Nov", "730", "1633", { normal: 8 }),
    row("26-Nov", "730", "1831", { normal: 8, ot: 2 }),
    row("27-Nov", "730", "1632", { normal: 8 }),
    row("28-Nov", "730", "1635", { normal: 6, ot: 2 }),
    row("29-Nov", "1934", "2134", { sunPh: 2 }),
    row("30-Nov", "730", "1834", { normal: 8, ot: 2 }),
  ],
};

test("Labelled strip rows put a slipped whole-page read back on the right days", () => {
  const { days } = mergeStripRows(slippedPage, [bottomStrip]);
  assert.equal(days["22"]!.timeIn, null); // the blank row stays blank
  assert.equal(days["23"]!.timeOut, "1832");
  assert.equal(days["25"]!.timeOut, "1633");
  assert.equal(days["26"]!.timeOut, "1831");
  assert.equal(days["28"]!.timeOut, "1635");
  assert.equal(days["29"]!.timeIn, "1934"); // no longer lost
  assert.equal(days["29"]!.sunPh, 2);
  assert.equal(days["21"]!._flags, undefined);
  assert.equal("label" in days["23"]!, false);
});

test("A blank strip row over a filled whole-page row is flagged, not dropped silently", () => {
  const { days } = mergeStripRows(slippedPage, [bottomStrip]);
  assert.ok(days["22"]!._flags?.some((f) => f.includes("close-up read shows this row blank")));
});

test("A strip that skips a row flags the row after the gap", () => {
  const skipped = { rows: bottomStrip.rows.filter((r) => r.label !== "22-Nov") };
  const { days } = mergeStripRows({}, [skipped]);
  assert.ok(days["23"]!._flags?.some((f) => f.includes("jumps from day 21 to day 23")));
  // Month end wraps without a flag.
  const wrap = mergeStripRows({}, [{ rows: [row("31-Oct", null, null), row("1-Nov", "730", "1630")] }]);
  assert.equal(wrap.days["1"]!._flags, undefined);
});

test("Two strips that disagree on an overlapping row are flagged", () => {
  const a = { rows: [row("13-Nov", "730", "2040")] };
  const b = { rows: [row("13-Nov", "730", "1640")] };
  const { days } = mergeStripRows({}, [a, b]);
  assert.equal(days["13"]!.timeOut, "2040");
  assert.ok(days["13"]!._flags?.some((f) => f.includes("disagree")));
  // Agreeing overlap: no flag.
  assert.equal(mergeStripRows({}, [a, a]).days["13"]!._flags, undefined);
});

test("Days no strip shows keep the whole-page read; unreadable labels are reported", () => {
  const { days, unplaced } = mergeStripRows(
    { "2": { timeIn: "730", timeOut: "1927" } },
    [{ rows: [row("TOTAL", null, null), row("30-Nov", "730", "1834")] }],
  );
  assert.equal(days["2"]!.timeOut, "1927");
  assert.deepEqual(unplaced, ["TOTAL"]);
});
