/** Existing printed ECS convention: year and a positive, at least 3-digit number. */
export function parseManualOurRef(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new Error("Our Ref must be text.");
  const ref = value.trim();
  if (!ref) return null;
  const match = /^LENOG\/HR-OL-ECS\/(\d{4})-(\d{3,})$/.exec(ref);
  const number = match ? Number(match[2]) : 0;
  if (
    !match ||
    !Number.isSafeInteger(number) ||
    number <= 0 ||
    String(number).padStart(3, "0") !== match[2]
  ) {
    throw new Error(
      "Use the existing Our Ref format, e.g. LENOG/HR-OL-ECS/2026-001.",
    );
  }
  return ref;
}

export class OfferReferenceConflict extends Error {
  constructor() {
    super(
      "Our Ref conflicts with an existing or reserved reference. Choose another reference; automatic numbering has not changed.",
    );
  }
}

export class OfferReferenceAllocationConflict extends OfferReferenceConflict {
  constructor() {
    super();
    this.message =
      "The next automatic internal reference conflicts with a saved manual reference. Creation is blocked to preserve numbering. HR must review this conflict through an approved correction process.";
  }
}

export function isReferenceUniqueViolation(error: unknown): boolean {
  const e = error as {
    code?: string;
    constraint?: string;
    cause?: unknown;
  } | null;
  return (
    !!e &&
    ((e.code === "23505" &&
      [
        "hr_offer_letters_manual_our_ref_unique",
        "hr_offer_letters_ref_year_ref_series_running_number_unique",
      ].includes(e.constraint ?? "")) ||
      (!!e.cause && isReferenceUniqueViolation(e.cause)))
  );
}
