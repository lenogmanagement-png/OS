---
name: lenog-sso-rollout
description: "Lenog (separate Replit, own Claude session \"Lenog\") is the OIDC provider for this app's SSO; launch checklist and pending decisions as of 2026-09-14"
metadata: 
  node_type: memory
  type: project
  originSessionId: b562260e-df0f-46ee-8d77-869170a5985a
  modified: 2026-09-14T09:54:20.538Z
---

Lenog is the staff login system and OIDC provider for this app (routes/ssoAuth.ts). It lives in a separate Repl; I can't edit it — coordinate via SendMessage to the "Lenog" session. The user must approve any publish or production-data change on either side.

LAUNCHED 2026-09-14: published sign-in via published Lenog verified (user 2 linked to the published issuer). Workspace SSO_* Secrets now hold the PUBLISHED values, so the dev copy's Lenog button no longer works (dev Lenog is private, and its callback isn't registered on published Lenog).

Follow-up 2026-09-14 (per Lenog's revised guide, user's choice): Lenog grant = approval — unknown users get an approved `user` account and pending accounts are approved on sign-in, both with moduleAccess [] (never null = all modules); SSO sessions capped at 1 day; access_denied → sso_error=no_access. Coded + typechecked; needs publish.

State on 2026-09-14:
- Dev end-to-end sign-in verified (faiq@lenog.com.my, user 2, linked by email).
- Published Lenog issuer: https://lenog-operating-system.replit.app/api, portal URL .../app. Published Lenog has its OWN prod database, copied once from dev at first publish (an earlier "shared DB" claim was wrong). It holds a copy of this app's registration, so the same Client ID/secret work; only SSO_ISSUER, SSO_REDIRECT_URI, SSO_PORTAL_URL change for published. Registration edits must be made in PUBLISHED Lenog's Superadmin Portal. Prod signing key started as a copy of dev's; rotated 2026-09-14 to kid 0f30ec4a-bfdc-4f93-9cfc-ee044f00d077 (verified from here). Lenog's dev URL was set back to private. `sub` differs between dev and published (separate Clerk instances).
- This app's published address: https://contract-finance-dashboard.replit.app. Published Lenog registration verified (published callback accepted, dev callback rejected). Dev sso_identities row deleted with approval on 2026-09-14 (0 rows left). Published app inherits workspace SSO_* Secrets (dev values) unless overridden for the deployment.

**Why:** sso_identities.user_id is UNIQUE and dev/published share this app's prod DB, so dev test links would cause sso_error=conflict on published Lenog.
**How to apply:** at launch — with the user's approval then — delete dev-issuer sso_identities rows (user chose this over a schema change), have the user add published addresses to Lenog's registration and drop the dev ones, set published SSO_* Secrets. Staff export done 2026-09-14: 22 approved users (all usable scrypt hashes) imported into published Lenog; export file deleted. The auto-mode classifier blocks prod password-hash reads and settings self-edits — the user ran it by pasting the command.
