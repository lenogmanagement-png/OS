# Facility Management final implementation and release readiness

Verified 28 October 2026. **NOT READY — SPECIFIC ACTION REQUIRED.** All Facility technical checks executed in this run passed. Development schema is now enabled. Production migration, initial authority delegation, live database binding and authenticated production acceptance remain outstanding. No publishing or production data/permission changes occurred.

## Completed work

Retained the existing frontend Office Procurement correction and applied the same label in the shared Facility database schema export. Category keys and database values are unchanged. No completed phase was rebuilt, no unrelated source was modified, and previous uncommitted work was preserved.

Verified E-Form category cards/counts/search/filtering; creation/editing/builder; required and conditional validation; preview/draft/publishing; stable keys and historical snapshots. Verified My Requests published-template intake, references, snapshots, ownership, duplicate retry/concurrency protection, filtering, statistics and pagination. Verified Request Management scopes, assignments, optional approval snapshots, approval/rejection remarks, transitions, completion/closure, audit visibility and booking compatibility. Manage Approvers add/edit/remove/replace/history and authorization separation passed real isolated API/browser tests.

## Database changes and preservation

The running development API process was checked through its environment without exposing credentials. It resolves DATABASE_URL, matches the workspace development connection, and differs from the saved PROD_DATABASE_URL connection. Both Facility API modules import the same shared database client; browser requests use same-origin /api routes. APP_DATABASE_URL is absent. No database environment variable was changed.

Both inspected targets initially had only the four original Facility tables, all empty. The production copy still has those four tables and zero records. The deployed runtime binding cannot be established from the workspace copy alone; no Replit production environment/log access was available. The saved production connection is not an application selector.

After fresh migration and real API regression tests passed, a read-only Facility development archive was created and restored into a disposable loopback database. Row counts and hashes matched. The two existing reviewed SQL scripts were then applied to the confirmed development connection inside one transaction, using a transaction advisory lock and timeouts:

1. lib/db/migrations/20261027_facility_request_management.sql
2. lib/db/migrations/20261027_facility_request_approvals.sql

Development now has all 11 Facility tables and passes the application's Phase 3 schema readiness predicate. Before/after legacy table hashes match. No templates, submissions, resources, bookings, staff assignments, approver assignments or authority records were fabricated or copied. Development staff, approver and authority counts remain zero. No user/session/permission records were changed in either OPS database.

The scripts add workflow/approval structures and intentionally replace approval check constraints; they do not drop tables/columns or delete records. They seed no grants and do not backfill historical submissions. Migration tests preserved populated synthetic legacy records, Closed workflows, pending approvals and booking foreign keys, checked failing approval constraints, and replayed both scripts. Existing booking attachments, concurrent reservation clashes, prevention of premature completion, and immutable completion/decision history passed API/browser verification.

The production Facility archive was also restored in isolation. Restored row counts/hashes match the currently inspected production copy. Private development/production archives remain under /tmp/ops-facility-final-checks/private with restricted permissions. These temporary local archives do not establish durable off-host/provider production recovery. No production restore or migration occurred.

## Authorization

Production-copy account checks confirm Adam 100027 / adam@lenog.com.my and Faiq 2 / faiq@lenog.com.my are approved super admins. Adam is absent from the development directory; Faiq exists there. No accounts were copied.

Both intended Facility authorities remain pending. The Facility implementation requires an enabled configuration-authority record for Adam, with a nonempty verifiable authority reference and an independent existing OPS verifier distinct from Adam. The precise missing delegation is the valid policy or authenticated delegation identifying who is entitled to delegate Facility approval administration to Adam and the independent verifier establishing that authority. Super Admin status and notification Process Ownership do not satisfy this check. No alternate authoritative Facility delegation mechanism was found in the current OPS routes/schema; Facility Process Owner assignments are empty in both inspected targets.

