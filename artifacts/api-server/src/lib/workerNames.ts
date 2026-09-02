/**
 * Deciding whether two written names are the same person.
 *
 * Lives here, beside `statutoryTables.ts`, for the same reason that one does:
 * more than one module has to reach the same answer for the same worker. The
 * payroll OCR import matches a name off a PDF against the manpower roster;
 * the Support Services claim matches the worker name the quotation carried
 * against that same roster. If those two disagreed, a figure could arrive on
 * a claim for one person and a payroll row for another.
 *
 * Names are compared on their *tokens*, never as strings: a payroll report
 * prints "BIN"/"A/L" and honorifics that the roster does not, prints given
 * and family names in either order, and differs by punctuation and spacing
 * far more often than by spelling.
 */

/** Honorifics carry no identity and appear on one document but not the other. */
const TITLES = new Set([
  "mr",
  "mrs",
  "ms",
  "en",
  "encik",
  "puan",
  "pn",
  "cik",
  "tuan",
]);

export function nameTokens(name: string | null | undefined): string[] {
  return (name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !TITLES.has(t));
}

/** Order-independent identity for a name, for exact comparison. */
export const nameKey = (name: string | null | undefined): string =>
  [...nameTokens(name)].sort().join(" ");

export const digitsOnly = (v: string | null | undefined): string =>
  (v ?? "").replace(/\D/g, "");

/**
 * Every token of the shorter name present in the longer one.
 *
 * Requires at least two tokens to agree, so a lone common given name never
 * matches — "Ahmad" appearing on both documents is not evidence they are the
 * same Ahmad.
 */
export function namesOverlap(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const at = nameTokens(a);
  const bt = nameTokens(b);
  if (at.length === 0 || bt.length === 0) return false;
  const [short, long] = at.length <= bt.length ? [at, bt] : [bt, at];
  if (short.length < 2) return false;
  return short.every((t) => long.includes(t));
}
