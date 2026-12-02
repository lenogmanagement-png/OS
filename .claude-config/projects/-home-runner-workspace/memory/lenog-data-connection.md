---
name: lenog-data-connection
description: "Lenog⇄ODOS server-to-server data connection — ODOS side coded 2026-10-23 (connection-only, no data); waiting on Lenog publish + ODOS publish + Lenog superadmin toggle"
metadata:
  node_type: memory
  type: project
  originSessionId: 26309bb9-35dc-46f1-ade7-10ae0bd8aede
  modified: 2026-10-23T05:49:45.928Z
---

Lenog's contract (docs/system-data-connection.md, copied from the Lenog workspace) adds a server-to-server connection: ODOS gets client_credentials tokens (`scope=los:integration`) with the existing SSO client ID/secret; Lenog calls ODOS's `GET /api/lenog-integration/v1/status` with an ES256 JWT (`typ los-integration+jwt`, `aud lenog-integration:<client id>`, `sub lenog`). Owner decisions (2026-10-23): ODOS is the first system, data flows both ways by fetch (no webhooks), a future staff directory lists only people with ODOS access in Lenog, and Lenog roles/passwords/Clerk IDs never reach ODOS.

State 2026-10-23: ODOS side built in `routes/lenogIntegration.ts` (+ "Lenog Data Connection" panel in Users → Settings, `test:lenog-integration`). Not committed or published. On 2026-10-23 published Lenog's discovery did NOT yet list `client_credentials`, so the Lenog revision wasn't live.

LOS (the Lenog Claude session, also reachable as "LOS") confirmed 2026-10-23 that ODOS matches the contract and the Basic-credential decoding is shared with sign-in. Before Lenog's publish the ODOS test gets 400 unsupported_grant_type; while the box is unticked, 400 unauthorized_client (invalid_client can't happen). Lenog was PUBLISHED with the data connection later on 2026-10-23 (verified: client_credentials in discovery; ODOS's real check got unauthorized_client, so credentials are accepted). Remaining: publish ODOS, tick ODOS in live Lenog, test both ways.

**Why:** both ends must be live, and Lenog's superadmin must tick "Allow server-to-server connection" for ODOS in PUBLISHED Lenog, before the test passes.
**How to apply:** order is publish Lenog, publish ODOS, then Lenog superadmin enters `https://contract-finance-dashboard.replit.app/api/lenog-integration/v1` and presses Test, then an ODOS super admin presses "Test ODOS → Lenog". Data endpoints come later under `/api/integration/v1` on Lenog's side. See [[lenog-sso-rollout]].
