/**
 * Whether the field work on an SRF is finished.
 *
 * Two things can say so. The Job Completed flag is the direct statement,
 * but submitting the SRF is the same statement made downstream: an SRF
 * whose Submission Status is "Complete" has been closed out with the
 * client, which cannot happen before the job is done. In practice the flag
 * is often left untouched once the paperwork moves on, so reading only
 * that column reported finished jobs as still running.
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
  return row.jobCompleted === "Yes" || row.srfSubmission === "Complete";
}
