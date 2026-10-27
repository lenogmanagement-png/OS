# Facility approval administrator and approver configuration

2026-10-27. Manage Approvers implementation and isolated verification are complete. **Neither requested production assignment was activated**, because independent organizational authorization remains unverified. No production migration, identity/role change or publishing occurred.

## Existing account verification and activation status

Read-only production queries matched the supplied emails to unique existing approved accounts:

| Account | OPS user ID | Existing role and position | Requested Facility authority | Activated |
| --- | --- | --- | --- | --- |
| Adam Fabian Evaritus, adam@lenog.com.my | **100027** | `super_admin`; OEBT Executive | Approval Configuration Administrator | **No** |
| Muhammad Fa'iq Aim Bin Jusnih, faiq@lenog.com.my | **2** | `super_admin`; Asst. Operation Manager; Operation | Designated Approver for Transport, Logistics, Office Procurement and Facility Booking | **No** |

Identity verification does not establish the requested independent authority. Production still lacks the Phase 3 authority/approver configuration tables, and no supporting delegation/policy reference or independent verifier was found in the available records. No user was impersonated and no existing session was reused to test their access.

**Missing authorization:** provide the organizational policy/delegation reference, authorizing person's existing authority and independent verifier's existing OPS user ID confirming Adam's right to administer approver assignments. Also provide the authorized designation of Faiq for all four categories, with its reference/date. The administrator evidence must be independently verified; neither person's Super Admin status establishes it. The supplied selection of accounts remains conditional on this verification and was not treated as proof of that condition.

Following verification, the previously reviewed migrations and approved initial evidence/configuration steps remain necessary before real account access can be tested. This task neither ran those production migrations nor inserted authority/approver records. Adam receives no automatic request-approval rights; Faiq receives no automatic configuration-management rights.

## Manage Approvers functionality

- A dedicated **Manage Approvers** entry within Facility Request Management opens the existing Facility settings dialog for independently authorized configuration administrators.
- The existing approver list shows user identities/IDs, category scopes and enabled/disabled state. Accounts come from the existing OPS directory; the interface creates no accounts.
- **Add Approver**, category selection and **Save Changes** configure existing employees. **Remove Approver** disables the mapping while retaining its record and audit trail.
- **Replace Approver** transfers selected categories atomically to another employee, preserving the original approver's unselected categories and the replacement's existing enabled categories. Disabled historical category scopes are not silently reactivated.
- Pending requests resolve authorization from the current category configuration. Replacement does not rewrite submissions, workflow rows, prior approvals/rejections or request history. A decision already authorized and committed before replacement remains recorded; subsequent actions use the updated mapping.
- **Approval Configuration History** provides a restricted, read-only, paginated view with actor ID/name, timestamp, remarks and previous/current mappings or replacement details. It includes existing approver configuration events.
- Remarks are mandatory for changes. Stale UI saves/replacements return 409, and mutation controls disable while saving. Mapping timestamps advance monotonically for stale-edit checks.
- Administrator self-grants are rejected by the backend and excluded from the directory picker. Generic Admin/Superadmin, staff and designated approvers cannot modify mappings or read restricted configuration history without independent configuration authority.

Approval/rejection still requires an explicitly enabled category mapping, an approval-required request awaiting approval and decision remarks. The existing backend transition, actor/timestamp and audit controls remain in force. No individual name, email or real user ID is hardcoded in application logic.

Future ordinary approver changes use this interface after the initial verified configuration is established; they require neither code changes nor Replit intervention. Removing the last category approver leaves pending requests awaiting another valid designation; it never causes automatic approval or substitution. Use atomic replacement when uninterrupted category coverage is needed.

## Files changed in this task

- `artifacts/api-server/src/routes/facilityRequestManagement.ts`: self-grant prevention, stale-edit protection, atomic category replacement and restricted paginated configuration history.
- `artifacts/data-app/src/lib/facility-api.ts`: mapping timestamp, replacement and history API contracts.
- `artifacts/data-app/src/pages/facility-request-management.tsx`: Manage Approvers entry/list, add/remove/replace/category controls and configuration history.
- `artifacts/api-server/test-facility-workflow.mjs`: explicit Super Admin capability separation, self-grant denial, replacement, stale edits, pending authorization transfer and immutable decision/history assertions.
- `artifacts/data-app/test-facility-request-management.mjs`: updated save labels and real API/browser add/replace/remove/history regression.
- This report and adjacent evidence files.

No new migration or schema change is needed for these additions: they use the existing Phase 3 approver and configuration-audit tables. Previously staged, unstaged and untracked work was retained. No global role definition, authentication/SSO, sidebar/navigation, unrelated permission/table/module source or historical production record was modified.

## Executed verification

| Check | Result | Evidence |
| --- | --- | --- |
| Real PostgreSQL/API Facility workflow suite | 12 subtests plus parent pass, **13 reported** | `backend-workflow.txt` |
| Backend E-Form suite | **11 pass** | `backend-forms.txt` |
| Backend My Requests suite | **12 pass** | `backend-my-requests.txt` |
| Backend OPS access-control regression | **8 pass** | `backend-access.txt` |
| Real API Request Management browser suite | **11 pass** | `browser-workflow.txt` |
| E-Form browser suite | **8 pass** | `browser-forms.txt` |
| My Requests browser suite | **9 pass** | `browser-my-requests.txt` |
| Full workspace TypeScript | **Pass** | `typecheck.txt` |
| API production build | **Pass** | `api-build.txt` |
| Frontend production build | **Pass** | `web-build.txt` |
| Whitespace validation | `git diff --check` **pass** | Executed before handoff |

The new backend scenario uses two synthetic existing-account fixtures with the same global Super Admin role, granting configuration authority to only one and request-approval scope to only the other. It verifies that the configuration administrator cannot approve requests, the designated approver cannot manage mappings/history, and an atomic category replacement transfers pending authorization without changing approved/rejected decisions or their history. Removed approvers lose transferred category access while retaining untransferred categories. Stale edits, self-grants and history mutation attempts fail.

The browser scenario adds an employee for four categories, replaces the employee through the directory, removes the replacement and reads each configuration change from the UI. It compares existing approval/rejection workflow and history snapshots before/after the changes. Existing request, booking attachment, completion/closure and mobile scenarios also pass.

All writes and synthetic identities in these tests are confined to the guarded disposable PostgreSQL database and local API. Phase 1/2 browser suites use API fixtures; the Request Management browser suite uses the real isolated API and production UI build. These results do not claim that Adam or Faiq signed in or gained production access. Existing build warnings for sourcemap locations and bundle size remain; builds completed successfully. The wider browser harness issues classified in the release report were not modified or represented as newly passing global tests.

## Handoff

The requested assignments remain inactive pending the independent authorization evidence above and approved initial production migration/configuration. No production roles, grants, users, submissions, bookings or history were changed. Only task-owned test services were stopped; existing development services remain running.

**No permissions activated. No deployment or publication performed.**
