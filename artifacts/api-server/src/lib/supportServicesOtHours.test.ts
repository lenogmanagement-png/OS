import { test } from "node:test";
import assert from "node:assert/strict";
import { otHoursForClaimLines, otHoursFromAmount } from "./supportServicesOtHours";

const line = (
  workerName: string | null,
  rateType: string,
  totalPrice: number,
  basicGross: number | null = null,
) => ({ workerName, rateType, totalPrice, basicGross });

test("works hours back from the OT amount at basic ÷ 26 ÷ 8 × multiplier", () => {
  // RM2,080 → RM10/h normal; 1.5x = RM15/h; RM150 = 10 h. 2.0x = RM20/h; RM90 = 4.5 h.
  assert.equal(otHoursFromAmount(2080, 150, 1.5), 10);
  assert.equal(otHoursFromAmount(2080, 90, 2.0), 4.5);
  assert.equal(otHoursFromAmount(2080, 0, 1.5), 0);
});

test("rounds to 2 decimals like the Payroll Summary Report", () => {
  // RM1,700 → 8.1730769/h; × 1.5 = 12.2596; RM150 ÷ 12.2596 = 12.2353 h
  assert.equal(otHoursFromAmount(1700, 150, 1.5), 12.24);
});

test("no Basic Salary means no rate, so no hours", () => {
  assert.equal(otHoursFromAmount(0, 150, 1.5), null);
});

test("per line: OT rows only, from each worker's own gross salary", () => {
  const hours = otHoursForClaimLines([
    // Gross 2080 with a 280 deduction: the rate still comes from 2080.
    line("Ali", "Basic Salary", 1800, 2080),
    line("Ali", "Monthly Management Fee", 300),
    line("Ali", "Normal OT Hours", 150),
    line("Ali", "Sun/PH OT Hours", 90),
    // Older line with no gross stored: its claimed amount is the salary.
    line("Siti", "Basic Salary", 4160),
    line("Siti", "Normal OT Hours", 600),
    line("Siti", "Monthly Training Allocation", 50),
    // No Basic Salary line at all.
    line("Raju", "Normal OT Hours", 100),
  ]);
  assert.deepEqual(hours, [null, null, 10, 4.5, null, 20, null, null]);
});
