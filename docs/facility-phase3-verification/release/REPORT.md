# Facility Management production release assessment

2026-10-27. **NOT READY — ACTION REQUIRED.** Facility implementation and regression checks pass. The remaining release conditions are independent approval-management authorization, durable production recovery arrangements, and authenticated production LENOG verification. No application code changed in this assessment, no production migration ran, and nothing was published.

## Release checks

| Check | Status | Verified result and limit |
| --- | --- | --- |
| Approval authority | **Blocked** | API/UI authorization passes isolated tests. The configured production database has no approval configuration authority table or authority evidence, so no existing authorized configuration administrator can be verified. Administration remains locked. |
| Production database compatibility | **Verified for the configured production connection** | `PROD_DATABASE_URL` accepts read-only access. Its four original Facility tables match workspace definitions. All Facility FK constraints are validated, with no orphaned attachments/resources. Confirm that the published app is bound to this same database before rollout. |
| Migration readiness | **Verified in rehearsal** | Both migrations pass against a schema-only snapshot obtained from that production connection, with synthetic populated upgrade tests. All eleven target Facility tables exist after rehearsal; target indexes/constraints are valid and legacy columns remain unchanged. Neither migration is applied to production. Execution remains conditional on the recovery and authorization gates below. |
| Database backup and recovery | **Blocked for durable production recovery** | A fresh private Facility-only production backup restores successfully and matches production row hashes/counts. Older custom archives also decode successfully. Off-host retention, provider restore points, restore ownership and cutover/reconciliation arrangements remain unconfirmed. |
| LENOG SSO | **Blocked for authenticated production verification** | Required workspace secrets are present, configured URLs use HTTPS, callback path matches, OIDC discovery/JWKS return 200, and the published origin reports SSO enabled. Anonymous protected requests return 401. No real production sign-in, callback exchange, identity-to-approver authorization, or authenticated revocation test was performed. |
| Baseline browser failures | **Classified** | All three original failures reproduce on current and committed frontend builds. Temporary harness corrections pass all three on both builds. A real 61-second permission-refresh check also passes. Repository application code and the unrelated test suite remain unchanged. |
| Facility regression tests | **Passed** | Backend, real PostgreSQL/API, browser, TypeScript, production builds and migration checks pass. No new Facility failure was found. |

## Approval authorization

The authoritative application mechanism is an enabled `facility_approval_configuration_authorities` evidence record for the existing authenticated user, combined with existing Facility write access. Its evidence reference and independent verifier identify the externally established authority. There is no application endpoint to bootstrap that evidence, and no default authority/approver records are created by the migrations.

Generic Admin/Superadmin status, display name, department and notification Process Ownership do not grant approval-management authority. Ordinary Facility configuration and actual approval decisions remain separate. Designated approvers are enabled user-ID/category mappings in `facility_request_approvers`. The API checks these mappings for every decision; approval/rejection requires remarks and records actor, timestamp and history. Revocation, category mismatch, forged decision fields, unauthorized self-designation and disabled configuration authority are covered by passing isolated tests. Configuration changes produce audit records. UI checks hide/restrict the same actions, with the API remaining authoritative.

Production currently contains neither mapping table. No real user was impersonated, granted a role, given an approval mapping or used to create a synthetic production session.

**Required authorization decision:** the organization's existing authority over Facility approval policy must identify the existing OPS user ID authorized to manage approvers, the independent verifier and the policy/delegation reference proving that existing authority. The actual authorized person is not established by the available records. A generic administrator cannot make this decision merely to unlock the screen. After an approved migration, an authorized operator can record verified evidence through a reviewed maintenance process; the verified administrator can then explicitly configure category approvers. No automatic approval or privilege elevation is permitted.

## Production schema and records

Both configured database connections were inspected in transactions confirmed as read-only. No credentials, URLs, tokens, names or email values are included in the evidence. The configured production Facility tables are:

- `facility_form_templates`
- `facility_form_submissions`
- `facility_resources`
- `facility_bookings`

All four had zero records at inspection. Attachment/resource orphan counts were zero. Production identity-link inspection found 21 SSO links and no orphaned user links; issuer/subject uniqueness, user uniqueness and user FK definitions were inspected without copying identity contents or sessions.

