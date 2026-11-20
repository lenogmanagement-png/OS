import { test } from "node:test";
import assert from "node:assert/strict";
import { supportServicesInvoiceBreakdown } from "./supportServicesInvoiceBreakdown";

test("combines invoice OT and training across workers without including statutory costs", () => {
  const line = (rateType: string | null, totalAmount: string | number | null) => ({ rateType, totalAmount });
  assert.deepEqual(supportServicesInvoiceBreakdown([
    line("Normal OT Hours", "100.10"),
    line("Sun/PH OT Hours", "200.20"),
    line("Monthly Training Allocation", "30.30"),
    line("Normal OT Hours", "50.15"),
    line("Basic Salary", "2000"),
    line("Basic Salary", "3000"),
    line("Monthly Management Fee", "400"),
    line("Management Fee", "100"),
    line("Statutory Contribution", "999"),
    line(null, null),
  ]), { overtimeAndTraining: 380.75, basicSalary: 5000, managementFee: 500 });
});

test("missing invoice is blank, while an invoice with no matching charges has zero totals", () => {
  assert.equal(supportServicesInvoiceBreakdown([]), null);
  assert.deepEqual(supportServicesInvoiceBreakdown([
    { rateType: "Statutory Contribution", totalAmount: "200" },
  ]), { overtimeAndTraining: 0, basicSalary: 0, managementFee: 0 });
});
