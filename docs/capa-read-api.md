# CAPA read API — Phase 2.1 development contract

Status: implemented for isolated development verification; disabled by default,
unavailable in production, and not published. OPS remains the authoritative
CAPA store. This change adds no tables, migrations, identities, credentials,
permissions, attachment copies, or changes to CAPA write workflows.

## Verified prerequisites and blocked work

- Existing OPS session authentication resolves the current OPS account on each
  request. The existing approved-account and OEBT module guards are reused.
- The existing `GET /api/oebt/capa` reads authoritative CAPA rows but returns an
  unpaginated array. Its response and existing mutation handlers are unchanged.
  The new namespace adds bounded retrieval without breaking that client.
- **Cross-application authentication is blocked pending a verified design.**
  OPS currently accepts its own `session` cookie, not Management System access
  tokens, ID tokens, API keys, client credentials, or asserted roles/user IDs.
  No external credential has been introduced or granted access to old endpoints.
  A Management System administrator has no implied OPS access.
- Production issuer/audience/scopes, delegated identity mapping, credential
  restrictions, network/origin policy, and revocation behavior must be verified
  and approved before implementing external authentication. In particular,
  an ordinary writable OPS session is **not** a read-only integration credential:
  its existing privileges on other OPS routes are unchanged. Do not distribute
  OPS session cookies to Management System or use a shared super-admin account.
- CAPA has no linked attachment/evidence entity, discussion thread, workflow
  progress entity, or audit/activity writer in the inspected schema/routes.
  These portions are blocked on a verified source/record linkage or separately
  approved development. Contract attachments and improvement-plan images must
  not be associated with CAPA by guessing IDs or filenames. No attachment file
  or shared activity endpoint is exposed by this API.

## Development availability

Both conditions are required:

```text
NODE_ENV=development
OPS_CAPA_READ_API_ENABLED=true
```

These settings have **not** been applied to the running workspace or any
deployment. Do not enable against the workspace's existing database connection
without verifying it holds only authorized isolated development data. The flag
does not itself prove database provenance. Production always returns 404 from
the feature gate, even when the flag is true. The existing top-level OPS auth
gate can first return 401/403 for unauthenticated/unapproved requests.

Use `pnpm --filter @workspace/api-server test:capa-read` for the isolated test
harness. It starts a private, socket-only temporary PostgreSQL cluster with
synthetic users, sessions, and CAPA rows and discards it afterward. It does not
read workspace database URLs or SSO credentials. PostgreSQL `initdb` and
`pg_ctl` must be available and runnable by the current non-root user. This is
test fixture storage, not a duplicate of the authoritative CAPA database.

## Authentication and access

Requests use the existing OPS cookie mechanism:

```http
Cookie: session=<OPS session issued for the authorized development user>
```

No new login endpoint or test-auth bypass exists in application code. Synthetic
sessions are installed only in the disposable test database. Never put session
tokens in URLs, frontend source, logs, or repository configuration.

The account must be `approved` and satisfy the existing `hasModuleAccess(user,
"oebt")` policy. OEBT view-only users may read both endpoints. OPS super admins
and legacy NULL module grants retain their existing access; no grants are
changed. HR/HSE/DC admin roles alone do not grant OEBT access. An explicit OEBT
grant does. Access is currently module-wide, not record-owner-specific.

SSO-issued OPS sessions have a 24-hour maximum lifetime and 12-hour inactivity
limit. Normal authentication still updates session activity/login monitoring;
"read-only" here means no CAPA record, approval, attachment, or history writes.

The new namespace does not permit cross-origin browser credentials: requests
with `Origin`, or `Sec-Fetch-Site: same-site` / `cross-site`, return 403, and it
does not emit credentialed CORS headers. Same-origin reads without `Origin`
and authorized server requests with an existing OPS session can be tested.
This restriction is deliberately conservative; even an Origin-bearing
same-origin request is rejected. Existing OPS CORS behavior is unchanged.

## Endpoints

