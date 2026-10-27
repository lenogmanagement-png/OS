# Facility Management Phase 3 recovery report

Verified on 2026-10-27. **Phase 3 is not ready for full acceptance or deployment.** The implemented non-approval lifecycle passes verification in isolation, but approval authority remains undefined and enabling the migration changes the existing booking attachment flow. Per the recovery instructions, those decisions and the existing database were left untouched.

## Recoverable interruption point

The session began with 8 staged/unstaged tracked paths and 18 untracked Facility paths. The working tree already contained Phase 1 form enhancements, Phase 2 My Requests, and most Phase 3 backend/UI code, tests, and an additive SQL migration. All of that work was retained.

Read-only inspection of the configured database found the four existing Facility tables (`facility_resources`, `facility_bookings`, `facility_form_templates`, `facility_form_submissions`) and none of the five Phase 3 tables. Thus Phase 3 existed in source but was not enabled in this database. Its readiness check returns a controlled unavailable response while earlier functionality remains available.

No prior test-result artifacts or running test process were found. Existing Vite/API development processes were running and were not restarted or terminated. There is insufficient evidence to identify the previous session's exact final command or whether a particular prior test was interrupted. The recoverable boundary is implementation present, migration unapplied, verification unproven. All results below were obtained during this recovery.

## Implemented and verified functionality

- Phase 1: enhanced form builder and renderer, validation and conditional visibility, stable field keys, historical question snapshots, publishing restrictions, and booking form rendering.
- Phase 2: owned request directory, search/sort/pagination, published-form submission, duplicate submission protection, ownership restrictions, historical details, and view-only restrictions.
- Phase 3: Facility-local queue, category and assignment scopes, filters and summary counts, explicit staff responsibility configuration, per-form approval policy snapshots, assignments, revision checks, and concurrent-update protection.
- Non-approval lifecycle: Submitted → Under Review → In Progress → Completed → Closed; processing requires assignment, and completion/closure require remarks and the configured capability.
- Approval restrictions: requests requiring approval reach Awaiting Approval and cannot advance or be rejected through substitute staff or super-admin authority. Changing the form policy does not alter an existing request's captured policy.
- Audit: assignment/status/reservation events, actor identity, employee-visible and internal comments, configuration audit events, and retention of managed requests/reservations.
- Reservation integration: serialized clash checks, one primary reservation per managed request, safe identical retries, attachment retention, and workflow completion of eligible past reservations.

## Changes made during recovery

Only these pre-existing untracked implementation/test files were edited:

1. `artifacts/api-server/src/routes/facilityBookingOperations.ts`: block direct completion of a managed booking through Booking System, so Request Management records completion remarks/history and checks booked time; prohibit changing the reservation after its request is Completed. Existing Closed protection remains in place. Unmanaged booking behavior is unchanged by these guards.
2. `artifacts/api-server/test-facility-workflow.mjs`: verify that an assigned processor cannot bypass request completion through a booking PATCH and that a coordinator cannot reopen a completed request's reservation.

This report and the adjacent verification logs were added. No other inherited source changes were rewritten, discarded, committed, or reset.

For review, the complete inherited Facility change inventory is:

- API: `src/routes/facilityBookings.ts`, `facilityForms.ts`, `facilityBookingOperations.ts`, `facilityRequestManagement.ts`, `facilityRequests.ts`, `facilityWorkflow.ts`, `facilityForms.test.ts`, and `facilityRequests.test.ts` under `artifacts/api-server`; plus `test-facility-forms.mjs`, `test-facility-requests.mjs`, and `test-facility-workflow.mjs`.
- UI: `artifacts/data-app/src/App.tsx`, `src/lib/facility-api.ts`, pages `facility-bookings.tsx`, `facility-eforms.tsx`, `facility-my-requests.tsx`, and `facility-request-management.tsx`; components `facility-form-renderer.tsx` and `facility-navigation.tsx`; and the three `test-facility-*.mjs` browser scripts.
- DB: `lib/db/src/schema/facility.ts`, `lib/db/src/facility-form-rules.ts`, `lib/db/src/facility-workflow-rules.ts`, and `lib/db/migrations/20261027_facility_request_management.sql`.

Global navigation, authentication, global permissions, unrelated OPS module source, and Phase 4 were not modified during recovery. The inherited `App.tsx` change registers Facility pages.

## Database migration

