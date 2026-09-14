import { Router, type IRouter, type Request, type Response } from "express";
import * as oidc from "openid-client";
import { and, eq } from "drizzle-orm";
import {
  db,
  usersTable,
  ssoIdentitiesTable,
  createSession,
  destroySession,
  type User,
} from "@workspace/db";
import { SESSION_COOKIE_NAME } from "../middlewares/auth";
import { setSessionCookie } from "./auth";
import { logger } from "../lib/logger";

/* ── Company single sign-on (OpenID Connect) ──────────────────────────────
   The company login portal is a separate app and the identity provider:
   it answers "who is this person". This system still answers "what may
   they do here" — role, module access and approval status stay in `users`
   and nothing about them changes.

   Flow, all public (no session exists yet):
     1. GET /auth/sso/start      — remember state/nonce/PKCE in a short-lived
                                   cookie, redirect to the portal.
     2. portal authenticates (usually silently — the person is already
        signed in there) and redirects back with a one-time code.
     3. GET /auth/sso/callback   — exchange the code server-to-server,
                                   validate the ID token, match the person to
                                   a `users` row, and issue this system's own
                                   ordinary session cookie.

   Because step 3 ends in `createSession` + the same cookie password login
   sets, everything downstream (attachUser, Login Monitoring, realtime locks,
   module gates) is unaware SSO exists.

   Matching: (issuer, sub) in `sso_identities` once linked; before that, the
   portal's email — but only when the portal asserts `email_verified: true`.
   Without that rule, anyone who could get an unverified address onto the
   portal would be linked to whichever account here owns it, super admins
   included.

   No account here: a `pending` user is created — the SSO equivalent of the
   registration form — which puts it in front of super admins on the Users
   page and in the notification bell. Its password hash is a sentinel that
   `verifyPassword` always rejects.

   Enabled only when SSO_ISSUER, SSO_CLIENT_ID, SSO_CLIENT_SECRET and
   SSO_REDIRECT_URI are all set. SSO_PORTAL_URL (optional) is where the Home
   button sends people. Password login is untouched either way.
*/

const router: IRouter = Router();

const isProduction = process.env.NODE_ENV === "production";

const FLOW_COOKIE = "sso_flow";
const FLOW_COOKIE_PATH = "/api/auth/sso";
const FLOW_TTL_MS = 10 * 60 * 1000;

// Never matches the "scrypt:<salt>:<hash>" format, so password login is
// impossible until the person sets one through the reset flow.
const SSO_ONLY_PASSWORD_HASH = "sso-only";

const DEPARTMENTS = [
  "Operation",
  "Finance",
  "Project",
  "Sales",
  "Technical",
  "Human Resource",
];

interface SsoSettings {
  issuer: URL;
  clientId: string;
  clientSecret: string;
  redirectUri: URL;
}

function readSettings(): SsoSettings | null {
  const { SSO_ISSUER, SSO_CLIENT_ID, SSO_CLIENT_SECRET, SSO_REDIRECT_URI } =
    process.env;
  if (!SSO_ISSUER || !SSO_CLIENT_ID || !SSO_CLIENT_SECRET || !SSO_REDIRECT_URI)
    return null;
  try {
    return {
      issuer: new URL(SSO_ISSUER),
      clientId: SSO_CLIENT_ID,
      clientSecret: SSO_CLIENT_SECRET,
      redirectUri: new URL(SSO_REDIRECT_URI),
    };
  } catch (err) {
    logger.error({ err }, "SSO_ISSUER or SSO_REDIRECT_URI is not a valid URL");
    return null;
  }
}

// Plain http is refused by openid-client; allow it only for a portal running
// on this machine during development.
function isLocalHttp(url: URL): boolean {
  return (
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  );
}

let configurationPromise: Promise<oidc.Configuration> | null = null;

function getConfiguration(settings: SsoSettings): Promise<oidc.Configuration> {
  configurationPromise ??= oidc
    .discovery(
      settings.issuer,
      settings.clientId,
      undefined,
      oidc.ClientSecretBasic(settings.clientSecret),
      isLocalHttp(settings.issuer)
        ? { execute: [oidc.allowInsecureRequests] }
        : undefined,
    )
    .catch((err) => {
      // Don't cache a failure — the portal may just have been restarting.
      configurationPromise = null;
      throw err;
    });
  return configurationPromise;
}

