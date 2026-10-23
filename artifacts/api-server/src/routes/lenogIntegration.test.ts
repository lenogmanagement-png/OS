import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { SignJWT, exportJWK, generateKeyPair, type CryptoKey } from "jose";

// A stand-in for Lenog on 127.0.0.1: discovery, JWKS, token endpoint and
// integration status, all synthetic. The runner points SSO_ISSUER here and
// supplies a dummy client ID and secret — never the workspace's real ones.
const CLIENT_ID = process.env.SSO_CLIENT_ID!;
const CLIENT_SECRET = process.env.SSO_CLIENT_SECRET!;
const ISSUER = process.env.SSO_ISSUER!;
const KID = "test-key";

// Lenog signs with the private half and publishes the public half.
let lenogKey: CryptoKey;
let lenogPublicKey: CryptoKey;
let otherKey: CryptoKey;
let origin: string;
let server: http.Server;
let lenog: http.Server;
let integration: typeof import("./lenogIntegration");
let checkLenogConnection: typeof import("./lenogIntegration").checkLenogConnection;

const lenogState = {
  // False until Lenog's data-connection revision is published.
  grantSupported: true,
  connectionOn: true,
  tokensIssued: 0,
  statusCalls: 0,
  // How many status calls to answer 401 before accepting a token.
  rejectStatus: 0,
  issuedTokens: new Set<string>(),
  // The relay: Lenog's link list and what its relay endpoint does.
  links: [] as { id: number; clientId?: string; name: string; resources: string[] }[],
  relayCalls: [] as string[],
  relayAnswer: null as null | { status: number; body: unknown },
};

