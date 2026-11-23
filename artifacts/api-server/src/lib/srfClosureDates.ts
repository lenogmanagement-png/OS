type ClosureRecord = {
  srfClosureDate?: string | null;
  returnCloseDate?: string | null;
  srfClosedAt?: Date | null;
  srfSubmission?: string | null;
};

/** Keep the first closure; subsequent closure amendments belong to the return. */
export function applySrfClosureDates(
  existing: ClosureRecord,
  patch: Record<string, unknown>,
  today: string,
  now = new Date(),
): void {
  const original = existing.srfClosureDate?.trim();
  if ("returnCloseDate" in patch) {
    patch.returnCloseDate = String(patch.returnCloseDate ?? "").trim() || null;
  }
  // These timestamps are server-owned, including on ordinary form saves.
  delete patch.srfClosedAt;
  if (original && "srfClosureDate" in patch) {
    const amended = String(patch.srfClosureDate ?? "").trim();
    if (amended && amended !== original &&
        (!("returnCloseDate" in patch) || patch.returnCloseDate === existing.returnCloseDate)) {
      patch.returnCloseDate = amended;
    }
    delete patch.srfClosureDate;
  }

  const submission = "srfSubmission" in patch
    ? patch.srfSubmission
    : existing.srfSubmission;
  if (submission === "Complete" && existing.srfSubmission !== "Complete") {
    if (!existing.srfClosedAt) patch.srfClosedAt = now;
    if (!original) {
      if (!String(patch.srfClosureDate ?? "").trim()) patch.srfClosureDate = today;
    } else if (!("returnCloseDate" in patch) || patch.returnCloseDate === existing.returnCloseDate) {
      // A returned SRF closed again keeps its first date and dates the return.
      patch.returnCloseDate = today;
    }
  }
}
