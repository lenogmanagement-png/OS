/** API paths owned by Contract Management, relative to /api.
 * Used before route handlers, including multipart uploads. The authorization
 * suite inventories contract routers so a new path cannot silently bypass it.
 * Signatures/me, company pickers and statutory calculations are shared.
 */
export const CONTRACT_API_PATHS = [
  "/contracts", "/dashboard", "/attachments", "/timesheets",
  "/manpower-timesheets", "/mcs", "/manpower", "/manpower-planner",
  "/support-services-sor", "/support-services-claim", "/direct-sor",
  "/direct-sor-lines", "/quotation-running-numbers", "/sor", "/proposals",
  "/initial-quotations", "/contacts", "/workspace", "/document-revisions",
  "/transmittals",
];
