# Universal Facility E-Form request integration

28 October 2026. Facility Management source work is complete and verified locally. Production enablement remains blocked by unverified runtime database targeting, missing schema on the saved production target, recovery/maintenance authorization and actual staff/approval configuration. No production migration, grant, deployment or historical backfill was performed.

## Availability cause and exact corrective action

The displayed message is produced by `ready()` in facilityRequestManagement.ts when `facilityWorkflowReady()` is false. This is an explicit schema check, not a frontend feature flag or a fallback permission grant. It requires all seven Phase 3 tables plus facility_request_workflows.approval_decision. Permission checks apply after readiness and remain unchanged.

Fresh read-only inspection confirms development has all 11 Facility tables. The saved production connection has only the four original tables and lacks the seven Phase 3 tables. Public production health returns 200 and anonymous management access returns 401; these do not reveal the deployed backend's actual database. The user-reported live message identifies a failed readiness gate, but the live target's specific missing structures cannot be independently enumerated without deployment binding access. No runtime configuration was changed or guessed.

The exact schema corrective action, once production safeguards and authorization are established, is to apply these existing reviewed scripts in order to the confirmed deployed database:

1. lib/db/migrations/20261027_facility_request_management.sql
2. lib/db/migrations/20261027_facility_request_approvals.sql

Do not substitute a global schema push, skip the second migration, disable the readiness check or grant broad permissions. Obtain a fresh recoverable backup of the verified target, restore-check it and account for subsequent writes before maintenance. Earlier empty-table archives are not a current recovery point: the saved production target now contains one template and one submission. Actual deployment authorization is still required. This task applied neither migration to an OPS database and changed no deployment/database environment variables.

## Corrective source changes

- `artifacts/api-server/src/routes/facilityWorkflow.ts`: registration uses the submission primary key with conflict-safe insertion. Only the transaction that creates the workflow emits its submission event. Retries preserve the original name/category/policy/intake snapshot and do not reset decisions or status.
- `artifacts/api-server/src/routes/facilityForms.ts`: legacy E-Form/booking-attachment submission now shares My Requests' user/template transaction-lock namespace and canonical visible-answer/snapshot/remark comparison. Identical submissions within the existing two-minute retry window reuse their original submission; retries return 200 with the same response record shape, and new submissions return 201. Ownership is session-derived. Published/required/conditional validation remains enforced.
- `artifacts/api-server/src/routes/facilityRequests.ts`: managed requests read their authoritative workflow name/category snapshots for details, search, filtering and sorting, consistent with Request Management even after a template is renamed or moved. Pre-workflow records retain the legacy fallback. Workflow status was already authoritative and remains so.
- `artifacts/api-server/src/routes/facilityRequestManagement.ts`: added validated template/requester/assignee and inclusive UTC submission-date filters; added requester-name search. Counts and status summaries use actual scoped request records. Summaries honor other active filters while showing every status. Dropdown choices derive solely from requests the caller may see, without exposing the global user directory.
- `artifacts/data-app/src/lib/facility-api.ts`: added optional typed filter-option metadata, preserving compatibility when an older backend omits it.
- `artifacts/data-app/src/pages/facility-request-management.tsx`: added template, requester, assignee and UTC date controls, query keys and reset behavior.
- New `artifacts/api-server/test-facility-universal.mjs` and `artifacts/data-app/test-facility-universal.mjs`: guarded loopback-only regressions across multiple templates and all categories.

Prior category-label changes and all pre-existing uncommitted source/reports were retained. No unrelated module, global navigation, SSO or permission source was changed.

## Universal behavior

Both existing submission entry points invoke the same registration helper inside the original submission transaction. No template ID, form name, requester or request reference is hardcoded in runtime logic. Every newly submitted Published template under Transport, Logistics, Office Procurement or Facility Booking is eligible when workflow schema readiness passes. Future templates require no coding: request directory filter options include them after their first authorized-scope submission.

The original submission is reused; FM references continue deriving from its ID. One workflow owns status, assignment, approval decision, completion and closure. Existing backend transition rules, required decision/completion/closure remarks and per-template optional approval snapshots remain enforced. No form submission alone reserves a resource. Booking attachment relationships, one-primary-reservation rules, clash serialization and completed-booking protections remain intact.