| Method | Path | Result |
|---|---|---|
| GET | `/api/integrations/capa/v1/reports` | Searchable, filtered page of complete CAPA report records |
| GET | `/api/integrations/capa/v1/reports/{id}` | One complete CAPA report by existing integer primary key |
| HEAD | Either GET path | Same status/headers as GET, without a response body |

All other methods return 405 after authentication/origin checks, including
POST, PUT, PATCH, DELETE and OPTIONS. `Allow: GET, HEAD` is returned. Action-like
paths such as `/reports/{id}/approve` and `/reports/{id}/attachments` cannot
mutate anything. Unknown GET paths return 404. This namespace cannot fall
through to the existing OPS write handlers.

### List query

All parameters are optional, scalar strings. Unknown/repeated parameters and
invalid combinations return 400; none are silently ignored.

| Parameter | Format and behavior |
|---|---|
| `page` | Decimal positive integer 1–100000; default 1 |
| `pageSize` | Decimal positive integer 1–100; default 25 |
| `q` | Trimmed non-empty text, max 200 characters; literal case-insensitive substring |
| `status` | Exact `Open` or `Closed` |
| `capaType` | Exact case-sensitive classification; trimmed non-empty text, max 200 characters |
| `issuedBy` | Exact case-sensitive reported issuer; trimmed non-empty text, max 200 characters |
| `issuedTo` | Exact case-sensitive responsible party; trimmed non-empty text, max 200 characters |
| `dateIssuedFrom` | Valid `YYYY-MM-DD`, inclusive |
| `dateIssuedTo` | Valid `YYYY-MM-DD`, inclusive; cannot precede `dateIssuedFrom` |

`q` searches `capaNo`, `capaType`, `issuedBy`, `issuedTo`,
`nonconformityDescription`, `problemDescription`, `eventTitle`, and `rootCause`.
Percent signs, underscores, and backslashes are literal search characters.
Filters combine with AND. Search columns combine with OR. SQL values are
parameterized; client-controlled SQL/sort expressions are not accepted.

Order is ascending `runningNumber`, then `id`. Count and page use the same
repeatable-read, read-only database transaction. Separate page requests do not
share a snapshot: a later OPS edit/create/delete can change subsequent pages.
There is no change feed, synchronization token, or immutable revision snapshot.

Example request:

```http
GET /api/integrations/capa/v1/reports?page=1&pageSize=25&status=Open&capaType=Data%20Entry&dateIssuedFrom=2026-01-01
Accept: application/json
Cookie: session=<authorized development session>
```

Example empty-list response:

```json
{
  "data": [],
  "pagination": { "page": 1, "pageSize": 25, "total": 0, "totalPages": 0 },
  "capabilities": {
    "approvalProgress": "not_tracked",
    "approvalFields": "recorded_report_fields_only",
    "attachments": "not_linked_to_capa",
    "commentThreads": "not_tracked",
    "comments": "approverComments_field_only",
    "activityHistory": "not_tracked",
    "auditHistory": "not_tracked"
  }
}
```

`data` is an array of the complete record objects defined below. An empty page
returns `[]`, not 404; `total` still counts all matching rows. Beyond-last-page
requests return an empty array with the requested page number. `totalPages`
is zero for no matches. There is no unbounded export option.

### Individual record

`{id}` must be a positive decimal PostgreSQL integer (1–2147483647), without
leading zeroes. It is the OPS primary key, not the displayed CAPA number.
No query parameters are accepted on this endpoint.

```http
GET /api/integrations/capa/v1/reports/42
Accept: application/json
Cookie: session=<authorized development session>
```

Response envelope: `{ "data": <complete record>, "capabilities": <same object as list> }`.
Both endpoints return the same record shape; there is no need to reconstruct
a report from multiple APIs.

## Complete record schema

Keys use camelCase. Required below means the stored database column is
non-nullable. All fields are returned, including nullable values; strings,
nulls, action ordering, and original identifiers are preserved.

