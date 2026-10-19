# CAPA authentication and delegated access design

## Existing OPS controls

OPS signs people in through company OpenID Connect authorization code flow with
PKCE, then creates its own HttpOnly session cookie. SSO establishes identity;
OPS determines access. SSO sessions last at most 24 hours, with a 12-hour inactivity
limit. Authentication updates ordinary session activity/login monitoring; the read
API does not write CAPA records, approvals, attachments or history.

| Current OPS condition | Read access |
|---|---|
| Approved account with explicit OEBT grant | Allowed |
| Approved OEBT view-only account | Allowed |
| Approved OPS super admin | Allowed by existing policy |
| Approved legacy `moduleAccess=null` | Allowed by existing broad legacy policy; never provision new NULL grants |
| HR/HSE/DC admin without OEBT access | Denied |
| Management System admin without authorized OPS access | Denied |
| Missing, invalid, expired or inactive OPS session | 401 |
| Pending/rejected account or approved account without OEBT | 403 |

The existing `hasModuleAccess(user, "oebt")` predicate governs both endpoints.
Access is module-wide, with no CAPA owner/department restrictions. Responsible
parties and approvers are recorded text and do not grant permissions.

Current API authentication accepts the OPS `session` cookie only. Management
System cookies, bearer/ID tokens, API keys and asserted user/role headers do not
provide access. Do not collect, share or forward users' OPS cookies into Management
System. A session can have existing write privileges on other OPS routes.

## Recommended delegated approach requiring approval and development

```text
User browser -> Management System backend -> OPS CAPA read API -> existing CAPA table
                own user session           user-bound resource token
```

Use the Management System backend as a confidential client. Keep downstream
tokens on the server and preserve the individual person on every request.

1. Register Management System separately with the verified company identity
   provider using exact redirect URIs and authorization code flow with PKCE,
   state and nonce. Do not reuse the OPS client credentials.
2. Obtain a dedicated OPS resource access token for the authenticated person.
   Prefer a supported OAuth token exchange with explicit delegation semantics;
   otherwise use an approved directly issued user-authorized resource token.
   Verify provider support first. Stop if unsupported; do not substitute shared
   service-account access or client-credentials-only access for individual users.
3. Restrict the token to the agreed OPS CAPA audience and read scope. Suggested
   `ops:capa:read` and a five-minute maximum lifetime are proposals, not existing
   configured values. Audience, scope and lifetime require agreement.
4. OPS must validate issuer, signature or introspection, audience, expiry and
   not-before, authorized client/delegation and scope. Use trusted discovery/keys
   with rotation. ID tokens are not API access tokens.
5. Resolve the verified subject to the existing OPS identity using a trusted
   issuer/subject mapping. If token exchange changes subject or issuer, explicitly
   define that mapping; do not assume upstream and resource subjects are equal.
   Fail closed for unknown or ambiguous users. Do not approve, provision or grant
   modules as a side effect of reading; do not use automatic email-only linking.
6. Re-read current OPS approval and OEBT access on every API request. Effective
   permission is delegated read scope AND current approved OPS OEBT access.
   Management System administrator status cannot widen it.
7. Accept the new credential type only for GET/HEAD on the integration namespace.
   Existing mutation/unrelated OPS routes must reject it, including for an OPS
   super admin. Do not mint a writable OPS session from a delegated credential.
8. Define refresh, logout, revocation, token storage and key rotation. Rejection
   of an OPS user or removal of OEBT access must block the next request. Agree
   how identity-provider disable events invalidate existing tokens; short expiry
   is not immediate revocation. Partition token state per user and purge on logout.

Minimum privileges and audience restriction follow
[OAuth security best current practice](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.3).
The proposed subject/actor delegation uses
[OAuth token exchange](https://www.rfc-editor.org/rfc/rfc8693.html).
These standards do not prove that the LENOG identity provider supports this design.

## Browser and data isolation

The browser calls its own Management System backend, not OPS directly. Protect
Management System sessions and login/logout actions using its established CSRF
controls. Do not store OPS tokens in frontend assets, browser storage or logs.
The new OPS namespace rejects Origin-bearing requests and same-site/cross-site
Fetch Metadata, and emits no credentialed CORS headers. Even a same-origin request
with Origin is rejected. Do not broaden CORS as an authentication workaround.

Do not pool report responses across users or create a writable local CAPA copy.
Prefer request-scoped live reads without persistent caching. Any later cache
requires permission-aware invalidation and approved retention. Operational access
logs must exclude tokens/report bodies and are not CAPA revision history.