Duplicate submission detection uses the existing two-minute identical-answer retry policy; it is not permanent deduplication of all intentionally repeated answers. Workflow uniqueness and conflict-safe registration apply for the lifetime of a submission.

## Historical records and environment state

At this run's read-only inspection:

| Target | Schema | Facility records | Authority/configuration |
| --- | --- | --- | --- |
| Development DATABASE_URL | All 11 tables | 0 templates/submissions/bookings/resources | 0 staff, approvers, authorities and form policies |
| Saved PROD_DATABASE_URL target | Four original tables; seven missing | 1 template, 1 submission; 0 resources/bookings | Phase 3 tables absent |
| Actual published runtime target | Binding unverified | Unknown independently | Unknown independently |

No existing submission was backfilled or edited. The saved target's one historical submission is currently unenrolled. Migration alone intentionally does not register old submissions. A separately authorized backfill must inventory eligible original IDs, retain answers/snapshots and relationships, explicitly decide historical policy/category treatment, and enroll idempotently without fabricating prior decisions or processing history. That is a separate decision, not a silent change in this implementation.

Development's schema is enabled, but no actual staff or approval grants were inserted. The production copy cannot support Request Management until migrated. Full operation was verified using synthetic configured identities only on an isolated local database/API; this does not activate Adam/Faiq or establish real production access. The existing development application processes were not restarted.

## Executed verification

All listed final results were executed during this task:

| Suite | Final result |
| --- | --- |
| E-Form backend | 11 passed |
| My Requests backend | 12 passed |
| Existing real API/PostgreSQL workflow, booking and approval regression | 13 reported passed, including parent |
| New universal real API/PostgreSQL regression | 8 passed |
| Backend access regression | 8 passed |
| E-Form browser regression | 8 passed |
| My Requests browser regression | 9 passed |
| Existing real API Request Management/Manage Approvers/booking browser regression | 11 passed |
| New universal real API browser regression | 5 passed |
| Production-schema populated migration/constraint/replay suite | 4 reported passed, including parent |
| Full workspace TypeScript | Passed |
| API production build | Passed |
| Frontend production build | Passed, retaining nonfatal existing sourcemap/bundle-size warnings |
| Whitespace check | Passed |

The new API suite creates two templates per category, races requests through both intake APIs, and verifies exactly one original submission/workflow/submission event, matching references and answers, employee isolation, authorized queue scope, all new filters/counts, assignment and lifecycle synchronization through Closed, preserved historical submissions, no implicit bookings, and old/new policy snapshots after editing a template. It also calls the real registration helper concurrently after the template/policy changes to prove the original workflow and single submission event survive.

The new browser suite checks multiple templates in both dashboards in all four categories, matching status/answers, new filters, and creating/submitting a future template through the real browser/API. One intermediate run had a test expectation failure: after a policy-change test added a second valid submission, the test still expected one result from a template-only filter. The harness now selects the specific reference too; the initial log is retained as browser-universal-initial.txt. No application failure was concealed.

Phase 1/2 browser tests use intercepted APIs; workflow and universal browser/API tests use real disposable loopback services and synthetic identities. No real users or submission records were copied into test databases. Only schema was restored. These tests do not replace authenticated production acceptance.

## Remaining release requirements

1. Confirm the active deployment's effective database binding using authorized Replit runtime evidence, not the saved connection alone.
2. Verify a fresh recoverable backup of that target and obtain production maintenance authorization; run only the two reviewed Facility SQL scripts in order.
3. Configure explicitly authorized Facility staff and per-template approval policy. Approval defaults to not required where no policy exists. Establish valid initial delegation for Adam and designate Faiq through Manage Approvers when authorized; no role-based bootstrap or self-grant is permitted.
4. Decide the one historical submission's backfill separately after confirming its actual target and eligibility.
5. Obtain explicit code publishing authorization and perform real authenticated employee/staff/approver production smoke checks after the approved deployment/schema/configuration steps.

Production Request Management is not claimed operational. **NOT READY FOR PRODUCTION ENABLEMENT — SPECIFIC ACTION REQUIRED.**
