# System data connection (Lenog ⇄ connected systems)

Server-to-server connection between Lenog and a connected system such as ODOS. Each app keeps its own
database; they talk only through these APIs. This revision **only proves the connection both ways**.
Data endpoints are added later under `/api/integration/v1`.

Decisions so far (2026-10-23, owner):
- ODOS is the first system. Data flows both ways, and the system fetches when it needs data (no webhooks).
- When a staff directory is added, it lists **only people who have access to that system** in Lenog.
- Lenog roles never reach connected systems (existing rule), and neither do passwords, hashes or Clerk IDs.

## Turning it on

Superadmin Portal → Systems → Edit → **Data connection**:
1. Tick **Allow server-to-server connection**. It is off for every system by default.
2. Enter the **System API address** (the system's base address, e.g. `https://contract-finance-dashboard.replit.app/api/lenog-integration/v1`). It's optional and only needed for Lenog → system calls.
3. **Save connection**, then **Test connection**. Lenog calls `GET <address>/status` and shows only the outcome, never the response body.

Changes are recorded in the Activity log as `system.integration_updated`. Turning the connection off
immediately stops tokens that were already issued, because every call re-checks the setting.

Dev and published Lenog have separate databases, issuers and signing keys. Turn it on in the Lenog the system actually uses.
ODOS uses published Lenog.

## System → Lenog

Uses the system's existing sign-in Client ID and secret. Nothing new is shared.

```
POST {issuer}/oidc/token
Authorization: Basic base64(urlencode(client_id) ":" urlencode(client_secret))   (client_secret_post also works)
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials&scope=los:integration
```

Response: `{ "access_token", "token_type": "Bearer", "expires_in": 600, "scope": "los:integration" }`, with no ID token.
Errors: `invalid_client` (401), `unauthorized_client` (connection off), `invalid_scope` (anything but `los:integration`).
Cache the token until about a minute before it expires. On a 401 from the API, get a new token once, then give up.

```
GET {issuer}/integration/v1/status
Authorization: Bearer <access_token>
→ 200 { "ok": true, "issuer": "...", "system": { "id": 3, "name": "ODOS" }, "time": "..." }
→ 401 { "error": "invalid_token" }   (bad/expired token, or connection turned off)
```

Integration tokens have the audience `{issuer}/integration` and `sub` = the client ID. They are rejected at
`/oidc/userinfo`, and user access tokens and ID tokens are rejected at `/integration/v1`. Limit: 120 requests per minute per address.

## Lenog → system

Lenog sends a short-lived JWT signed with its normal signing key (the same JWKS the system already uses for sign-in):

```
GET <System API address>/status
Authorization: Bearer <token>
Accept: application/json
```

The system must verify:
- signature against `{issuer}/sso/jwks.json`, algorithm `ES256`
- `iss` = the issuer, character for character (`SSO_ISSUER`)
- `aud` = `lenog-integration:<the system's client ID>`
- header `typ` = `los-integration+jwt` (this is what stops an ID token from passing as one of these)
- `sub` = `lenog`, and `exp` (tokens last 60 seconds)

Answer `200 {"ok": true}` when valid and `401` otherwise. Lenog doesn't follow redirects and waits up to 10 seconds.

## Handoff for ODOS's Claude (paste into ODOS)

> Lenog now has a server-to-server data connection. Please add the ODOS side. This is connection only; no data is exchanged yet.
>
> 1. **ODOS → Lenog client.** Add a small server-side helper that gets a token from `${SSO_ISSUER}/oidc/token` with `grant_type=client_credentials&scope=los:integration`, authenticating with the existing SSO client ID and secret (client_secret_basic). Cache it until 60 seconds before `expires_in`, and on a 401 refetch it once. Use it to call `GET ${SSO_ISSUER}/integration/v1/status` and expect `{ ok: true, system: { name } }`. Expose that as an admin-only check (e.g. a "Lenog connection" status in ODOS admin, or a script). Never send the token or secret to the browser, and never log them.
> 2. **Lenog → ODOS endpoint.** Add `GET /api/lenog-integration/v1/status`. It is not behind session/cookie auth or CSRF checks. Verify the `Authorization: Bearer` JWT with jose: `createRemoteJWKSet(new URL(`${SSO_ISSUER}/sso/jwks.json`))`, `issuer: SSO_ISSUER`, `audience: \`lenog-integration:${SSO_CLIENT_ID}\``, `typ: "los-integration+jwt"`, `algorithms: ["ES256"]`, and require `sub === "lenog"`. Return `200 { ok: true, system: "ODOS" }` when valid and `401` otherwise. Return no data.
> 3. Reply with the published base address (expected `https://contract-finance-dashboard.replit.app/api/lenog-integration/v1`) so the Lenog superadmin can enter it and press Test connection.
>
> Full contract: this document (`docs/system-data-connection.md` in the Lenog workspace).

## Deployment

- Migration: `lib/db/migrations/20261023_system_integration.sql` (adds `systems.integration_enabled` default false, and `systems.integration_url`). It's additive, and existing systems stay off.
  Apply it before starting this revision on an existing database.
- Discovery now lists `client_credentials` in `grant_types_supported`. `scopes_supported` is unchanged, and `los:integration` can't be requested at authorize.
- Tests: `pnpm run test:oidc-release` covers the token grant, audience separation, turn-off, the outbound token and the settings checks.