There is no application bootstrap endpoint for the first configuration authority. Initial verified evidence must be established through a separately authorized setup procedure. A separate written attachment is not mandatory; a valid auditable policy/delegation reference can be used. Once initialized, Adam can maintain category approvers through Manage Approvers without code changes. Faiq needs an enabled category approver mapping before decisions are allowed. Decisions are category-scoped; processor assignment is a separate capability. No individual approval-recipient routing was added.

Ordinary approver changes are audited, remarks are required, replacements are atomic, stale edits are rejected, prior decisions are retained, and pending category work follows current mappings. Administrator and approval permissions remain separate; self-elevation is denied.

## Production evidence

The published origin is https://contract-finance-dashboard.replit.app. Current public health and SSO config return 200 with SSO enabled. Anonymous identity and Facility template/My Requests/management requests return 401. Discovery issuer matches, S256 PKCE is advertised and JWKS returns 200.

The public JavaScript contains the redesigned Facility dashboard, My Requests, Request Management and Manage Approvers. It still has the old shared Office label; the local built frontend has Office Procurement. No new version was published. Frontend presence and anonymous access responses do not establish the deployed backend's schema/binding or authenticated authorization.

No existing authorized live session was accessible. No production session was borrowed from database records, no production test identity was created, and no SSO bypass was used. Real LENOG callback/session, employee ownership, staff processing, designated approval and permission-revocation acceptance remain unverified. Authentication/global navigation were not modified.

## Checks executed in this run

| Check | Result |
| --- | --- |
| E-Form backend | 11 passed |
| My Requests backend | 12 passed |
| Real isolated API/PostgreSQL workflow, booking and approvers | 13 reported passed, including parent |
| Backend authorization regression | 8 passed |
| E-Form browser | 8 passed |
| My Requests browser | 9 passed |
| Real isolated Request Management/Manage Approvers/booking browser | 11 passed |
| Populated production-schema migration/constraint/replay tests | 4 reported passed, including parent |
| Full workspace TypeScript | Passed |
| API production build | Passed |
| Frontend production build | Passed |
| Development pre-migration archive restore and data hashes | Passed |
| Production Facility archive restore and data hashes | Passed |
| Development Phase 3 schema readiness | Passed |
| Whitespace check | Passed |

All results above were freshly executed. Phase 1/2 browser tests intercept APIs; Phase 3 browser tests use a real local API and disposable database with synthetic identities. Production-schema snapshot contains schema only; no real identities were copied into test databases. Playwright was installed only into a temporary external test directory; repository manifests/lockfiles were unchanged. Existing frontend sourcemap-location and bundle-size warnings remain nonfatal. These results do not claim the unrelated global browser suite is green.

## Minimum remaining release actions

1. The production operator must confirm the running deployment's DATABASE_URL binding matches the intended target, without installing APP_DATABASE_URL or replacing it with the saved connection copy. Confirm a durable current production recovery point and restoration/retention ownership.
2. Obtain explicit production maintenance authorization, then apply only the two reviewed Facility scripts in order to the confirmed target. Do not run a global schema push or invoke post-merge hooks that can affect unrelated modules. This run does not authorize production writes or publishing.
3. Establish Adam's valid, independently verified delegation; initialize its evidence under an approved setup procedure. Adam can then designate Faiq for the intended categories in Manage Approvers. Configure real authorized Facility staff and per-form approval policy. Missing policy defaults to approval not required, and policy is snapshotted for new requests; migration alone does not configure it. Existing historical submissions are not automatically enrolled.
4. Existing authorized users must complete real production LENOG sign-in and employee/staff/approver/configuration-admin checks, including unauthorized access and revocation. Do not replace this with isolated identities. Actual published templates/resources must be maintained by their authorized owners; neither inspected OPS target currently has any.
5. After these checks, obtain explicit publishing authorization for the final code. The current main frontend is already published, but publishing again does not resolve database or authorization configuration.

**NOT READY — SPECIFIC ACTION REQUIRED**
