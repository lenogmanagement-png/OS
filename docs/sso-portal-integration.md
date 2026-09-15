# Company portal SSO — integration contract

This system (Lenog Operation Department System) signs people in through the
company login portal using **OpenID Connect, authorization code flow with
PKCE**. The portal is the identity provider; this system is a client. Any
other company system joins the same way.

The portal decides *who someone is*. Each system keeps deciding *what they
may do* — roles, module access and approval stay in each system's own user
table.

## What the portal must provide

| Requirement | Detail |
|---|---|
| Discovery | `GET {issuer}/.well-known/openid-configuration` |
| Flow | `response_type=code`, PKCE `S256` required |
| Client auth at token endpoint | `client_secret_basic` |
| ID token | Signed (RS256 or ES256), keys published at `jwks_uri`; echoes `nonce` |
| Silent sign-in | If the person already has a portal session, `/authorize` redirects straight back — no login form, no consent screen for company systems |
| HTTPS | Required (plain http is accepted only for `localhost` in development) |

### Claims in the ID token

| Claim | Required | Notes |
|---|---|---|
| `sub` | yes | Stable portal user id. Never reused, never changes. |
| `email` | yes | Lower-case work email. |
| `email_verified` | yes | Must be `true`. **A system will not link an account on an unverified email** — otherwise anyone who got an address onto the portal would inherit whichever account owns it. |
| `given_name`, `family_name` (or `name`) | recommended | Used to pre-fill an access request. |
| `phone_number` | recommended | Same. |
| `company_type` | optional | `"lenog"` or `"other"`. Defaults to `lenog`. |
| `department` | optional | `Operation`, `Finance`, `Project`, `Sales`, `Technical`, `Human Resource`. |
| `company_name` | optional | When `company_type` is `other`. |

## Registering this system as a client

On the portal, create a client with:

- **Redirect URI:** `https://<this system's domain>/api/auth/sso/callback`
- **Scopes:** `openid email profile phone`

Then set these Secrets on this system's Replit deployment:

| Secret | Value |
|---|---|
| `SSO_ISSUER` | The portal's issuer URL, exactly as in its discovery document |
| `SSO_CLIENT_ID` | From the portal |
| `SSO_CLIENT_SECRET` | From the portal |
| `SSO_REDIRECT_URI` | The redirect URI above, identical character for character |
| `SSO_PORTAL_URL` | The portal's system-selection page (drives the **Home** button) |

SSO switches on when the first four are all set. It is the **only** way to sign
in to this system — there is no password login — so until they are set, nobody
can sign in.

## The portal's button for this system

Link the tile to:

```
https://<this system's domain>/api/auth/sso/start
```

Linking to the system's root also works, but lands on its "Sign in with Lenog"
page and costs the person a click.

## What happens on this side

1. Already linked (`sso_identities` has this `issuer` + `sub`) → signed in.
2. Not linked, but an account with the verified email exists → linked, then signed in.
3. No account → an **approved** `user` account is created and signed in. The
   portal only issues a code to people it has given access to this system, so
   that grant is the approval. The account starts with **no modules**; a super
   admin grants them on the Users page.
4. Account pending → approved on sign-in (also with no modules unless a super
   admin already set some), then signed in.
5. Account rejected → the "Request rejected" status page; no session.
6. The portal refuses (`error=access_denied`) → the login page says the person
   hasn't been given access.

Signing in replaces any session this browser already held here. Sessions
started through the portal last at most 1 day.

What the person can do here comes entirely from the `users` row their email
matched: its role and module access, managed on this system's Users page.

The **Home** button only navigates to the portal. It does not sign out of
this system, and signing out here does not sign out of the portal.

## Seeding portal accounts from this system

This system's staff accounts are the starting user base. Password hashes can
be copied as-is so nobody has to reset:

- Stored as `scrypt:<salt>:<hash>`.
- Verify with Node's `crypto.scrypt(password, salt, 64)` with default cost
  parameters (N=16384, r=8, p=1). **`salt` is the hex string itself, used as
  the salt input — not the bytes it decodes to.** Compare against `<hash>`
  (hex) with a timing-safe comparison.
- Copy only `status = 'approved'` accounts, and treat the export as a
  credential: database to database, never through a spreadsheet or chat.
- Accounts created here through SSO carry the placeholder hash `sso-only`;
  skip those.

## Security notes for the portal

- This system has no login form of its own any more, so brute-force
  protection is entirely the portal's job.
- Disabling someone on the portal stops new sign-ins, but a session they
  already hold in a system lasts until it expires (12 hours idle, 1 day at
  most for portal sign-ins). For immediate removal, also reject or delete the
  account in that system.
