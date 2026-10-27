# Facility Management Phase 3 — final implementation and publishing assessment

2026-10-27. This report supersedes the blocker assessment in the earlier recovery report; that report and its evidence remain preserved.

**NOT READY FOR PUBLISHING.** Safe Facility implementation is complete and its tests pass. Production approval-configuration authority has not been independently established, live LENOG SSO/production configuration have not been exercised, and the wider browser regression suite has three failures that also reproduce on the committed baseline. Nothing was published and no existing database was migrated.

## Blocker disposition

| Blocker | Status | Result |
| --- | --- | --- |
| A. Approval authority | **Unresolved operational prerequisite; implementation complete** | Explicit category-scoped approvers, secure configuration UI/API, revocation and audited decisions are implemented. Configuration defaults locked: no verified existing authority was supplied or inferred. There are no default approvers, seeded authorities, new global roles, or automatic approvals. |
| B. Migration/booking compatibility | **Resolved in isolated verification** | Legacy attachments can create reservations without staff elevation. Pending approval cannot be bypassed by confirming or completing a booking. Populated-schema upgrade, FK, replay, concurrent-reservation and recovery checks pass. |
| C. My Requests lifecycle integration | **Resolved** | Managed request status drives counts, filters, sorting and details. Historical submissions retain their records and legacy booking status. Ownership and duplicate protection remain intact. |

## Completed functions

- Request dashboard/directory, search, category/status filters, assignment filtering, sorting and pagination.
- Review, assignment to authorized processors, optional approval, In Progress, completion remarks and closure remarks.
- Only explicitly mapped approvers may approve/reject in their configured categories. Generic super-admin/staff access does not confer approval authority. Rejection and approval both require remarks and record actor ID, decision, timestamp and employee-visible audit event.
- Backend transition validation, request locks and revision checks prevent skips, stale decisions, concurrent conflicting decisions and reopening closed requests.
- Employee-owned submission/tracking, stable references, immutable historical question snapshots, request history, internal/employee-visible comments, and concurrent duplicate-submission prevention.
- Booking attachments and relationships remain on the original submission/booking tables. Each managed request has at most one primary reservation. Resource row locks serialize clash checks, including concurrent confirmed reservations.
- Request completion checks the reservation end time and completes an eligible reservation transactionally. Direct booking completion cannot bypass request remarks/history. Completed reservations cannot be modified/reopened.
- Form publishing, validation, conditional fields, historical rendering and Facility-local navigation remain covered by regression tests.

## Approval configuration trust boundary

Existing Process Ownership drives notifications; it was not treated as proof of approval-configuration authority. Display names, departments and generic administrator status are not authorization inputs.

`facility_approval_configuration_authorities` records an independently verified **existing** authority, its evidence reference, a separate verifier and verification time. It is empty by default and has no bootstrap/create/update endpoint. The application never elevates an account or manufactures evidence. Without an enabled evidence record and existing Facility write access, approver configuration is denied, including to super admins. All actual approver grants/revocations go through the Facility API with mandatory remarks and configuration audit events. Evidence verification is an external governance prerequisite, not something code can infer from a user ID.

An independently authorized operator must first identify and verify the existing authority and its evidence. Any evidence entry must reflect that determination through a reviewed maintenance process, not be inserted merely to unlock the screen. No such production operation was performed here. The test authority records exist only in guarded disposable fixtures. Existing Facility administrators can still configure ordinary staff responsibilities/form policies but receive no implicit approval rights.

## Booking compatibility behavior

Legacy booking-form submissions are marked with a server-derived `intake_channel='booking'` on the same workflow row. The owner can reserve and update the booking during intake without being promoted to Facility staff. This preserves the existing form-then-booking flow and its `form_submission_id` relationship.

Reservation state and request lifecycle serve different purposes. A Pending reservation can hold a resource while an approval-required request is reviewed; it cannot be confirmed or fulfilled until explicitly approved. A non-approval booking intake may reserve/confirm the resource before operational review. Neither path advances the request lifecycle or bypasses Request Management completion. Ordinary My Requests submissions do not acquire the booking-intake exception. Once processing starts, mapped staff manage the reservation. Other employees cannot use the intake-owner exception.

