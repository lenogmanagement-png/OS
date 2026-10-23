import { Router, type IRouter, type Response as ExpressResponse } from "express";
import * as oidc from "openid-client";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { requireSuperAdmin } from "../middlewares/auth";
import { getConfiguration, readSettings } from "./ssoAuth";
import { logger } from "../lib/logger";

/* ── Lenog data connection (server to server) ─────────────────────────────
   Lenog's contract: docs/system-data-connection.md (a copy of the one in the
   Lenog workspace, which is the source of truth).
   Each app keeps its own database and they talk only through these APIs.
   This revision only proves the connection both ways — no data is
   exchanged yet; data endpoints are added later on both sides.

   Lenog → ODOS: `GET /api/lenog-integration/v1/status`. Public, because the
   caller is Lenog's server, not a signed-in person; the bearer JWT below is
   the whole of its authorization. Lenog signs it with the same key as its
   ID tokens, so the `typ` header and the `lenog-integration:` audience are
   what keep an ID token from passing as one.

   ODOS → Lenog: a client_credentials token from Lenog's token endpoint,
   using the existing SSO client ID and secret, then a call to Lenog's
   `/integration/v1/status`. Super admins run it from the Users page
   settings. The token and secret never reach the browser or the logs.

   Both need the SSO_* settings; nothing new is configured here. Lenog's
   superadmin turns the connection on per system, and turning it off there
   stops ODOS's tokens immediately.
*/

const INTEGRATION_PATH = "/api/lenog-integration/v1";
const TOKEN_TYPE = "los-integration+jwt";
const LENOG_SUBJECT = "lenog";
// Refresh this long before Lenog's stated expiry, per its guide.
const TOKEN_REFRESH_MARGIN_MS = 60 * 1000;
const STATUS_TIMEOUT_MS = 10 * 1000;

const router: IRouter = Router();

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

// One key set per JWKS address. jose caches the keys and refetches on an
// unknown `kid` (rate-limited), so a Lenog key rotation is picked up without
// a restart.
let jwks: { url: string; keySet: ReturnType<typeof createRemoteJWKSet> } | null =
  null;

function lenogKeySet(issuer: string) {
  const url = `${issuer.replace(/\/+$/, "")}/sso/jwks.json`;
  if (jwks?.url !== url) jwks = { url, keySet: createRemoteJWKSet(new URL(url)) };
  return jwks.keySet;
}

function rejectToken(res: ExpressResponse): void {
  res.setHeader("WWW-Authenticate", 'Bearer error="invalid_token"');
  res.status(401).json({ error: "invalid_token" });
}

router.get("/status", async (req, res): Promise<void> => {
  // Read raw, not via `new URL()`: `iss` must match SSO_ISSUER character
  // for character, and URL parsing can add a trailing slash.
  const issuer = process.env.SSO_ISSUER;
  const clientId = process.env.SSO_CLIENT_ID;
  if (!issuer || !clientId) {
    res.status(503).json({ error: "not_configured" });
    return;
  }

  const match = /^Bearer ([A-Za-z0-9._~+/=-]+)$/.exec(
    req.get("Authorization") ?? "",
  );
  if (!match) {
    rejectToken(res);
    return;
  }

  try {
    await jwtVerify(match[1], lenogKeySet(issuer), {
      algorithms: ["ES256"],
      typ: TOKEN_TYPE,
      issuer,
      audience: `lenog-integration:${clientId}`,
      subject: LENOG_SUBJECT,
      requiredClaims: ["exp"],
    });
  } catch (err) {
    // A token problem is the caller's; failing to fetch Lenog's keys is ours.
    if (err instanceof errors.JOSEError && !(err instanceof errors.JWKSTimeout)) {
      logger.warn({ code: err.code }, "Lenog integration token rejected");
      rejectToken(res);
      return;
    }
    logger.error({ err }, "Could not load Lenog's signing keys");
    res.status(503).json({ error: "keys_unavailable" });
    return;
  }

  res.json({ ok: true, system: "ODOS" });
});

/* ── ODOS → Lenog ─────────────────────────────────────────────────────── */

let cachedToken: { value: string; refreshAt: number } | null = null;
let pendingToken: Promise<string> | null = null;