`lib/db/migrations/20261027_facility_request_management.sql` creates five Facility tables and three indexes in a transaction: staff responsibilities, form workflow policies, request workflows, request events, and configuration events. It contains no record backfill, staff grants, or approval grants. It was not edited during recovery.

The migration successfully applied to a new disposable PostgreSQL 16 database at loopback port 55439, named `facility_phase3_resume`. The baseline was a schema-only snapshot of the existing Facility, users, and sessions tables; no existing user/business records or sessions were copied. Test accounts, sessions, forms, bookings, and workflows were created only in that disposable database. No schema push or migration was run against the configured existing database.

**Do not apply this migration to the existing environment yet:** its activation exposes the booking compatibility blocker below. Successful SQL execution alone does not establish rollout safety.

## Verification results

| Check | Result | Evidence |
| --- | --- | --- |
| Full workspace TypeScript check | Pass | `typecheck.txt` |
| API TypeScript after final fix | Pass | `api-typecheck-final.txt` |
| API production build after final fix | Pass | `api-build.txt` |
| UI production build | Pass | `web-build.txt` |
| Backend Phase 1 form regression | 11 pass | `backend-forms.txt` |
| Backend Phase 2 My Requests regression | 12 pass | `backend-requests.txt` |
| Real PostgreSQL/API Phase 3 suite after fix | 7 subtests plus parent pass (8 reported) | `backend-workflow.txt` |
| Phase 1 browser suite | 8 pass | `browser-eforms.txt` |
| Phase 2 browser suite | 9 pass | `browser-myrequests.txt` |
| Phase 3 real API browser suite after fix | 6 pass | `browser-workflow.txt` |
| SQL migration on disposable baseline | Pass | `isolated-migration.txt` |
| Whitespace/error check | `git diff --check` pass | Executed during recovery |
| Legacy attachment flow with migration enabled | **Compatibility failure reproduced** | Reproduction below |

Backend form/request regression suites use isolated database doubles. Phase 1/2 browser suites intercept API calls; they do not establish real database integration compatibility. Phase 3 integration and browser suites use real isolated services and test sessions. Browser checks ran with Playwright Chromium against the production UI build. The final Phase 3 browser run targeted the backend containing the completion guards.

The frontend build reported sourcemap-location warnings in existing UI components and large bundle warnings; it completed successfully. No deployment was performed.

## Blockers and unfinished functionality

1. **Unresolved approval authority.** No authorized approver mapping exists in the implementation. Approval/rejection remain intentionally disabled. The migration's approval constraint also prevents approval-required requests from progressing to In Progress/Completed/Closed. Enabling approval requires an explicit business mapping and a separately reviewed schema/workflow change; no approver was inferred from role or staff responsibility.
2. **Existing Booking System attachment conflict after migration.** In the isolated database, POSTing a published booking template and then its `/facility/form-submissions` attachment both returned 201. Creating the booking with that new submission returned 403 for an ordinary Facility writer because enrollment now requires explicit staff scope. A mapped coordinator attempting the same booking received 409: `Start processing this request before managing its reservation.` The attached form was already recorded as Submitted. The old direct attachment-and-booking sequence therefore fails once the migration is enabled. Unattached bookings still pass clash/concurrency/back-to-back checks. No routing/enrollment policy was guessed to resolve this conflict; this is a migration activation blocker.
3. **My Requests summary/filter integration is partial.** Workflow state and history appear in request rows/details, but the existing dashboard cards and status filter still use linked booking status. The In Progress card remains unavailable even though Phase 3 can track that state. The page still contains the earlier explanation that other submissions lack processing status. This needs finishing once the rollout/enrollment policy is settled.
4. **Operational configuration is absent in the existing environment.** No Facility staff responsibilities or per-form policies were seeded or changed there. An authorized operator must configure these explicitly after an agreed rollout. Historical submissions are deliberately not backfilled.

## Acceptance readiness and handoff

The non-approval request lifecycle is suitable for focused UAT in an isolated environment. **Full Phase 3 acceptance and deployment readiness are blocked**, and existing booking operations cannot yet be certified unaffected after migration activation. Preserve the current environment until the approval mapping and booking enrollment decision are supplied, then finish the My Requests summary/filter integration and repeat real booking regression checks.

The recovery made no writes to existing database records, no deployment, and no changes to global authentication or permissions. Temporary test services were stopped after verification; the disposable database and fixture files remain under `/tmp` for local investigation and are not included in this report directory. Fixture session tokens and database connection strings are not copied into the evidence. Existing development processes remain running. Deployment requires the user's approval.