interface Flow {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
}

function parseFlow(value: unknown): Flow | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (
    typeof v.state !== "string" ||
    typeof v.nonce !== "string" ||
    typeof v.codeVerifier !== "string" ||
    typeof v.returnTo !== "string"
  )
    return null;
  return {
    state: v.state,
    nonce: v.nonce,
    codeVerifier: v.codeVerifier,
    returnTo: safeReturnTo(v.returnTo),
  };
}

// Same-origin paths only — an open redirect here would let a link to this
// system's sign-in forward the person anywhere.
function safeReturnTo(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  )
    return "/";
  return value;
}

function appUrl(settings: SsoSettings, path: string): string {
  return new URL(path, settings.redirectUri.origin).href;
}

function claimString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

type Resolution =
  | { kind: "user"; user: User; requested: boolean }
  | { kind: "unverified" }
  | { kind: "conflict" };

async function resolveUser(
  issuer: string,
  claims: Record<string, unknown> & { sub: string },
): Promise<Resolution> {
  const subject = claims.sub;

  const [linked] = await db
    .select({ user: usersTable })
    .from(ssoIdentitiesTable)
    .innerJoin(usersTable, eq(usersTable.id, ssoIdentitiesTable.userId))
    .where(
      and(
        eq(ssoIdentitiesTable.issuer, issuer),
        eq(ssoIdentitiesTable.subject, subject),
      ),
    );
  if (linked) return { kind: "user", user: linked.user, requested: false };

  const email = claimString(claims.email)?.toLowerCase();
  if (!email || claims.email_verified !== true) return { kind: "unverified" };

  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, email));

  if (existing) {
    const [inserted] = await db
      .insert(ssoIdentitiesTable)
      .values({ userId: existing.id, issuer, subject })
      .onConflictDoNothing()
      .returning();
    if (inserted)
      return { kind: "user", user: existing, requested: false };
    // Either a concurrent callback for the same person linked it a moment
    // ago (fine), or this account is already tied to a different portal
    // identity (not fine — a super admin has to untangle it).
    const [identity] = await db
      .select()
      .from(ssoIdentitiesTable)
      .where(eq(ssoIdentitiesTable.userId, existing.id));
    if (identity?.issuer === issuer && identity.subject === subject)
      return { kind: "user", user: existing, requested: false };
    return { kind: "conflict" };
  }

  const fullName = claimString(claims.name);
  const firstName =
    claimString(claims.given_name) ??
    fullName?.split(/\s+/)[0] ??
    email.split("@")[0];
  const lastName =
    claimString(claims.family_name) ??
    fullName?.split(/\s+/).slice(1).join(" ") ??
    "";
  const companyType =
    claims.company_type === "other" ? "other" : "lenog";
  const department = claimString(claims.department);

  const created = await db.transaction(async (tx) => {
    const [user] = await tx
      .insert(usersTable)
      .values({
        firstName,
        lastName,
        companyType,
        department:
          companyType === "lenog" && department && DEPARTMENTS.includes(department)
            ? department
            : null,
        companyName:
          companyType === "other" ? (claimString(claims.company_name) ?? null) : null,
        email,
        phone: claimString(claims.phone_number) ?? "",
        passwordHash: SSO_ONLY_PASSWORD_HASH,
        role: "user",
        status: "pending",
      })
      .onConflictDoNothing({ target: usersTable.email })
      .returning();
    if (!user) return null;
    await tx
      .insert(ssoIdentitiesTable)
      .values({ userId: user.id, issuer, subject });
    return user;
  });
  // Lost a race with another callback creating the same account.
  if (!created) return { kind: "conflict" };

  logger.info(
    { userId: created.id },
    "SSO sign-in with no account here — access request created",
  );
  return { kind: "user", user: created, requested: true };
}

router.get("/auth/sso/config", (_req, res): void => {
  res.json({
    enabled: readSettings() !== null,
    portalUrl: process.env.SSO_PORTAL_URL || null,
  });
});

