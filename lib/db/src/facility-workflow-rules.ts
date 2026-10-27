/** Facility-only lifecycle; actor capabilities are enforced by the API. */
export const FACILITY_REQUEST_STATUSES = [
  "Submitted",
  "Under Review",
  "Awaiting Approval",
  "In Progress",
  "Completed",
  "Closed",
  "Rejected",
] as const;
export type FacilityRequestStatus = (typeof FACILITY_REQUEST_STATUSES)[number];
export interface FacilityStaffScope {
  userId: number;
  categories: string[];
  coordinate: boolean;
  process: boolean;
  close: boolean;
}
export function facilityTransitionError(
  current: FacilityRequestStatus,
  next: FacilityRequestStatus,
  approvalRequired: boolean,
  remarks: string,
): string | null {
  if (next === "Rejected") {
    if (current !== "Awaiting Approval") return "Only a request awaiting approval may be rejected.";
    return remarks.trim() ? null : "Rejection remarks are required.";
  }
  if (current === "Awaiting Approval" && next === "In Progress")
    return remarks.trim() ? null : "Approval remarks are required.";
  const expected: Partial<
    Record<FacilityRequestStatus, FacilityRequestStatus>
  > = {
    Submitted: "Under Review",
    "Under Review": approvalRequired ? "Awaiting Approval" : "In Progress",
    "In Progress": "Completed",
    Completed: "Closed",
  };
  if (expected[current] !== next)
    return "This status transition is not permitted.";
  if ((next === "Completed" || next === "Closed") && !remarks.trim())
    return "Completion and closure remarks are required.";
  return null;
}
