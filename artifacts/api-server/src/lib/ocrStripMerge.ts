/**
 * Merging the close-up strip reads of a timesheet into one set of days.
 *
 * Each strip of the page is read on its own and returns EVERY day row it
 * shows, top to bottom, blank rows included, each with the date printed in
 * its own Date cell. That is what stops the failure seen on Azman's November
 * sheet, where a whole-page read skipped the blank 22 Nov row and every row
 * after it slid up one day (22 Nov got 23 Nov's times, and 29 Nov was lost).
 * A read that must list blank rows and label every row cannot quietly lose
 * one, and when it does, the labels stop being consecutive and the row is
 * flagged instead of being plotted on the wrong day without a word.
 *
 * Pure: takes the model output, returns raw day objects keyed by day of the
 * month, in the same shape the whole-page read returns, for `normalizeOcr`.
 */
import { dayOfMonthFromKey } from "./timesheetHours";

export type RawDay = Record<string, unknown> & { _flags?: string[] };

/** One strip's answer: its rows in the order they appear. */
export type StripRead = { rows: unknown };

const text = (v: unknown) => String(v ?? "").trim();
const hasContent = (r: Record<string, unknown>) =>
  ["timeIn", "timeOut", "normal", "ot", "sunPh"].some((k) => text(r[k]) !== "");

/** The day after `d` in a month of up to 31 days, wrapping to 1. */
const follows = (prev: number, d: number) =>
  d === prev + 1 || (d === 1 && prev >= 28);

/**
 * Strip rows override the whole-page read for every day a strip shows,
 * including a blank row, which removes a day the whole-page read invented.
 * Days no strip shows keep the whole-page values.
 */
export function mergeStripRows(
  pageDays: Record<string, unknown> | null | undefined,
  strips: StripRead[],
): { days: Record<string, RawDay>; unplaced: string[]; stripDays: number } {
  const out: Record<string, RawDay> = {};
  for (const [k, v] of Object.entries(pageDays ?? {})) {
    const d = dayOfMonthFromKey(k);
    if (d != null && v && typeof v === "object") out[String(d)] = { ...(v as RawDay) };
  }

  const unplaced: string[] = [];
  // Every read of a day across the strips, in strip order.
  const reads = new Map<number, { row: RawDay; flags: string[] }[]>();
  for (const strip of strips) {
    const rows = Array.isArray(strip?.rows) ? (strip.rows as unknown[]) : [];
    let prev: number | null = null;
    for (const item of rows) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const label = text(row["label"] ?? row["date"] ?? row["day"]);
      const d = dayOfMonthFromKey(label);
      if (d == null) {
        if (label) unplaced.push(label);
        continue;
      }
      const flags: string[] = [];
      if (prev != null && !follows(prev, d))
        flags.push(
          `The close-up read jumps from day ${prev} to day ${d} here. Check this row is on the right date.`,
        );
      prev = d;
      const list = reads.get(d) ?? [];
      list.push({ row: { ...row }, flags });
      reads.set(d, list);
    }
  }

  for (const [d, list] of reads) {
    // Prefer a read that has something in it; two strips that both show the
    // row should agree, and are flagged where they do not.
    const filled = list.filter((r) => hasContent(r.row));
    const chosen = filled[0] ?? list[0]!;
    const flags = [...chosen.flags];
    const other = filled.find(
      (r) =>
        r !== chosen &&
        (text(r.row["timeIn"]) !== text(chosen.row["timeIn"]) ||
          text(r.row["timeOut"]) !== text(chosen.row["timeOut"])),
    );
    if (other)
      flags.push(
        `Two close-up reads of this row disagree (${text(chosen.row["timeIn"]) || "-"} to ${text(chosen.row["timeOut"]) || "-"} vs ${text(other.row["timeIn"]) || "-"} to ${text(other.row["timeOut"]) || "-"}). Check it against the paper.`,
      );
    if (filled.length === 0 && list.length < 2 && out[String(d)] && hasContent(out[String(d)]!)) {
      // Blank in the only strip that shows it but filled on the whole page:
      // the strip is the closer look, but one blank read against one filled
      // read is worth a human glance rather than a silent drop.
      flags.push(
        "The close-up read shows this row blank; the whole-page read had times. Check the paper.",
      );
    }
    const { label: _label, date: _date, day: _day, ...values } = chosen.row;
    out[String(d)] = { ...values, ...(flags.length ? { _flags: flags } : {}) };
  }

  return { days: out, unplaced, stripDays: reads.size };
}