Seven Phase 3 tables are missing: `facility_request_staff`, `facility_form_workflow_policies`, `facility_request_workflows`, `facility_request_events`, `facility_request_config_events`, `facility_request_approvers` and `facility_approval_configuration_authorities`. Thus neither Phase 3 migration has been applied to this target. `production-database.json` contains the inspected columns, indexes, FK/check definitions and validation flags; `production-schema-comparison.json` records the target comparison and missing tables.

Apply `20261027_facility_request_management.sql` followed by `20261027_facility_request_approvals.sql` only in a separately approved production maintenance step. The first adds Facility tables/indexes. The second adds Facility approval tables/fields and replaces the Facility approval check so an explicitly approved request may advance. It drops no table/column, deletes no records, renames nothing and seeds no permissions or decisions. It is an extension of the workflow schema, with an intentional approval-check replacement rather than strictly CREATE-only SQL. Neither script changes the four legacy Facility table definitions. Use the reviewed scripts rather than a global schema push.

The rehearsal used a fresh schema-only production snapshot and synthetic records, including pre-existing Closed and Awaiting Approval workflows. Upgrade, constraints, FK retention, pending-approval preservation and migration replay pass. Existing booking creation/attachments and concurrent reservations pass real API/browser tests after migration. Completion cannot be bypassed through booking updates, and completed reservations cannot reopen.

## Backup and recovery

A current Facility-only production archive was created read-only at `/tmp/facility-release-private/production-facility-pre-migration.dump` with private directory/file permissions. It was restored into `facility_phase3_release_production_restore` on isolated loopback PostgreSQL. Table row hashes/counts match production. The archive contains the four original Facility tables and no unrelated OPS tables/accounts. Its size/checksum are recorded in `production-facility-backup-verification.json`; the archive itself is not committed or copied into the report directory.

The existing September 17 production archive and September 25 workspace archive both pass custom-archive listing and full decode to `/dev/null`, without executing their contents. The older plain SQL file has a PostgreSQL header but was not restored. These historical files do not establish a current production recovery point.

**Required recovery action:** the authorized production database operator must secure a durable current backup or provider restore point, confirm retention/access and verify restoration into a protected isolated target. The fresh local Facility archive is useful evidence but is not verified durable off-host storage or a complete OPS backup. Production cutover must preserve/reconcile records written after the backup. Do not overwrite current records or roll back to an old booking API that lacks workflow enforcement; prefer a compatible forward fix, with operator-controlled recovery if needed.

## LENOG authentication verification

