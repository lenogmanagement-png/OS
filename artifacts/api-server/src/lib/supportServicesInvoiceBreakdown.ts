/** Sum saved invoice amounts; callers supply invoice lines only. */
export function supportServicesInvoiceBreakdown(
  lines: readonly { rateType: string | null; totalAmount: string | number | null }[],
) {
  if (!lines.length) return null;
  const totals = { overtimeAndTraining: 0, basicSalary: 0, managementFee: 0 };
  for (const line of lines) {
    const rate = (line.rateType ?? "").trim().toLowerCase();
    const amount = Number(line.totalAmount) || 0;
    if (["normal ot hours", "sun/ph ot hours", "monthly training allocation"].includes(rate)) {
      totals.overtimeAndTraining += amount;
    } else if (rate === "basic salary") {
      totals.basicSalary += amount;
    } else if (["monthly management fee", "management fee"].includes(rate)) {
      totals.managementFee += amount;
    }
  }
  return {
    overtimeAndTraining: Math.round(totals.overtimeAndTraining * 100) / 100,
    basicSalary: Math.round(totals.basicSalary * 100) / 100,
    managementFee: Math.round(totals.managementFee * 100) / 100,
  };
}
