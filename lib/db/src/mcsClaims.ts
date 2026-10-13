import { z } from "zod";
import type { McsClaimLine, McsClaimSnapshot } from "./schema/timesheets";

const quantity = z.number().finite().nonnegative();
// Invoice quantity, duration and price columns all store two decimal places.
const invoiceNumber = quantity.refine(
  (value) => Math.abs(value * 100 - Math.round(value * 100)) < 0.000001,
  "Use no more than two decimal places for invoice quantities and rates.",
);
const lineSchema = z.object({
  workerName: z.string().trim().min(1),
  parentPosition: z.string(),
  itemCode: z.string().nullable().default(null),
  rateType: z.string().trim().min(1),
  qty: invoiceNumber,
  uom: z.string(),
  duration: invoiceNumber,
  durationUnit: z.string(),
  unitPrice: invoiceNumber,
});

export const claimOverridesSchema = z.record(
  z.string().regex(/^entry:\d+:(?:direct:\d+|fixed:[0-4])$/),
  quantity,
);

export function claimTotal(lines: McsClaimLine[]): number {
  const cents = lines.reduce(
    (sum, line) => sum + Math.round(line.qty * line.duration * line.unitPrice * 100),
    0,
  );
  return cents / 100;
}

export function parseClaim(body: unknown) {
  const claim = z.object({
    value: quantity,
    lines: z.array(lineSchema).min(1),
    claimOverrides: claimOverridesSchema.default({}),
  }).parse(body);
  const value = claimTotal(claim.lines);
  if (Math.abs(value - claim.value) > 0.005) {
    throw new Error("The Final Claim total does not match its line items. Reload and review the claim.");
  }
  return { ...claim, value };
}

/** Re-finalising a period replaces that period, while keeping every other one. */
export function combineClaims(snapshots: (McsClaimSnapshot | null)[]) {
  const lines = snapshots.flatMap((snapshot) => snapshot?.lines ?? []);
  return { lines, value: claimTotal(lines) };
}

/** Missing legacy lines may only be recovered from an exact existing breakdown. */
export function matchingLegacyLines(value: unknown, lines: McsClaimLine[]) {
  const parsed = z.array(lineSchema).safeParse(lines);
  const accepted = Number(value);
  if (
    value == null || !Number.isFinite(accepted) || !parsed.success ||
    parsed.data.length === 0 || Math.abs(claimTotal(parsed.data) - accepted) > 0.005
  ) return null;
  return parsed.data;
}
