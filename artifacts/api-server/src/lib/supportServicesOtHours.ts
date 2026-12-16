/**
 * OT hours for a Support Services invoice, read off the job completion
 * claim exactly as its Payroll Summary Report shows them.
 *
 * The claim stores OT as money (the month's OT cost), not hours. The report
 * works the hours back out of that amount, per worker:
 *   normal rate = Basic Salary ÷ 26 days ÷ 8 hours
 *   OT hours    = OT amount ÷ (normal rate × 1.5, or 2.0 on Sundays/PHs)
 * where Basic Salary is the salary as keyed (before its deduction), the same
 * figure the report's "Normal Rate" is worked from. The invoice prints these
 * hours in its own column; they never change what the line bills.
 *
 * Kept in step with `otWorking` in the data app's
 * `support-services-payroll-summary.tsx` and the report route in
 * `routes/supportServicesClaims.ts` — the invoice and the report must never
 * show two different hour counts for the same claim.
 */

export const OT_HOURS_MULTIPLIERS: Record<string, number> = {
  "Normal OT Hours": 1.5,
  "Sun/PH OT Hours": 2.0,
};

/** Rounded to 2 decimals, as the report prints them. Null without a salary. */
export function otHoursFromAmount(
  basicSalary: number,
  amount: number,
  multiplier: number,
): number | null {
  if (!(basicSalary > 0)) return null;
  const rate = basicSalary / 26 / 8;
  return Math.round((amount / (rate * multiplier)) * 100) / 100;
}

type ClaimLineForHours = {
  workerName: string | null;
  rateType: string;
  totalPrice: number;
  basicGross: number | null;
};

/**
 * Each claim line's OT hours, in the same order: a number on the two OT rate
 * types (null when the worker has no Basic Salary to work a rate from), and
 * null on every other rate type. Workers are grouped by name as written, the
 * way the Payroll Summary Report groups its rows.
 */
export function otHoursForClaimLines(lines: readonly ClaimLineForHours[]): (number | null)[] {
  const basicByWorker = new Map<string, number>();
  for (const l of lines) {
    if (l.rateType !== "Basic Salary") continue;
    const w = l.workerName ?? "—";
    basicByWorker.set(w, (basicByWorker.get(w) ?? 0) + (l.basicGross ?? l.totalPrice));
  }
  return lines.map((l) => {
    const multiplier = OT_HOURS_MULTIPLIERS[l.rateType];
    if (multiplier == null) return null;
    return otHoursFromAmount(basicByWorker.get(l.workerName ?? "—") ?? 0, l.totalPrice, multiplier);
  });
}