## Files changed in this consolidated task

- `artifacts/api-server/src/routes/facilityWorkflow.ts`: readiness/version checks, booking intake, explicit approver/configuration authority lookup, audited approval/rejection and lifecycle validation.
- `artifacts/api-server/src/routes/facilityRequestManagement.ts`: restricted approver configuration, queue/detail access for designated approvers, scoped queue predicates and audit writes. Disabled/unavailable mapped approvers remain visible for revocation.
- `artifacts/api-server/src/routes/facilityBookingOperations.ts`: owner booking-intake compatibility, approval confirmation guard, completed-reservation retention and existing transactional clash protection.
- `artifacts/api-server/src/routes/facilityForms.ts`: server-derived legacy booking intake channel.
- `artifacts/api-server/src/routes/facilityRequests.ts`: authoritative workflow status in owned directory queries/counts/filters/sort/details, with pre-migration/legacy fallback.
- `lib/db/src/facility-workflow-rules.ts`: approval/rejection transitions and mandatory decision remarks.
- `lib/db/src/schema/facility.ts`: Facility approval configuration evidence, approver mappings, intake/decision fields and constraints.
- `lib/db/migrations/20261027_facility_request_approvals.sql`: new follow-up migration.
- `artifacts/data-app/src/lib/facility-api.ts`: lifecycle/decision/configuration API contracts.
- `artifacts/data-app/src/pages/facility-my-requests.tsx`: lifecycle statistics/filters and a single authoritative row status.
- `artifacts/data-app/src/pages/facility-request-management.tsx`: approver queue, decision controls, restricted configuration, rejection counts and updated notices.
- `artifacts/api-server/src/routes/facilityRequests.test.ts`: obsolete rejection of the now-supported In Progress filter replaced with a genuinely invalid status.
- `artifacts/api-server/test-facility-workflow.mjs`: real DB/API approval, revocation, scope, spoofing, concurrency, lifecycle, booking and summary regressions.
- `artifacts/api-server/test-facility-migrations.mjs`: new populated-baseline upgrade, preservation, FK, constraint and replay tests.
- `artifacts/data-app/test-facility-request-management.mjs`: ten real API browser scenarios including decisions, configuration restrictions, mobile lifecycle filtering and real booking attachments.
- This final report and adjacent evidence files.

All previously staged, unstaged and untracked work remains. No global sidebar/navigation, authentication/SSO, global permission rules, unrelated OPS module source, or Phase 4 implementation was changed. The inherited `App.tsx` Facility route registrations were retained without editing during this task. The new SQL file is marked intent-to-add so it remains reviewable despite the repository's blanket SQL-dump ignore rule; that rule was not changed.

## Migration details and safety

Apply the existing `20261027_facility_request_management.sql` first, then `20261027_facility_request_approvals.sql`. Application startup never runs either migration. No schema push was performed.

The follow-up adds two Facility tables and nullable decision fields plus an intake channel to the workflow table. It replaces only the Facility approval check constraint so explicitly approved requests can progress, and adds a decision-consistency check. It drops no table or column, renames nothing, truncates nothing and backfills no submission/decision/authority. Existing pending decisions stay pending; existing completion/closure data remains intact. FK references retain users, submissions, bookings and configured audit authority records rather than silently orphaning them.

The readiness check keeps earlier functionality available until all required approval tables/columns are present. The new schema and API are intended to release together with the frontend. Do not use a broad `drizzle-kit push` as a substitute for the reviewed SQL.

Tests used PostgreSQL 16 at loopback port 55439 with databases named `facility_phase3_*`. The baseline was a schema-only snapshot of the configured existing Facility/users/sessions tables; all populated records were synthetic. A separate upgrade database exercised the original Phase 3 schema with existing Closed and Awaiting Approval workflows before applying the follow-up migration. Data/relationships survived, and applying both migration scripts again preserved workflow state and empty authority defaults. Invalid FKs, missing approval metadata, approval bypasses and self-verification evidence failed constraints.

