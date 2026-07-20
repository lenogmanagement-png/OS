// Contract-level lifecycle status — distinct from an individual SRF's own
// Ongoing/Closed/Cancelled status (see srf-stages.ts). This is about the
// parent contract as a whole:
//   Pending  — hasn't started yet (before its Contract Start Date)
//   Ongoing  — currently active, before its Contract End Date
//   Closing  — past its Contract End Date, but not every SRF under it is
//              closed yet (still wrapping up)
//   Closed   — every non-cancelled SRF under the contract is closed
export type ContractLifecycleStatus = "Pending" | "Ongoing" | "Closing" | "Closed";

export function contractLifecycleStatus(
  c: { contractStartDate?: string | null; contractEndDate?: string | null },
  allSrfsClosed: boolean | null, // null = no SRFs to judge by (or data not loaded) — falls back to date-only logic
): ContractLifecycleStatus {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const start = c.contractStartDate ? new Date(c.contractStartDate) : null;
  const end = c.contractEndDate ? new Date(c.contractEndDate) : null;

  if (start && !isNaN(start.getTime()) && start > today) return "Pending";
  if (allSrfsClosed) return "Closed";
  if (end && !isNaN(end.getTime()) && end < today) return "Closing";
  return "Ongoing";
}

export const CONTRACT_STATUS_COLORS: Record<ContractLifecycleStatus, string> = {
  Pending: "bg-slate-100 text-slate-700 border-slate-300",
  Ongoing: "bg-emerald-100 text-emerald-700 border-emerald-300",
  Closing: "bg-amber-100 text-amber-700 border-amber-300",
  Closed: "bg-red-100 text-red-700 border-red-300",
};