| Fields | JSON type |
|---|---|
| `id`, `runningNumber` | Required integer |
| `capaNo`, `capaType`, `issuedBy`, `issuedTo`, `nonconformityDescription` | Required string |
| `status` | Required stored string; existing workflow values are `Open` and `Closed` |
| `dateIssued` | Required `YYYY-MM-DD` string |
| `dateClosed`, `reportDate`, `dateOfOccurrence`, `approvedDate` | `YYYY-MM-DD` string or null |
| `sourceOfProblem`, `problemDescription`, `impactDepartment`, `errorDetectedBy`, `clientPicNames`, `problemIdentifiedBy`, `eventTitle`, `eventType` | String or null |
| `impactsForClient`, `impactsForLenog`, `teamTenureCapacity`, `executiveSummary`, `controlFailures`, `rootCause` | String or null |
| `closureRemarks`, `closureBullets`, `approvedByName`, `approvedByTitle`, `approverComments` | String or null |
| `preventiveRequired` | Required boolean |
| `correctiveActions` | Array of corrective action objects, or null |
| `preventiveActions` | Array of preventive action objects, or null |
| `createdAt`, `updatedAt` | Required ISO 8601 timestamp string with UTC offset |

Corrective action object:

```json
{ "action": "Check pump", "byWhom": "Recorded responsible person", "byDate": "2026-02-01" }
```

Preventive action object:

```json
{
  "action": "Review procedure",
  "specific": "Review checklist",
  "measurable": "One review",
  "achievable": "Yes",
  "relevant": "Yes",
  "timeBound": "February",
  "byWhom": "Recorded responsible person",
  "byDate": "2026-02-01"
}
```

Action members are stored strings. `byDate` is not a typed database date and
may be blank or legacy text. Arrays are returned as stored without rewriting
legacy content. `issuedBy`, `issuedTo`, and action `byWhom` are free text, not
verified user IDs. `capaType` and `eventType` are free-text classifications.
`clientPicNames`, `controlFailures`, `rootCause`, and `closureBullets` may
contain newline-separated content. Render stored text as text, not raw HTML.

Approval name/title/date/comment fields describe the current report contents;
they do not establish authenticated approval, a pending approval step, or an
approval percentage. Do not infer approval progress from these fields or
`status`. `createdAt` / `updatedAt` are timestamps, not audit history. The API
does not fabricate history items or claim an empty attachment array means
there are no separately held files. Capability values explicitly explain the
absence of a linked source.

## Errors and caching

Errors use `{ "error": "message" }`. Clients should branch on status, not
parse human-readable messages. Route-generated responses use
`Cache-Control: private, no-store` and no credentialed CORS headers. Upstream
OPS authentication/body-parsing errors retain existing middleware behavior.

| Status | Meaning |
|---|---|
| 200 | Successful retrieval (including an empty list) |
| 400 | Invalid query parameters or invalid record ID |
| 401 | Missing, invalid, expired, or inactive OPS session |
| 403 | Account unapproved, no OEBT access, or blocked origin |
| 404 | Feature disabled/outside development, unknown path, or record not found |
| 405 | Unsupported HTTP method; `Allow: GET, HEAD` |
| 500 | `Unable to retrieve CAPA records`; SQL, parameters and database error details are withheld |

## Verification and next approval boundary

The isolated test suite covers real PostgreSQL reads, cookie session resolution,
approved/view-only/super-admin/departmental/legacy permissions, expired and idle
sessions, revocation on the next request, untrusted bearer/role assertions,
pagination, filters, literal search and SQL injection attempts, invalid inputs,
unchanged IDs/action arrays/comments, explicit capability limits, blocked
methods/CORS, generic errors, and existing OPS create/update/delete behavior.
Synthetic regression mutations occur only in the disposable fixture database.

Before enabling a real connection, confirm production/development environment
ownership, approved data provenance, the external authentication contract,
least-privilege read-only credential enforcement across reachable OPS paths,
and attachment/history availability. These remain approval/dependency gates.
No production access, credential issuance, deployment, two-way editing, or
Management/HSE application changes are included in Phase 2.1.