Workspace `SSO_ISSUER`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET` and `SSO_REDIRECT_URI` are present. The issuer/redirect parse successfully, use HTTPS and contain no embedded credentials. The redirect has the expected `/api/auth/sso/callback` path and a published Replit hostname, rather than the workspace host.

Public checks at the configured redirect origin returned 200 for `/api/healthz` and `/api/auth/sso/config`, with SSO enabled. `/api/auth/me`, `/api/facility/my-requests` and `/api/facility/request-management/access` returned 401 without credentials. Discovery issuer matches; authorization/token endpoints use HTTPS, PKCE S256 is advertised, and public signing keys are available.

Source inspection confirms existing state/nonce/PKCE enforcement, verified-email linking for an unlinked identity, stable issuer/subject identity matching, approved-user gating, session expiry/inactivity checks and production cookie settings. Isolated API tests exercise existing sessions and Facility ownership/authorization. No global authentication code or settings changed.

**Required live verification:** the existing LENOG/OPS application owner must confirm the published app's actual secret/database bindings and registered redirect URI. Using existing authorized accounts, test real sign-in as employee, processor, designated approver and verified configuration administrator, including unauthorized decision denial and permission revocation. An anonymous 401 or successful discovery response does not verify that authenticated flow. Do not create artificial production accounts, reuse another user's session or bypass the callback.

## Baseline failure triage

The original three cases were re-run against the current production frontend build and the retained committed frontend baseline at commit `da1e8a78dfa3688ce9b14cc13f72e1f51981471f`. All three original expectations fail on both. Temporary diagnostic copies under `/tmp` changed only harness behavior; the repository's unrelated test/application files were not edited.

| Original failure | Cause established by diagnostics | Operational or security assessment |
| --- | --- | --- |
| Contract Management single-grant sidebar rendering | The generic access test returns `[]` for the commercial-summary endpoint. The dashboard expects the documented summary object and errors when reading `srfStatusDonut.find`. Using the existing dedicated dashboard test's valid summary fixture passes the case. | Availability-sensitive if production ever returns malformed summary data; the fixture failure does not prove an actual production dashboard outage. Authenticated production dashboard behavior remains outside this Facility verification. |
| Refresh/focus/periodic permission revalidation | The test installs the simulated clock after the application created its interval. Installing it before application startup passes. Removing simulated time and waiting a real 61 seconds also passes refresh/revalidation and grant changes. | Security-sensitive permission-refresh concern investigated directly. No bypass was observed in local UI/API tests. Actual production revocation still belongs in the required authenticated SSO smoke test. |
| Admin directory and permission-save overlap | Exact text `Unassigned Department` no longer matches the rendered count suffix. After correcting the temporary selector, an immediate disabled-state assertion races React's pending render. Waiting for the pending state passes disabled controls, exact grant persistence, rejected-save handling and reload persistence. | Permission-edit integrity concern investigated rather than dismissed. Diagnostic checks pass on both frontend builds; no new Facility defect or unauthorized grant was demonstrated. Maintain this unrelated test harness under a separately authorized scope. |

Temporary diagnostic versions pass all three cases on both builds. The unmodified broader suite is **not** claimed to pass. The original failures and each diagnostic result are retained; `temporary-diagnostic-harness.diff.txt` shows the exact temporary harness changes. There was no production identity/permission mutation for these tests.

## Executed Facility checks

| Check | Result |
| --- | --- |
| Backend E-Form Templates | 11 pass |
| Backend My Requests | 12 pass |
| Real database and API request/booking workflow | 12 reported pass, including parent |
| Backend access-control regression | 8 pass |
| Production-schema migration rehearsal | 4 reported pass, including parent |
| Real API Request Management browser checks | 10 pass |
| E-Form browser regression | 8 pass |
| My Requests browser regression | 9 pass |
| Full workspace TypeScript | Pass |
| API and frontend production builds | Pass |
| Current production Facility archive restore/comparison | Pass in isolation |
| Original baseline cases | Same 3 failures on both builds |
| Temporary diagnostic versions of baseline cases | 3 pass on each build |
| Permission refresh with real timer | Pass |

These cover templates, category cards, builder/preview/publishing, required/conditional validation, snapshots, employee submissions/references, ownership, duplicate prevention, history, lifecycle statistics/filters, search/pagination, assignment/review, approval/rejection, transitions, completion/closure, audit visibility, booking attachments, concurrent clashes and reopening restrictions. Phase 1/2 browser suites use intercepted APIs; Phase 3 browser checks use a real isolated database/API and synthetic test identities. Builds retain existing sourcemap-location and bundle-size warnings but complete successfully.

## Changed files and minimum release actions

Only this `release` report directory and its evidence files were added in this task. All previous source, staged/unstaged changes, untracked work, migrations and reports remain intact. No sidebar, navigation, SSO, authentication, unrelated permissions/module source or runtime application code changed. Isolated services were stopped after verification; existing development processes remain running.

1. The organization's independently established Facility policy authority must confirm the existing approval-configuration administrator, independent verifier and authority reference. Keep administration locked until then.
2. The authorized production database operator must confirm the deployed database binding, secure/verify a durable current recovery point and approve the reviewed migration maintenance plan. No production migration is authorized by this assessment itself.
3. The LENOG/OPS application owner and existing authorized users must complete authenticated production SSO, ownership, decision and revocation checks after the approved configuration/migration steps. No live sign-in result has been substituted with a fixture test.
4. Once those gates pass, obtain the user's explicit deployment authorization. The unrelated access-test harness can be corrected under its own authorized maintenance scope; retain its diagnostic findings rather than claiming the original suite is green.

**NOT READY — ACTION REQUIRED**