function startLenog(): Promise<void> {
  lenog = http.createServer(async (req, res) => {
    const url = new URL(req.url!, ISSUER);
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/api/.well-known/openid-configuration") {
      json(200, {
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/oidc/authorize`,
        token_endpoint: `${ISSUER}/oidc/token`,
        jwks_uri: `${ISSUER}/sso/jwks.json`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "client_credentials"],
        token_endpoint_auth_methods_supported: ["client_secret_basic"],
      });
      return;
    }
    if (url.pathname === "/api/sso/jwks.json") {
      const jwk = await exportJWK(lenogPublicKey);
      json(200, { keys: [{ ...jwk, kid: KID, alg: "ES256", use: "sig" }] });
      return;
    }
    if (url.pathname === "/api/oidc/token" && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const form = new URLSearchParams(raw);
      // RFC 6749 §2.3.1: each half is form-urlencoded before base64, and
      // openid-client encodes strictly (e.g. "-" as %2D), so decode to compare.
      const basic = /^Basic (.+)$/.exec(req.headers.authorization ?? "");
      const pair = basic ? Buffer.from(basic[1], "base64").toString() : "";
      const colon = pair.indexOf(":");
      const decode = (v: string) => decodeURIComponent(v.replace(/\+/g, " "));
      if (
        colon < 0 ||
        decode(pair.slice(0, colon)) !== CLIENT_ID ||
        decode(pair.slice(colon + 1)) !== CLIENT_SECRET
      ) {
        json(401, { error: "invalid_client" });
        return;
      }
      if (
        form.get("grant_type") !== "client_credentials" ||
        !lenogState.grantSupported
      ) {
        json(400, { error: "unsupported_grant_type" });
        return;
      }
      if (form.get("scope") !== "los:integration") {
        json(400, { error: "invalid_scope" });
        return;
      }
      if (!lenogState.connectionOn) {
        json(400, { error: "unauthorized_client" });
        return;
      }
      lenogState.tokensIssued++;
      const token = `integration-token-${lenogState.tokensIssued}`;
      lenogState.issuedTokens.add(token);
      json(200, {
        access_token: token,
        token_type: "Bearer",
        expires_in: 600,
        scope: "los:integration",
      });
      return;
    }
    if (url.pathname === "/api/integration/v1/status") {
      lenogState.statusCalls++;
      const token = req.headers.authorization?.replace(/^Bearer /, "");
      if (
        !token ||
        !lenogState.issuedTokens.has(token) ||
        lenogState.rejectStatus > 0
      ) {
        if (lenogState.rejectStatus > 0) lenogState.rejectStatus--;
        json(401, { error: "invalid_token" });
        return;
      }
      json(200, {
        ok: true,
        issuer: ISSUER,
        system: { id: 3, name: "ODOS" },
        time: new Date().toISOString(),
      });
      return;
    }
    const bearer = req.headers.authorization?.replace(/^Bearer /, "");
    const tokenOk = !!bearer && lenogState.issuedTokens.has(bearer);
    if (url.pathname === "/api/integration/v1/links") {
      if (!tokenOk) return json(401, { error: "invalid_token" });
      json(200, { targets: lenogState.links });
      return;
    }
    const relay = /^\/api\/integration\/v1\/relay\/(\d+)\/([a-z][a-z0-9-]*)$/.exec(url.pathname);
    if (relay) {
      if (!tokenOk) return json(401, { error: "invalid_token" });
      lenogState.relayCalls.push(`${relay[1]}/${relay[2]}${url.search}`);
      const link = lenogState.links.find((l) => l.id === Number(relay[1]));
      if (!link) return json(404, { error: "unknown_system" });
      if (!link.resources.includes(relay[2]))
        return json(403, { error: "link_not_enabled" });
      const answer = lenogState.relayAnswer ?? {
        status: 200,
        body: { items: [{ id: 1, title: "A TMS task" }], nextCursor: null },
      };
      json(answer.status, answer.body);
      return;
    }
    json(404, { error: "not_found" });
  });
  return new Promise((resolve) =>
    lenog.listen(Number(new URL(ISSUER).port), "127.0.0.1", resolve),
  );
}

interface TokenOverrides {
  key?: CryptoKey;
  typ?: string | null;
  iss?: string;
  aud?: string;
  sub?: string;
  exp?: number | null;
}

async function lenogToken(overrides: TokenOverrides = {}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const jwt = new SignJWT({})
    .setProtectedHeader({
      alg: "ES256",
      kid: KID,
      ...(overrides.typ === null ? {} : { typ: overrides.typ ?? "los-integration+jwt" }),
    })
    .setIssuer(overrides.iss ?? ISSUER)
    .setAudience(overrides.aud ?? `lenog-integration:${CLIENT_ID}`)
    .setSubject(overrides.sub ?? "lenog")
    .setIssuedAt(now);
  if (overrides.exp !== null) jwt.setExpirationTime(overrides.exp ?? now + 60);
  return jwt.sign(overrides.key ?? lenogKey);
}

function callStatus(headers: Record<string, string> = {}) {
  return fetch(`${origin}/api/lenog-integration/v1/status`, { headers });
}

before(async () => {
  ({ privateKey: lenogKey, publicKey: lenogPublicKey } = await generateKeyPair(
    "ES256",
  ));
  ({ privateKey: otherKey } = await generateKeyPair("ES256"));
  await startLenog();

  const { default: app } = await import("../app");
  integration = await import("./lenogIntegration");
  ({ checkLenogConnection } = integration);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  for (const s of [server, lenog]) {
    if (!s) continue;
    s.closeAllConnections();
    await new Promise((resolve) => s.close(resolve));
  }
});

beforeEach(() => {
  lenogState.links = [
    {
      id: 7,
      clientId: "sys_Lhbcf2ZaaSakjpik",
      name: "Task Management System",
      resources: ["tasks", "workload", "attendance", "routine-work"],
    },
  ];
  lenogState.relayCalls = [];
  lenogState.relayAnswer = null;
  lenogState.grantSupported = true;
  lenogState.connectionOn = true;
  lenogState.rejectStatus = 0;
});

/* ── Lenog → ODOS ─────────────────────────────────────────────────────── */

test("a valid Lenog integration token gets ok and nothing else", async () => {
  const res = await callStatus({ Authorization: `Bearer ${await lenogToken()}` });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, system: "ODOS" });
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("no token, or not a bearer token, is 401", async () => {
  const cases: Record<string, string>[] = [
    {},
    { Authorization: "Basic abc" },
    { Authorization: "Bearer" },
  ];
  for (const headers of cases) {
    const res = await callStatus(headers);
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: "invalid_token" });
    assert.match(res.headers.get("www-authenticate") ?? "", /invalid_token/);
  }
});

test("tokens that are not Lenog integration tokens are 401", async () => {
  const now = Math.floor(Date.now() / 1000);
  const cases: Record<string, TokenOverrides> = {
    "ID-token typ": { typ: "JWT" },
    "no typ": { typ: null },
    // An ID token for this system carries the bare client ID as audience.
    "ID-token audience": { aud: CLIENT_ID },
    "another system's audience": { aud: "lenog-integration:someone-else" },
    "wrong issuer": { iss: `${ISSUER}/` },
    "wrong subject": { sub: "user-123" },
    expired: { exp: now - 120 },
    "no exp": { exp: null },
    "signed by another key": { key: otherKey },
  };
  for (const [name, overrides] of Object.entries(cases)) {
    const res = await callStatus({
      Authorization: `Bearer ${await lenogToken(overrides)}`,
    });
    assert.equal(res.status, 401, name);
  }
});

test("an unsigned or HMAC token is 401", async () => {
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const claims = {
    iss: ISSUER,
    aud: `lenog-integration:${CLIENT_ID}`,
    sub: "lenog",
    exp: Math.floor(Date.now() / 1000) + 60,
  };
  for (const alg of ["none", "HS256"]) {
    const token = `${b64({ alg, typ: "los-integration+jwt", kid: KID })}.${b64(claims)}.${alg === "none" ? "" : "c2ln"}`;
    const res = await callStatus({ Authorization: `Bearer ${token}` });
    assert.equal(res.status, 401, alg);
  }
});

test("the integration API sends no CORS grant to browsers", async () => {
  const res = await callStatus({
    Authorization: `Bearer ${await lenogToken()}`,
    Origin: "https://evil.example",
  });
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  assert.equal(res.headers.get("access-control-allow-credentials"), null);
});

/* ── ODOS → Lenog ─────────────────────────────────────────────────────── */

test("the connection check gets a token once and reuses it", async () => {
  const issuedBefore = lenogState.tokensIssued;
  const first = await checkLenogConnection();
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.ok(first.ok && first.system.name === "ODOS" && first.system.id === 3);
  const second = await checkLenogConnection();
  assert.equal(second.ok, true);
  assert.equal(lenogState.tokensIssued - issuedBefore, 1);
  // Neither the token nor the secret is in what the browser receives.
  const body = JSON.stringify([first, second]);
  assert.doesNotMatch(body, /integration-token-/);
  assert.equal(body.includes(CLIENT_SECRET), false);
});

test("a 401 from Lenog gets one fresh token, then gives up", async () => {
  lenogState.rejectStatus = 1;
  const issuedBefore = lenogState.tokensIssued;
  const retried = await checkLenogConnection();
  assert.equal(retried.ok, true);
  assert.equal(lenogState.tokensIssued, issuedBefore + 1);

  lenogState.rejectStatus = 5;
  const callsBefore = lenogState.statusCalls;
  const failed = await checkLenogConnection();
  assert.equal(failed.ok, false);
  assert.ok(!failed.ok && failed.error === "invalid_token");
  assert.equal(lenogState.statusCalls - callsBefore, 2);
});

test("connection turned off in Lenog is reported as such", async () => {
  lenogState.connectionOn = false;
  lenogState.rejectStatus = 1; // force a new token
  const result = await checkLenogConnection();
  assert.equal(result.ok, false);
  assert.ok(!result.ok && result.error === "unauthorized_client");
  assert.match(!result.ok ? result.message : "", /not turned on/);
});

test("Lenog without the data-connection revision is reported as such", async () => {
  lenogState.grantSupported = false;
  lenogState.rejectStatus = 1; // force a new token
  const result = await checkLenogConnection();
  assert.ok(!result.ok && result.error === "unsupported_grant_type");
  assert.match(!result.ok ? result.message : "", /not published/);
});

test("the admin connection endpoints need a signed-in super admin", async () => {
  const get = await fetch(`${origin}/api/admin/lenog-connection`);
  assert.equal(get.status, 401);
  const post = await fetch(`${origin}/api/admin/lenog-connection/test`, {
    method: "POST",
  });
  assert.equal(post.status, 401);
});

/* ── ODOS → TMS through Lenog's relay ─────────────────────────────────── */

test("TMS data is read through Lenog's relay, found by client ID", async () => {
  // Listed under another name: the stable client ID is what matches.
  lenogState.links[0].name = "Lenog Task Management";
  const result = await integration.fetchFromTms("tasks", {
    updatedSince: "2026-10-01T00:00:00Z",
    limit: "50",
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok && result.body, {
    items: [{ id: 1, title: "A TMS task" }],
    nextCursor: null,
  });
  assert.deepEqual(lenogState.relayCalls, [
    "7/tasks?updatedSince=2026-10-01T00%3A00%3A00Z&limit=50",
  ]);
});

test("without client IDs in /links, TMS is found by Lenog's name for it", async () => {
  // Also a new ID: the cached lookup (ID 7) is refused as unknown_system,
  // so ODOS looks the target up again and retries once.
  lenogState.links = [
    { id: 8, name: "Task Management System", resources: ["tasks"] },
  ];
  const result = await integration.fetchFromTms("tasks");
  assert.equal(result.ok, true);
  assert.deepEqual(lenogState.relayCalls, ["7/tasks", "8/tasks"]);
});

test("Lenog's and TMS's refusals come back as their codes", async () => {
  lenogState.links[0].resources = ["tasks"];
  const notLinked = await integration.fetchFromTms("attendance");
  assert.ok(!notLinked.ok && notLinked.status === 403 && notLinked.error === "link_not_enabled");

  lenogState.relayAnswer = { status: 403, body: { error: "forbidden_resource" } };
  const forbidden = await integration.fetchFromTms("tasks");
  assert.ok(!forbidden.ok && forbidden.error === "forbidden_resource");
});

test("TMS rejecting Lenog's token is not mistaken for ODOS's own", async () => {
  // Warm the token, then make TMS reject: Lenog turns that into 502.
  await integration.fetchFromTms("tasks");
  const issuedBefore = lenogState.tokensIssued;
  lenogState.relayAnswer = { status: 502, body: { error: "target_rejected" } };
  const result = await integration.fetchFromTms("tasks");
  assert.ok(!result.ok && result.status === 502 && result.error === "target_rejected");
  assert.equal(lenogState.tokensIssued, issuedBefore);
});

test("the TMS link check reports each resource without its data", async () => {
  lenogState.links[0].resources = ["tasks", "workload"];
  const results = await integration.checkTmsLink();
  assert.deepEqual(
    results.map((r) => [r.resource, r.ok, r.error ?? null]),
    [
      ["tasks", true, null],
      ["workload", true, null],
      ["attendance", false, "link_not_enabled"],
      ["routine-work", false, "link_not_enabled"],
    ],
  );
  assert.doesNotMatch(JSON.stringify(results), /A TMS task/);
  assert.match(lenogState.relayCalls[1], /^7\/workload\?from=\d{4}-\d{2}-\d{2}&to=/);
});
