---
name: hsems-split-project
description: "HSE MS copied to its own Repl (session \"HSEMS\") on 2026-09-15; ODOS keeps its HSE module; contracts snapshot, no Competency/employee links; not yet live"
metadata: 
  node_type: memory
  type: project
  originSessionId: be7d847f-17b4-40f0-a77b-29e4c68b4e46
  modified: 2026-09-15T09:05:21.461Z
---

On 2026-09-15 the HSE MS module was copied out of ODOS into a separate Replit project (Claude session "HSEMS", Remote Control), the same way as [[hrms-split-project]]. Bundle commit 3f4f237 applied there as 7e86ca2; install, typecheck and both builds passed.

User's scope decisions:
- **Contracts:** HSEMS has a slim read-only `contracts` table (id, parent_contract_id, ctr_number, description, client, plant, contract_start/end_date, cancelled — same names/types as ODOS) plus read-only `GET /api/contracts`. Refreshed only by re-import (CSV via `\copy`).
- **Training & Competency left out**; no employees/HRMS tables. `employee_id` on hse_manpower, hse_manpower_database, hse_ppe_issuance is a plain integer (FK removed).
- Public `/toolbox-attendance/:token` kept; QR codes printed from ODOS still point at ODOS.
- Scheduled Waste signature image hidden when absent (no signature store in HSEMS).

Systems are **not** linked. ODOS's HSE screens were removed on 2026-09-17; its HSE data stays until exported.

**Published 2026-09-15** at https://hse-management-system.replit.app (public; the first publish failed with an undiagnosed "issue publishing your artifact", a public republish succeeded; publishing applied the schema to its production DB).

Lenog sign-in works there since 2026-09-15 (SSO_* set on the published app). SSO creates accounts as role `user` with `moduleAccess []`, and a fresh DB has no super admin, so the first person hits the app's 404 — the user set their own row to `super_admin` via Replit's Database pane to break in.

**Import decision (recommended, not yet run):** keep `users`, `login_logs`, `sub_departments` in hse-tables.txt (HSE rows carry FK user ids, so dropping `users` breaks the FK push), REMOVE `sso_identities` (ODOS-minted subjects may not match HSEMS's Lenog client; email linking is the fallback), run with `--replace`, then clear `sessions`, then re-check the user's own role.

**Still pending, each needing user approval:** Object Storage for uploads (HSE photos are on-disk files, lost on autoscale redeploy), publishing, and the data import (`scripts/import-hse-data.sh hse-data.dump hse-contracts.csv`, into the **published production** DB, after the Sept 1–15 recovery).

**2026-09-17:** HSE MS (incl. Training & Competency and the public toolbox QR page) was removed from ODOS; QR codes printed from ODOS no longer work. ODOS still holds all HSE tables and data for the pending export — don't delete those schema files.

**How to apply:** coordinate HSE data moves with the HSEMS session; never send data or credentials in cross-session messages; don't drop ODOS's HSE tables unless asked (the module's screens are already removed).
