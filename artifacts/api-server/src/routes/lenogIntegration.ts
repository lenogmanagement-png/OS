import { Router, type IRouter } from "express";
import * as oidc from "openid-client";
import { requireSuperAdmin } from "../middlewares/auth";
import { getConfiguration, readSettings } from "./ssoAuth";
import { logger } from "../lib/logger";
import { INTEGRATION_PATH, verifyLenogRequest } from "../lib/lenogVerify";

/* ── Lenog data connection (server to server) ─────────────────────────────
   Contract: docs/system-data-connection.md (Lenog owns it; relay v2 approved
   by the owner 2026-10-23). Each app keeps its own database and they talk
   only through Lenog's APIs.

   Lenog → ODOS: `GET /api/lenog-integration/v1/status`, plus the data
   endpoints in routes/lenogData.ts that other systems read through Lenog's
   relay. Public, because the caller is Lenog's server, not a signed-in
   person; the Lenog-signed JWT (lib/lenogVerify.ts) is the whole of its
   authorization.

   ODOS → Lenog: a client_credentials token from Lenog's token endpoint,
   using the existing SSO client ID and secret, then Lenog's
   `/integration/v1/status`, or its relay to read another system (TMS).
   Super admins test both from the Users page settings. The token and secret
   never reach the browser or the logs.

   Both need the SSO_* settings; nothing new is configured here. Lenog's
   superadmin turns the connection and each system-to-system link on, and
   turning either off there stops it immediately.
*/

// Refresh this long before Lenog's stated expiry, per its guide.
const TOKEN_REFRESH_MARGIN_MS = 60 * 1000;
const LENOG_TIMEOUT_MS = 10 * 1000;

