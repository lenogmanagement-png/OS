# Facility Management production alignment

2026-10-27. **NOT READY FOR PUBLISHING.** Completed implementation and Facility regression tests pass, but initial administrative delegation, production schema alignment, durable recovery and real authenticated production SSO checks remain outstanding. No production write or deployment occurred in this task.

## Release result

| Item | Result | Evidence and minimum remaining condition |
| --- | --- | --- |
| Adam administration authority | **Pending Authorization** | Existing approved production user 100027 matches adam@lenog.com.my and OEBT Executive. No authoritative Facility policy/delegation or configuration-authority record establishes this permission. |
| Faiq approver authority | **Pending Authorization** | Existing approved production user 2 matches faiq@lenog.com.my and Asst. Operation Manager. No Facility approver mapping exists. After Adam is independently authorized, he can designate Faiq for all four categories through Manage Approvers. |
| Production database | **Blocked for Phase 3 readiness** | Read-only connection, existing schema and relationships work. The configured production target has only the four original Facility tables; seven required Phase 3 tables are absent. The published deployment's actual database binding still requires operator confirmation. |
| LENOG SSO | **Blocked for complete verification** | HTTPS settings, public SSO enablement, discovery/JWKS and anonymous access restrictions pass. No real production sign-in, identity-to-Facility authorization or authenticated approval/denial test was performed. |
| Migration and backup readiness | **Blocked for production execution** | Isolated populated-schema migration tests pass. The private Facility backup decodes and its restored counts match current production. Durable off-host/provider recovery and the approved production migration procedure remain unconfirmed. |
| Facility Management tests | **Passed** | Relevant backend/browser suites, Manage Approvers, TypeScript, API/frontend builds and migration tests pass. |

## Existing authorization controls

No separate written approval attachment is mandatory. The existing Facility implementation accepts an authority reference: an independently verifiable system policy ID or authenticated delegation audit reference can establish authority without a new document attachment. The verifier and reference must genuinely establish the issuer's existing right to delegate this permission; a description or arbitrary audit ID alone is insufficient.

The current permission checks require Facility write access and an enabled `facility_approval_configuration_authorities` record with a nonempty reference and independent verifier. Neither generic Super Admin status nor notification Process Ownership satisfies this condition. The approval mappings themselves are separate, category-scoped and audited.

Inspection found no Facility Process Owner assignment in either configured database and no existing system policy or delegation endpoint granting Facility approval-administration authority. Process Ownership records are authenticated assignments for module notifications; the Facility approval APIs do not treat them as approval-configuration delegation. Existing user-role/module-access controls do not provide a narrower authenticated delegation of this permission. Reinterpreting them or inserting a grant merely because both intended accounts are Super Admins would bypass the user's restriction.

**Exact missing decision:** an independently established authority must identify the OPS actor entitled to delegate Facility approval administration and provide the verifiable policy or authenticated delegation granting that authority to Adam, user 100027. An independent existing verifier must be identifiable for the current authority-evidence mechanism. This can be a system policy/delegation record; no separate attachment is requested.

Initial configuration-administrator delegation cannot currently be completed solely through an existing OPS screen. Once verified and initialized through an approved setup procedure, Adam can designate Faiq, user 2, for Transport, Logistics, Office Procurement and Facility Booking through Manage Approvers. Subsequent approver additions, removals, category replacements, pending authorization transfers and history review require no code changes or Replit assistance. Adam does not automatically gain approval rights, and Faiq does not automatically gain configuration-management rights.

No individual account ID, email or name was added to executable authorization logic. Neither assignment was activated.

## Live E Form dashboard

The public `/facility/e-forms` route returns the application document. Its published JavaScript bundle contains the category dashboard, Manage Approvers and the Facility API/history endpoints. This confirms that the published frontend contains the completed interface; it does not prove authenticated API behavior or its database binding.

Both `DATABASE_URL` and `PROD_DATABASE_URL` were inspected in read-only transactions. Each currently has zero Facility templates, submissions, resources and bookings. Published/Draft counts and counts in all four categories are therefore zero for these targets. There is no development Facility data to copy, and no templates, submissions or statistics were fabricated or copied into production.

The existing dashboard computes counts from the returned template records. Facility API requests use relative same-origin `/api/facility/...` paths; they do not hardcode a development database or manufacture summary values. Its four category cards filter those records. Tests verify category interaction, truthful empty/loading/error states, create/edit/preview/publish, required/conditional validation and historical snapshots.

