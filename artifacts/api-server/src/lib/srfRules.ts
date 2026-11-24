/**
 * Whether the field work on an SRF is finished.
 *
 * Two things can say so. The Job Completed flag is the direct statement,
 * but submitting the SRF is the same statement made downstream: an SRF
 * marked Complete or Returned has reached the client after the field work
 * finished. A return reopens the submission for correction. The Job
 * Completed flag can be blank on older SRFs that already reached the client.
 *
 * This is the server's copy of the rule — the client's lives in
 * data-app/src/lib/srf-stages.ts (isJobCompleted). The two must agree, or
 * a contract's own SRF list and the dashboard rollups disagree about the
 * same record. Nothing is written to the database off the back of it: the
 * Job Completed column keeps whatever a person put there.
 */
export function isJobCompleted(row: {
  jobCompleted?: string | null;
  srfSubmission?: string | null;
}): boolean {
  return (
    row.jobCompleted === "Yes" ||
    row.srfSubmission === "Complete" ||
    row.srfSubmission === "Returned"
  );
}

/** Only completed submissions without an SC date are waiting for SC. */
export function isAwaitingSc(row: {
  cancelled?: unknown;
  srfSubmission?: unknown;
  scSubmissionDate?: unknown;
}): boolean {
  return (
    row.cancelled !== true &&
    row.srfSubmission === "Complete" &&
    !(typeof row.scSubmissionDate === "string" && row.scSubmissionDate.trim())
  );
}

/**
 * Whether the field work on an SRF has actually begun.
 *
 * An SRF dated to start next month is booked, not running, and counting it
 * as On-Going overstates what is in the field today. A row with no start
 * date at all counts as started: there is nothing to say it has not, and
 * treating a blank as "future" would quietly empty the On-Going figure.
 *
 * Compared as "YYYY-MM-DD" strings, which is how dateStart is stored, so
 * there is no timezone in the comparison — a date is a calendar day here,
 * not an instant.
 */
export function hasStarted(
  row: { dateStart?: string | null },
  today: string = new Date().toISOString().slice(0, 10),
): boolean {
  const start = row.dateStart?.trim();
  if (!start) return true;
  return start <= today;
}

/**
 * Whether an SRF is inside its job window today: started, and its end date
 * not yet passed. The end date itself still counts, the same inclusive
 * reading as `hasStarted`. A blank end date has nothing to say the job is
 * over, so it counts as still running, the way a blank start counts as
 * started.
 */
export function isWithinJobPeriod(
  row: { dateStart?: string | null; dateEnd?: string | null },
  today: string = new Date().toISOString().slice(0, 10),
): boolean {
  if (!hasStarted(row, today)) return false;
  const end = row.dateEnd?.trim();
  return !end || end >= today;
}

/** Match the contract's Closed badge using all of its non-cancelled SRFs. */
export function closedContractIds(
  rows: {
    id: number;
    parentContractId: number | null;
    cancelled: boolean;
    srfSubmission: string | null;
    contractStartDate: string | null;
  }[],
): Set<number> {
  const allComplete = new Map<number, boolean>();
  for (const row of rows) {
    if (row.parentContractId == null || row.cancelled) continue;
    allComplete.set(
      row.parentContractId,
      (allComplete.get(row.parentContractId) ?? true) && row.srfSubmission === "Complete",
    );
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const closed = new Set<number>();
  for (const row of rows) {
    if (row.parentContractId != null || !allComplete.get(row.id)) continue;
    // The badge gives future start dates precedence and shows Pending.
    if (row.contractStartDate && new Date(row.contractStartDate) > today) continue;
    closed.add(row.id);
  }
  return closed;
}
