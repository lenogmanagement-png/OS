/** Contract dates are optional, but supplied dates must form a valid period. */
export function manpowerContractPeriodError(
  start: unknown,
  end: unknown,
): string | null {
  for (const [label, value] of [
    ["start", start],
    ["end", end],
  ] as const) {
    if (value == null || value === "") continue;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return `Contract ${label} date must be a valid date (YYYY-MM-DD).`;
    }
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (
      value.startsWith("0000-") ||
      !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value
    ) {
      return `Contract ${label} date must be a valid date (YYYY-MM-DD).`;
    }
  }
  return start && end && String(end) < String(start)
    ? "Contract end date cannot be earlier than the contract start date."
    : null;
}
