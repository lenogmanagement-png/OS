# Management System backend configuration

## Availability boundary

The current OPS cookie API is not a verified external connection. The per-user
resource-token design needs approved OPS/identity-provider development. The names
below and the JSON template are proposed Management System settings, not options
already consumed by either application. No real URLs or credential values are supplied.

| Proposed setting | Required value or decision |
|---|---|
| `LENOG_CAPA_ENABLED` | false until all prerequisites are verified and approved |
| `LENOG_OPS_CAPA_BASE_URL` | Verified OPS HTTPS origin plus `/api/integrations/capa/v1`; never user-controlled |
| `LENOG_CAPA_AUTH_MODE` | blocked_pending_delegated_auth until the delegated design is implemented |
| `LENOG_CAPA_OIDC_ISSUER` | Exact verified trusted issuer |
| `LENOG_CAPA_CLIENT_ID` | Separately registered Management System confidential client |
| `LENOG_CAPA_REDIRECT_URI` | Exact approved backend callback |
| `LENOG_CAPA_RESOURCE_AUDIENCE` | Agreed OPS resource audience, not guessed from URL |
| `LENOG_CAPA_READ_SCOPE` | Agreed read-only scope; ops:capa:read is a proposal |
| `LENOG_CAPA_CLIENT_AUTH_METHOD` | Agreed provider-supported confidential client method |
| `LENOG_CAPA_CREDENTIAL_REFERENCE` | Secret-manager reference only; secret/key supplied separately after approval |
| `LENOG_CAPA_TIMEOUT_MS` | Proposed bounded timeout 10000 ms |
| `LENOG_CAPA_DEFAULT_PAGE_SIZE` | 25; API maximum 100 |
| `LENOG_CAPA_MAX_RETRIES` | Proposed 2 for transient network/5xx errors, with jitter and an overall deadline |
| `LENOG_CAPA_PERSISTENT_CACHE_ENABLED` | false; no second CAPA register |

No OPS database connection is required. Never supply a production database URL,
user password, static session cookie, shared super-admin login or static API token.
Any approved confidential client secret/private key belongs in backend Replit
Secrets or an approved secret manager, never frontend-prefixed environment variables.

Current OPS-side conditions are `NODE_ENV=development` AND
`OPS_CAPA_READ_API_ENABLED=true`. These remain unchanged and must not be copied
into Management System as a way to enable OPS. Production requires an explicitly
reviewed availability change; never switch production NODE_ENV to development.

## Backend requirements for later implementation

- Use fixed GET/HEAD report routes and allowlisted parameters. Encode IDs/query
  values; do not expose arbitrary proxy destinations, headers, methods or redirects.
  Reject upstream redirects to prevent credential leakage.
- Bind each downstream request to the current authenticated person; never trust
  client-supplied user IDs/roles or use an administrator fallback on denial.
- Use OPS `id` as the record key and display `capaNo` unchanged. `runningNumber`
  is existing allocation/order, not a list index. Do not regenerate references.
- Preserve nulls, date strings and action ordering. Action `byDate` may be legacy
  text; parties are free text. Render stored text without executing HTML. Tolerate
  malformed legacy JSON gracefully; the read endpoint does not repair stored arrays.
- Show stored Open/Closed status; do not infer approval progress from status or
  recorded approval fields. No write/approval/upload/delete controls at this stage.
- Honor private/no-store and keep response bodies out of logs, monitoring, persistent
  browser storage and shared caches. Do not persist a duplicate CAPA database.
- Handle 400 as a request defect; 401 as authentication expiry/invalidity; 403 as
  access denial without elevation; 404 as missing record or unavailable deployment,
  using response/context; 405 as a method defect; 500/network as a bounded retry.
- A list's count/page share one database snapshot; separate page requests do not.
  There is no change feed, synchronization token, stable export or audit revision.

## Offline work supported now

Use synthetic examples and schemas to plan display mapping and contract tests in
the separate Replit. This package installs no code, makes no API request and changes
no Management System files. Do not enable live access until the prerequisite
checklist is complete and approved.