async function lenogToken(config: oidc.Configuration): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.refreshAt) return cachedToken.value;
  pendingToken ??= oidc
    .clientCredentialsGrant(config, { scope: "los:integration" })
    .then((tokens) => {
      const lifetimeMs = (tokens.expires_in ?? 0) * 1000;
      cachedToken =
        lifetimeMs > TOKEN_REFRESH_MARGIN_MS
          ? {
              value: tokens.access_token,
              refreshAt: Date.now() + lifetimeMs - TOKEN_REFRESH_MARGIN_MS,
            }
          : null;
      return tokens.access_token;
    })
    .finally(() => {
      pendingToken = null;
    });
  return pendingToken;
}

export type LenogConnectionResult =
  | {
      ok: true;
      issuer: string;
      system: { id: number | null; name: string };
      checkedAt: string;
    }
  | { ok: false; error: string; message: string; checkedAt: string };

// What each failure means for the person reading the settings panel.
const FAILURE_MESSAGES: Record<string, string> = {
  not_configured: "Lenog sign-in (SSO_*) is not configured on this system.",
  unauthorized_client:
    "Lenog refused: the data connection is not turned on for this system in Lenog's Superadmin Portal.",
  invalid_client: "Lenog did not accept this system's client ID and secret.",
  // What Lenog answers until its data-connection revision is published.
  unsupported_grant_type:
    "Lenog does not offer the data connection yet: its new version is not published.",
  invalid_scope: "Lenog did not accept the integration scope.",
  invalid_token: "Lenog rejected the access token, including after a fresh one.",
  rate_limited: "Lenog's rate limit was reached. Try again in a minute.",
  unreachable: "Could not reach Lenog.",
  unexpected_response: "Lenog answered, but not in the expected format.",
};

function failure(error: string): LenogConnectionResult {
  return {
    ok: false,
    error,
    message: FAILURE_MESSAGES[error] ?? `Lenog refused the request (${error}).`,
    checkedAt: new Date().toISOString(),
  };
}

export async function checkLenogConnection(): Promise<LenogConnectionResult> {
  const settings = readSettings();
  if (!settings) return failure("not_configured");

  let config: oidc.Configuration;
  try {
    config = await getConfiguration(settings);
  } catch (err) {
    logger.warn({ err }, "Lenog discovery failed during connection check");
    return failure("unreachable");
  }
  const issuer = config.serverMetadata().issuer;
  const statusUrl = `${issuer.replace(/\/+$/, "")}/integration/v1/status`;

  // On a 401, Lenog's guide says get a new token once, then give up.
  for (let attempt = 0; attempt < 2; attempt++) {
    let token: string;
    try {
      token = await lenogToken(config);
    } catch (err) {
      const code = (err as { error?: unknown }).error;
      // Only the OAuth error code — the error object carries the response.
      logger.warn({ error: code }, "Lenog integration token request failed");
      return failure(typeof code === "string" ? code : "unreachable");
    }

    let response: Response;
    try {
      response = await fetch(statusUrl, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
      });
    } catch (err) {
      logger.warn({ err }, "Lenog integration status call failed");
      return failure("unreachable");
    }

    if (response.status === 401) {
      cachedToken = null;
      continue;
    }
    if (response.status === 429) return failure("rate_limited");

    const body = (await response.json().catch(() => null)) as {
      ok?: unknown;
      system?: { id?: unknown; name?: unknown };
    } | null;
    if (!response.ok || body?.ok !== true || typeof body.system?.name !== "string") {
      logger.warn(
        { status: response.status },
        "Lenog integration status answered unexpectedly",
      );
      return failure("unexpected_response");
    }
    return {
      ok: true,
      issuer,
      system: {
        id: typeof body.system.id === "number" ? body.system.id : null,
        name: body.system.name,
      },
      checkedAt: new Date().toISOString(),
    };
  }
  return failure("invalid_token");
}

// Below the session line in routes/index.ts, so requireAuth has already run.
export const lenogConnectionAdminRouter: IRouter = Router();

lenogConnectionAdminRouter.get(
  "/admin/lenog-connection",
  requireSuperAdmin,
  (_req, res): void => {
    const settings = readSettings();
    res.json({
      configured: settings !== null,
      // What Lenog's superadmin enters as the "System API address". Built from
      // the published callback, since this server can't see its public host.
      systemApiAddress: settings
        ? new URL(INTEGRATION_PATH, settings.redirectUri.origin).href
        : null,
    });
  },
);

lenogConnectionAdminRouter.post(
  "/admin/lenog-connection/test",
  requireSuperAdmin,
  async (_req, res): Promise<void> => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await checkLenogConnection());
  },
);

export default router;