const router: IRouter = Router();

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.get("/status", async (req, res): Promise<void> => {
  if (!(await verifyLenogRequest(req, res))) return;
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

type LenogCall =
  | { ok: true; issuer: string; response: Response }
  | { ok: false; error: string };

/**
 * GET a path under Lenog's issuer with an integration token. A 401 here is
 * always about ODOS's own token (the relay turns a target's 401 into 502),
 * so per Lenog's guide: get a new token once, then give up.
 */
async function lenogGet(path: string): Promise<LenogCall> {
  const settings = readSettings();
  if (!settings) return { ok: false, error: "not_configured" };

  let config: oidc.Configuration;
  try {
    config = await getConfiguration(settings);
  } catch (err) {
    logger.warn({ err }, "Lenog discovery failed");
    return { ok: false, error: "unreachable" };
  }
  const issuer = config.serverMetadata().issuer;
  const url = `${issuer.replace(/\/+$/, "")}${path}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    let token: string;
    try {
      token = await lenogToken(config);
    } catch (err) {
      const code = (err as { error?: unknown }).error;
      // Only the OAuth error code — the error object carries the response.
      logger.warn({ error: code }, "Lenog integration token request failed");
      return { ok: false, error: typeof code === "string" ? code : "unreachable" };
    }

    let response: Response;
    try {
      response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(LENOG_TIMEOUT_MS),
      });
    } catch (err) {
      logger.warn({ err }, "Lenog integration call failed");
      return { ok: false, error: "unreachable" };
    }

    if (response.status === 401) {
      cachedToken = null;
      continue;
    }
    if (response.status === 429) return { ok: false, error: "rate_limited" };
    return { ok: true, issuer, response };
  }
  return { ok: false, error: "invalid_token" };
}

export async function checkLenogConnection(): Promise<LenogConnectionResult> {
  const call = await lenogGet("/integration/v1/status");
  if (!call.ok) return failure(call.error);
  const { issuer, response } = call;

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

/* ── ODOS → another system, relayed by Lenog (relay v2) ─────────────────
   GET {issuer}/integration/v1/relay/{targetId}/{resource}?{query}. Lenog
   checks its link from ODOS to the target lists the resource, then calls the
   target with its own token. The target's ID differs between dev and
   published Lenog, so it is looked up in /links rather than hard-coded.
   Nothing here stores or shows what comes back; it is the linkage the owner
   asked for, for later development.
*/

export interface ConnectedSystem {
  clientId: string;
  name: string;
}

// Lenog Task Management (https://lenogtmsv2.replit.app). The client ID is
// fixed; the name — as Lenog lists it — is only the fallback while /links
// doesn't carry client IDs.
export const TMS: ConnectedSystem = {
  clientId: "sys_Lhbcf2ZaaSakjpik",
  name: "Task Management System",
};

// Every resource the owner asked ODOS to be able to read from TMS.
export const TMS_RESOURCES = ["tasks", "workload", "attendance", "routine-work"] as const;

interface LinkTarget {
  id: number;
  clientId?: string;
  name: string;
  resources: string[];
}

const LINKS_TTL_MS = 5 * 60 * 1000;
let linksCache: { targets: LinkTarget[]; fetchedAt: number } | null = null;

async function linkTargets(
  fresh = false,
): Promise<LinkTarget[] | { error: string }> {
  if (!fresh && linksCache && Date.now() - linksCache.fetchedAt < LINKS_TTL_MS)
    return linksCache.targets;
  const call = await lenogGet("/integration/v1/links");
  if (!call.ok) return { error: call.error };
  const body = (await call.response.json().catch(() => null)) as {
    targets?: unknown;
  } | null;
  if (!call.response.ok || !Array.isArray(body?.targets))
    return { error: errorCode(body) ?? "unexpected_response" };
  const targets = (body.targets as Partial<LinkTarget>[]).filter(
    (t): t is LinkTarget =>
      typeof t.id === "number" &&
      typeof t.name === "string" &&
      Array.isArray(t.resources),
  );
  linksCache = { targets, fetchedAt: Date.now() };
  return targets;
}

function errorCode(body: unknown): string | null {
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === "string" ? error : null;
}

export type RelayResult =
  | { ok: true; status: number; body: unknown }
  | { ok: false; status: number | null; error: string };

/**
 * Reads one page of `resource` from `target` through Lenog. Lenog's own
 * refusals (link_not_enabled, unknown_system, target_*) and the target's
 * (forbidden_resource, 400/404/422) come back as `ok: false` with the code.
 */
export async function fetchFromSystem(
  target: ConnectedSystem,
  resource: string,
  query: Record<string, string> = {},
): Promise<RelayResult> {
  const search = new URLSearchParams(query).toString();
  // A cached link list can hold an ID Lenog no longer uses (the system was
  // re-created, say); on unknown_system look the target up afresh, once.
  for (let attempt = 0; attempt < 2; attempt++) {
    const targets = await linkTargets(attempt > 0);
    if ("error" in targets) return { ok: false, status: null, error: targets.error };
    const link =
      targets.find((t) => t.clientId === target.clientId) ??
      targets.find((t) => t.clientId === undefined && t.name === target.name);
    if (!link) return { ok: false, status: null, error: "link_not_enabled" };

    const call = await lenogGet(
      `/integration/v1/relay/${link.id}/${encodeURIComponent(resource)}${search ? `?${search}` : ""}`,
    );
    if (!call.ok) return { ok: false, status: null, error: call.error };
    const body = await call.response.json().catch(() => null);
    if (call.response.ok) return { ok: true, status: call.response.status, body };
    const error = errorCode(body) ?? "unexpected_response";
    if (error === "unknown_system" && attempt === 0) continue;
    return { ok: false, status: call.response.status, error };
  }
  return { ok: false, status: 404, error: "unknown_system" };
}

export function fetchFromTms(
  resource: (typeof TMS_RESOURCES)[number],
  query: Record<string, string> = {},
): Promise<RelayResult> {
  return fetchFromSystem(TMS, resource, query);
}

const RELAY_MESSAGES: Record<string, string> = {
  link_not_enabled:
    "Lenog has no ODOS → TMS link for this, or TMS's connection is off. Set it up in Lenog's Superadmin Portal.",
  unknown_system: "Lenog doesn't know this system.",
  forbidden_resource: "TMS doesn't allow ODOS to read this yet.",
  target_rejected: "TMS rejected Lenog's token.",
  target_unreachable: "Lenog couldn't reach TMS.",
  target_bad_response: "TMS answered, but not in a form Lenog could pass on.",
  target_timeout: "TMS took longer than 10 seconds to answer.",
};

export interface TmsResourceCheck {
  resource: string;
  ok: boolean;
  status: number | null;
  error?: string;
  message?: string;
}

// One small page of each resource. Reports whether it came through, never
// what it contained.
export async function checkTmsLink(): Promise<TmsResourceCheck[]> {
  const today = new Date().toISOString().slice(0, 10);
  const results: TmsResourceCheck[] = [];
  for (const resource of TMS_RESOURCES) {
    const query: Record<string, string> =
      resource === "workload" ? { from: today, to: today, limit: "1" } : { limit: "1" };
    const result = await fetchFromTms(resource, query);
    results.push(
      result.ok
        ? { resource, ok: true, status: result.status }
        : {
            resource,
            ok: false,
            status: result.status,
            error: result.error,
            message:
              RELAY_MESSAGES[result.error] ??
              FAILURE_MESSAGES[result.error] ??
              `Refused (${result.error}).`,
          },
    );
  }
  return results;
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

lenogConnectionAdminRouter.post(
  "/admin/lenog-connection/test-tms",
  requireSuperAdmin,
  async (_req, res): Promise<void> => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ results: await checkTmsLink(), checkedAt: new Date().toISOString() });
  },
);

export default router;