router.get("/auth/sso/start", async (req, res): Promise<void> => {
  const settings = readSettings();
  if (!settings) {
    res.status(404).json({ error: "Single sign-on is not configured" });
    return;
  }

  let config: oidc.Configuration;
  try {
    config = await getConfiguration(settings);
  } catch (err) {
    logger.error({ err }, "SSO portal discovery failed");
    res.redirect(appUrl(settings, "/login?sso_error=unavailable"));
    return;
  }

  const flow: Flow = {
    state: oidc.randomState(),
    nonce: oidc.randomNonce(),
    codeVerifier: oidc.randomPKCECodeVerifier(),
    returnTo: safeReturnTo(req.query.returnTo),
  };
  res.cookie(FLOW_COOKIE, flow, {
    httpOnly: true,
    secure: isProduction,
    // Lax, not Strict: the callback arrives as a top-level redirect from the
    // portal's origin, and Strict would withhold the cookie from exactly it.
    sameSite: "lax",
    maxAge: FLOW_TTL_MS,
    path: FLOW_COOKIE_PATH,
  });

  const authorizationUrl = oidc.buildAuthorizationUrl(config, {
    redirect_uri: settings.redirectUri.href,
    scope: "openid email profile phone",
    code_challenge: await oidc.calculatePKCECodeChallenge(flow.codeVerifier),
    code_challenge_method: "S256",
    state: flow.state,
    nonce: flow.nonce,
  });
  res.redirect(authorizationUrl.href);
});

router.get("/auth/sso/callback", async (req, res): Promise<void> => {
  const settings = readSettings();
  if (!settings) {
    res.status(404).json({ error: "Single sign-on is not configured" });
    return;
  }

  const flow = parseFlow(req.cookies?.[FLOW_COOKIE]);
  res.clearCookie(FLOW_COOKIE, { path: FLOW_COOKIE_PATH });
  const fail = (reason: string) =>
    res.redirect(appUrl(settings, `/login?sso_error=${reason}`));
  if (!flow) {
    fail("expired");
    return;
  }

  let issuer: string;
  let claims: (Record<string, unknown> & { sub: string }) | undefined;
  try {
    const config = await getConfiguration(settings);
    // Rebuilt from the configured redirect URI rather than from the request:
    // behind Replit's proxy the request's own host and scheme are not
    // guaranteed to be the public ones, and openid-client derives the
    // redirect_uri it sends to the token endpoint from this URL.
    const currentUrl = new URL(settings.redirectUri.href);
    currentUrl.search = new URL(req.originalUrl, settings.redirectUri.origin).search;
    const tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
      pkceCodeVerifier: flow.codeVerifier,
      expectedState: flow.state,
      expectedNonce: flow.nonce,
      idTokenExpected: true,
    });
    issuer = config.serverMetadata().issuer;
    claims = tokens.claims();
  } catch (err) {
    logger.warn({ err }, "SSO callback rejected");
    fail("failed");
    return;
  }
  if (!claims) {
    fail("failed");
    return;
  }

  const resolution = await resolveUser(issuer, claims);
  if (resolution.kind !== "user") {
    logger.warn({ reason: resolution.kind }, "SSO sign-in could not be matched");
    fail(resolution.kind);
    return;
  }
  const { user, requested } = resolution;

  // The portal just vouched for this person, so whoever held a session in
  // this browser before is no longer who is at the keyboard — end it, or a
  // pending account would be shown the previous person's data.
  await endExistingSession(req, res);

  if (user.status !== "approved") {
    const status =
      user.status === "rejected" ? "rejected" : requested ? "requested" : "pending";
    res.redirect(appUrl(settings, `/account-status?status=${status}`));
    return;
  }

  const { token } = await createSession(user.id);
  setSessionCookie(res, token);
  await db
    .update(ssoIdentitiesTable)
    .set({ lastLoginAt: new Date() })
    .where(eq(ssoIdentitiesTable.userId, user.id));
  res.redirect(appUrl(settings, flow.returnTo));
});

async function endExistingSession(req: Request, res: Response): Promise<void> {
  const previous = req.cookies?.[SESSION_COOKIE_NAME];
  if (!previous) return;
  await destroySession(previous);
  res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
}

export default router;
