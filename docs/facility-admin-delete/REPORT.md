# Facility Management administrative request deletion

Implemented locally on 2026-10-28. **Not deployed, published, or operationally enabled.** No application database migration or administrator permission grant was performed. All mutation tests used synthetic accounts in guarded, disposable loopback databases named `facility_phase3_*`.

## Behavior

- Request Management directory and request details show Delete Request only after the server verifies a dedicated Facility deletion permission and existing Facility write access. Super Admin, coordinator, processor, closer, approver, and approval-configuration authority do not imply deletion authority.
- The modal displays request reference, template name, requester, and current workflow status. Both delete and restore require a trimmed reason (1–5000 characters) and typing the exact immutable request reference. Cancel performs no write. Pending actions disable submission; revision checks and row locks reject stale or concurrent actions.
- Administrative deletion changes only the archive row and workflow revision/update time, appending an internal administrative audit event in the same transaction. Original submission, answers, field snapshots, attachments/relationships, workflow status, approval/rejection decisions, comments, and earlier events remain intact. Restoration preserves the previous workflow state and appends a restoration event with actor, timestamp, and reason. Earlier deletion metadata remains in the audit history, including after repeated delete/restore cycles.
- Active My Requests and Request Management listings, totals/status counters, filter options, E-Form operational submission counts/listings, and approver-replacement pending counts exclude deleted records. The authorized Deleted Requests view supports inspection and restoration. Employee direct access and unauthorized management access do not expose archived answers. Archived requests cannot receive Request Management workflow/assignment/comment changes.
- Historical submissions without workflow rows remain compatible and unenrolled; this feature does not backfill or rewrite them. Request Management deletion operates on managed requests. Existing Booking System reservations remain physically intact and retain their scheduling behavior; archiving a request does not cancel its reservation or release its booked slot.
- New identical form submissions after archival receive a new reference rather than reusing an archived submission. Existing numbering sequences are unchanged.

## Permission status

No existing explicit administrative deletion authorization was established from repository configuration. The migration deliberately seeds **no deletion grants**, and there is **no application endpoint or UI to grant this permission**. Approval configuration cannot confer it. A separately authorized database operator must establish and record independently verified authority before enabling a grant.

Intended administrator: Adam Fabian Evaritus, OPS user ID **100027**, **adam@lenog.com.my**. These details are documented for verification, not embedded as an automatic allowlist. Before provisioning, verify the deployed OPS database binding, the existing account's ID/email and approved Facility write access, a nonempty authorization reference, and a distinct independently authorized verifier account. The permission row records user ID, authorization reference, verifier ID, verification time, and enabled status. A database check prevents self-verification. Do not use global role or processing responsibilities as authorization evidence. Disabling the row immediately removes deletion and Deleted Requests access.

## Database change

[20261028_facility_request_archives.sql](../../lib/db/migrations/20261028_facility_request_archives.sql) adds only:

1. `facility_request_deletion_authorities` — independently verified, revocable Facility-only deletion grants.
2. `facility_request_archives` — one retained archive-state row per managed request, with deleted flag, deleting user, deletion timestamp, and reason.

Both use restrictive foreign keys and reason/evidence constraints. Existing `facility_request_events` stores delete/restore audit events. No existing tables or records are dropped, no submissions or template definitions are updated by the migration, and no sequences are reset. The migration is transactional and replayable. Before migration, existing operational views continue to work and deletion remains locked. Table absence is handled without startup schema writes. Schema and migration behavior were verified locally only.

## Verification

| Check | Result |
| --- | --- |
| Archive API integration, migration replay, permission isolation/revocation, reason/reference validation, stale/concurrent actions, record retention, counters, restore, retry compatibility, ownership privacy, pre-migration fallback | 10 passed |
| Existing workflow/approval/booking API suite | 13 passed |
| Universal E-Form/future submission/legacy compatibility API suite | 8 passed |
| Archive UI against a real isolated API and production frontend | 2 passed |
| Existing Request Management/approval/Booking System browser suite | 11 passed |
| Existing E-Form Templates browser suite | 8 passed |
| Existing My Requests browser suite | 9 passed |
| Workspace TypeScript check (`pnpm run typecheck`) | Passed |
| Frontend production build | Passed; existing sourcemap and chunk-size warnings |
| Backend production build | Passed |
| `git diff --check` | Passed |

See [test evidence](TEST-RESULTS.md) for captured suite output. Browser tests use synthetic sessions, not Adam's production identity. Existing broader browser suites mix guarded live local API tests and API fixtures. The archive browser tests and Request Management suite use real isolated PostgreSQL/API services.

## Modified files

- `artifacts/api-server/src/routes/facilityRequestArchives.ts` — migration readiness, explicit deletion permission, active/archive predicates.
- `artifacts/api-server/src/routes/facilityRequestManagement.ts` — access response, directory scopes, inspection, delete/restore transactions, mutation guards and pending counts.
- `artifacts/api-server/src/routes/facilityWorkflow.ts` — archived workflow transition guard.
- `artifacts/api-server/src/routes/facilityRequests.ts` — owner directory/detail/counter exclusion and archived retry filtering.
- `artifacts/api-server/src/routes/facilityForms.ts` — operational submission counters/list exclusion and retry compatibility.
- `artifacts/data-app/src/lib/facility-api.ts` — archive access/detail/action contracts.
- `artifacts/data-app/src/pages/facility-request-management.tsx` — authorized actions, confirmation, deleted inspection/restore and cache refresh.
- `lib/db/src/schema/facility.ts` — two additive Facility table definitions.
- `lib/db/migrations/20261028_facility_request_archives.sql` — additive, unseeded migration.
- `artifacts/api-server/test-facility-deletion.mjs` — guarded integration regression tests.
- `artifacts/data-app/test-facility-deletion.mjs` — guarded browser regression tests.
- `docs/facility-admin-delete/REPORT.md` and `TEST-RESULTS.md` — implementation and verification handover.

## Remaining rollout requirements

1. Review this patch. Separately authorize deployment; none was performed by this task.
2. Confirm the target database binding, take the normal backup, and apply the additive migration through the existing database change process. Confirm the schema and constraints in that target; do not run an unrestricted schema push against production.
3. Establish the independently authorized deletion grant for Adam's verified existing account using the controlled database administration process. The application provides no self-grant path.
4. After deployment, verify authorized Adam access and unauthorized-user denial in the actual environment, then verify a controlled delete/restore cycle and operational counters. Local tests do not establish production end-to-end readiness.
5. Only after those checks, the authorized administrator may select **FM-100002** and **FM-100003** individually and provide a deletion reason and exact reference in the interface. Neither request was deleted by this task. The published **Company Vehicle Request Form, template ID 100002**, was not changed.

No unrelated OPS modules, global authentication, SSO, or approval restrictions were modified. Nothing was pushed, deployed, or published.