Authenticated live rendering, screenshot comparison, template creation/preview/publishing and booking writes were not exercised in production. The authenticated template and Request Management endpoints return 401 to an anonymous client, as expected. Those mutation and interaction checks ran only against isolated test services or API fixtures. No real production session was available or impersonated, and no reference screenshot was supplied with this message for direct visual comparison.

A current environment distinction matters: Adam is present in the configured production user directory, but user 100027 is absent from the workspace user query. Both Facility datasets are empty, but the account directories are different. Do not infer the published backend's database binding from successful local sign-in/tests or copy accounts between environments. The production operator should verify the deployed `DATABASE_URL`/`APP_DATABASE_URL` binding without disclosing its value.

## Schema authentication and recovery checks

Production contains `facility_form_templates`, `facility_form_submissions`, `facility_resources` and `facility_bookings`. Existing Facility indexes/constraints and booking attachment/resource relationships were inspected; orphan counts are zero. The seven missing tables are the workflow, staff, form-policy, request-event, configuration-event, configuration-authority and designated-approver tables introduced by the two existing Facility migrations. Neither migration is applied to the configured production target.

The production-schema rehearsal was repeated in a new disposable PostgreSQL database. Existing synthetic legacy records, Closed/Awaiting Approval workflows, FK restrictions and approval constraints survive upgrade/replay. No new schema or migration was introduced in this task. Apply only the two previously reviewed scripts, in order, through an approved procedure after the recovery prerequisites; do not use a broad schema push or silently populate authority rows.

Workspace SSO secrets are present without exposing values. Issuer and redirect use HTTPS and the callback path matches `/api/auth/sso/callback`. Public production health and SSO configuration return 200 with SSO enabled. Discovery issuer matches, S256 PKCE is advertised, and JWKS returns 200. Public protected endpoints return 401. Production identity links have no orphaned user references. None of these checks replaces real LENOG sign-in, callback/token/session validation in production or authenticated employee/approver/administrator smoke checks.

The existing private Facility-only archive passes a full decode and the previously restored Facility table counts match current production, all zero. No production restore, migration or data write was performed. The archive remains private under `/tmp/facility-release-private`; it is not included in the report directory. Durable off-host backup/provider restore-point availability and recovery ownership still need confirmation. Preserve/reconcile any subsequent production writes during recovery; do not overwrite current records.

## Executed verification

| Check | Result |
| --- | --- |
| Backend E-Form Templates | 11 pass |
| Backend My Requests | 12 pass |
| Real PostgreSQL/API request, booking and approver management | 13 reported pass, including parent |
| Backend authorization regression | 8 pass |
| E-Form browser regression | 8 pass |
| My Requests browser regression | 9 pass |
| Real API Request Management and Manage Approvers browser regression | 11 pass |
| Isolated populated-schema migration/replay/constraint suite | 4 reported pass, including parent |
| Full workspace TypeScript | Pass |
| API and frontend production builds | Pass |
| Whitespace check | `git diff --check` pass |

These cover authorized/unauthorized actions, mandatory decision remarks, category grants, stale edits, atomic replacement, pending authorization transfer, immutable prior decisions/audit history, assignments, transitions, completion/closure and booking attachments/clash/reopening protection. Phase 1/2 browser checks use intercepted APIs; Request Management/browser checks use the real isolated API and synthetic test identities. Existing build warnings for sourcemap locations and bundle size remain; builds succeed. The separately classified unrelated browser harness failures were not modified or represented as newly passing global tests.

## Changes and minimum safe follow up

The only application change is `artifacts/data-app/src/lib/facility-api.ts`: the Facility `office` category label now reads **Office Procurement**, consistently identifying the requested category in Manage Approvers and other Facility selectors. Category keys, records, API authorization and all other OPS modules remain unchanged. This report and adjacent evidence files were added. No global authentication, navigation, role definitions, user accounts or production configuration changed.

1. Establish and verify the policy or authenticated delegation authorizing Adam. This initial decision is not available through current OPS controls; do not substitute a generic Super Admin or Process Owner assignment.
2. The authorized production operator must confirm the deployed database binding, durable backup/recovery and approved migration/initial evidence procedure. No production operation was performed or automatically authorized here.
3. Once Adam's authority is valid and the schema is aligned, he can use existing **Manage Approvers** controls to assign Faiq to all four categories, with the designation recorded in configuration history. Future ordinary approver changes stay within OPS.
4. Complete real production LENOG sign-in and role/ownership/decision smoke checks using existing authorized accounts, then obtain explicit publishing authorization. Do not create production test accounts or seed operational records to make the dashboard nonempty.

**NOT READY FOR PUBLISHING**
