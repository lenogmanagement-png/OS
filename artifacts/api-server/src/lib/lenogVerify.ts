import type { Request, Response } from "express";
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload } from "jose";
import { logger } from "./logger";

/* ── Verifying a request from Lenog ───────────────────────────────────────
   Lenog signs these with the same key as its ID tokens, so the `typ` header
   and the `lenog-integration:` audience are what keep an ID token from
   passing as one. Contract: docs/system-data-connection.md.

   /status needs only that. Data endpoints are reached through Lenog's relay
   on behalf of another system and need more (relay v2): the calling system
   (`caller.clientId`, allowlisted per resource), the `resource` the token was
   minted for, and `htm`/`htu` binding it to this exact request, so a token
   for one call can't be replayed against another endpoint or query.
*/

export const INTEGRATION_PATH = "/api/lenog-integration/v1";
const TOKEN_TYPE = "los-integration+jwt";
const LENOG_SUBJECT = "lenog";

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

export function rejectToken(res: Response): void {
  res.setHeader("WWW-Authenticate", 'Bearer error="invalid_token"');
  res.status(401).json({ error: "invalid_token" });
}

/**
 * Verifies the bearer JWT and answers the request itself on failure (401 for
 * a bad token, 503 when this side can't check). Returns the claims, or null
 * once a response has been sent.
 */
export async function verifyLenogRequest(
  req: Request,
  res: Response,
): Promise<JWTPayload | null> {
  // Read raw, not via `new URL()`: `iss` must match SSO_ISSUER character
  // for character, and URL parsing can add a trailing slash.
  const issuer = process.env.SSO_ISSUER;
  const clientId = process.env.SSO_CLIENT_ID;
  if (!issuer || !clientId) {
    res.status(503).json({ error: "not_configured" });
    return null;
  }

  const match = /^Bearer ([A-Za-z0-9._~+/=-]+)$/.exec(
    req.get("Authorization") ?? "",
  );
  if (!match) {
    rejectToken(res);
    return null;
  }

  try {
    const { payload } = await jwtVerify(match[1], lenogKeySet(issuer), {
      algorithms: ["ES256"],
      typ: TOKEN_TYPE,
      issuer,
      audience: `lenog-integration:${clientId}`,
      subject: LENOG_SUBJECT,
      requiredClaims: ["exp"],
    });
    return payload;
  } catch (err) {
    // A token problem is the caller's; failing to fetch Lenog's keys is ours.
    if (err instanceof errors.JOSEError && !(err instanceof errors.JWKSTimeout)) {
      logger.warn({ code: err.code }, "Lenog integration token rejected");
      rejectToken(res);
      return null;
    }
    logger.error({ err }, "Could not load Lenog's signing keys");
    res.status(503).json({ error: "keys_unavailable" });
    return null;
  }
}

/* ── Relayed data requests ────────────────────────────────────────────── */

// Which connected systems may read which ODOS resources, keyed by their
// fixed Lenog client ID (never the display name, which can change). Lenog's
// link for the pair must also list the resource; both have to agree.
// Decided by the owner on 2026-10-23: TMS gets every contract and manpower
// field, personal data included, as data only.
const CALLER_RESOURCES: Record<string, readonly string[]> = {
  // TMS — Lenog Task Management (https://lenogtmsv2.replit.app)
  sys_Lhbcf2ZaaSakjpik: ["contracts", "manpower", "manpower-personal"],
};

// Best effort: one in-memory set per instance (no shared cache under
// autoscale). The 30 s expiry and the htm/htu binding are the real guard.
const seenJti = new Map<string, number>();

function firstUse(jti: string, expSeconds: number): boolean {
  const now = Date.now();
  if (seenJti.size > 10_000) {
    for (const [id, until] of seenJti) if (until < now) seenJti.delete(id);
  }
  if ((seenJti.get(jti) ?? 0) >= now) return false;
  seenJti.set(jti, expSeconds * 1000);
  return true;
}

export interface LenogCaller {
  id: number | null;
  clientId: string;
  name: string;
}

/**
 * For a relayed data request: verifies the token as above, then that it was
 * minted for this resource and this exact request, and that the calling
 * system may read it. Answers 401 for token problems and 403
 * `forbidden_resource` for a valid caller this resource isn't granted to.
 */
export async function verifyRelayedRequest(
  req: Request,
  res: Response,
  resource: string,
): Promise<LenogCaller | null> {
  const claims = await verifyLenogRequest(req, res);
  if (!claims) return null;

  const caller = claims.caller as Partial<LenogCaller> | undefined;
  // Relative to the System API address, exactly as Lenog sent it.
  const requestTarget = req.originalUrl.slice(INTEGRATION_PATH.length);
  if (
    !caller ||
    typeof caller.clientId !== "string" ||
    typeof caller.name !== "string" ||
    claims.resource !== resource ||
    claims.htm !== req.method ||
    claims.htu !== requestTarget ||
    typeof claims.jti !== "string" ||
    !req.originalUrl.startsWith(`${INTEGRATION_PATH}/`)
  ) {
    logger.warn({ resource }, "Lenog relay token not bound to this request");
    rejectToken(res);
    return null;
  }
  if (!firstUse(claims.jti, claims.exp!)) {
    logger.warn({ resource, caller: caller.clientId }, "Lenog relay token replayed");
    rejectToken(res);
    return null;
  }
  if (!CALLER_RESOURCES[caller.clientId]?.includes(resource)) {
    logger.warn(
      { resource, caller: caller.clientId },
      "Lenog relay caller not allowed this resource",
    );
    res.status(403).json({ error: "forbidden_resource" });
    return null;
  }
  return {
    id: typeof caller.id === "number" ? caller.id : null,
    clientId: caller.clientId,
    name: caller.name,
  };
}