A disposable dump/restore check compared every Facility row across all eleven Facility tables and passed. This demonstrates the local recovery method only: a production backup, restore target, retention policy and independent restore verification still need confirmation before any production migration. No destructive down migration is supplied. After live Phase 3 writes, do not roll back to an older booking API that lacks workflow safeguards. Prefer a forward fix; if recovery is required, use a protected restore target and reconcile post-backup writes before any cutover. Do not overwrite current records from a backup.

## Executed verification

| Check | Result | Evidence |
| --- | --- | --- |
| Backend e-form suite | 11 pass | `backend-forms.txt` |
| Backend My Requests suite | 12 pass | `backend-my-requests.txt` |
| Real PostgreSQL/API Phase 3 suite | 11 subtests + parent pass (12 reported) | `backend-workflow.txt` |
| Populated migration suite | 3 subtests + parent pass (4 reported) | `migration-tests.txt` |
| Backend access-control regression | 8 pass | `backend-access-control.txt` |
| E-Form browser suite | 8 pass | `browser-eforms.txt` |
| My Requests browser suite | 9 pass | `browser-my-requests.txt` |
| Real API Phase 3/browser suite | 10 pass | `browser-workflow.txt` |
| Full workspace TypeScript | Pass | `typecheck.txt` |
| Final frontend TypeScript | Pass | `web-typecheck.txt` |
| API production build | Pass | `api-build.txt` |
| Frontend production build | Pass | `web-build.txt` |
| Disposable backup/restore comparison | Pass | `recovery-check.txt` |
| Wider OPS access-control browser suite | **10 pass, 3 fail** | `browser-access-control.txt` |
| Same wider suite against committed frontend baseline | **Same 10 pass, same 3 fail** | `browser-access-control-committed-baseline.txt` |
| Whitespace validation | `git diff --check` pass | Executed before handoff |

The wider suite failures are: Contract Management single-grant sidebar render timeout; periodic permission revalidation expectation; and the admin directory's Unassigned Department rendering expectation. All three reproduced when the four tracked frontend files changed by the inherited Facility work were loaded read-only from committed HEAD into a separate build. No working-tree files were replaced for this comparison. These are pre-existing failures in this test environment; their underlying causes were not diagnosed or changed outside the authorized Facility scope. Do not describe the overall browser regression result as passing.

Phase 1/2 browser suites intercept APIs; the Phase 3 browser suite uses real isolated APIs and synthetic session cookies against the production UI build. The broader access-control suites use isolated fixtures. Local session tests do not prove live LENOG SSO behavior. Build warnings remain for existing UI sourcemap locations and large chunks; production builds completed successfully.

## Production checks and remaining actions

- Obtain independent evidence of the existing person(s) authorized to manage Facility approvers. Record verified authority without changing global roles or creating default approvers, then have that authority explicitly designate category approvers. The current implementation correctly remains locked until this occurs.
- Independently verify the actual published environment's database/schema, protected backup and restore arrangements. Only the configured workspace database was inspected read-only; it still has the four original Facility tables and was not migrated. Its Facility tables were empty at inspection. This is not a statement about production contents.
- Confirm production LENOG issuer/client/redirect settings and perform actual employee, processor, approver and configuration-manager SSO checks. Current workspace variable presence is recorded without values in `environment-presence.txt`; published secret values and live identity claims were not verified.
- Confirm deployment uses the tested API/frontend artifacts, existing API/static route rewrites, and expected Facility business-time interpretation for booking completion. Existing artifact manifests were inspected without modification; `/api/healthz` matches the configured health route. The published routing and timezone still require a safe environment smoke check.
- Triage the three reproduced baseline browser failures through a separately authorized OPS maintenance scope before claiming a clean application-wide publishing check. No newly introduced Facility test failure remains.
- After those prerequisites, run an approved maintenance/staging migration and live SSO smoke/UAT, then request explicit deployment approval. No publishing was attempted here.

**NOT READY FOR PUBLISHING** — independently verified production approval-configuration authority is absent; production SSO/configuration and backup/rollout checks remain unverified; and three pre-existing wider browser regression failures remain outside this Facility-only task.
