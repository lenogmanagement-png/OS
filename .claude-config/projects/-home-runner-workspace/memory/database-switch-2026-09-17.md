---
name: database-switch-2026-09-17
description: ODOS moved off the locked legacy Neon DB onto Replit-managed databases (1 Sept snapshot); APP_DATABASE_URL must stay unset; daily backup project built
metadata:
  node_type: memory
  type: project
  originSessionId: a8ff6d48-927d-49c7-a22b-ffce9011c7d6
  modified: 2026-09-25T08:32:08.765Z
---

On 2026-09-17 the user chose to run ODOS on the 2026-09-01 snapshot instead of waiting for Replit support to unlock `ep-wispy-bonus` (the legacy Neon DB behind a hand-pasted `APP_DATABASE_URL`, password rejected since 2026-09-15; it still holds the Sept 1–15 data).

- **Dev:** Replit dev DB `helium/heliumdb` overwritten with the snapshot (user-approved). Spare untouched copy: database `published_copy` on the same server.
- **Prod:** the published app's Replit-managed production DB (Neon-hosted `ep-late-surf`) already held the identical snapshot; only additive `db:sync` (5 tables + 26 columns) was applied. No rows changed.
- All ID sequences in both DBs advanced by 100,000 (next contract id 115683, user 100024) so recovered Sept 1–15 rows can be merged without collisions.
- `APP_DATABASE_URL` deleted in workspace and published secrets; the app uses Replit's `DATABASE_URL`. Live site verified working 2026-09-17. `sso_identities` started empty → users re-link by verified email.
- `PROD_DATABASE_URL` (copy of the live prod string) is **kept** in the ODOS workspace Secrets at the user's request, for read-only checks; no code reads it. Use it via the running API server's env (`/proc/<pid>/environ`) since the shell's env predates it; never print it.

**Daily backups:** separate Replit project "ODOS Backup" (bundle `tmp/odos-backup.bundle`, commit d3adf7b): Scheduled Deployment `node backup.mjs` at 18:00 UTC (02:00 MYT), pg_dump verified then uploaded to that Repl's App Storage as `odos/odos-YYYY-MM-DDTHHMM.dump`, 30-day retention keeping ≥7 newest; `restore.mjs` lists/downloads, restore is manual. Its `SOURCE_DATABASE_URL` is a *copy* of ODOS's prod string — if runs fail with auth errors, re-copy it.

**Open credential exposure — AFFECTS PRODUCTION (2026-09-17):** the `neondb_owner` password is shared by all three Neon endpoints (`ep-autumn-haze`, `ep-wispy-bonus`, and the LIVE `ep-late-surf`). It was pasted into chat on 2026-09-15 (in git history via Replit auto-commit 39c0d5f, `.claude-config` transcripts) and the full prod connection string was printed into chat on 2026-09-17 by a flawed check command I gave (`${VAR:-...}` expands to the value when set — never use that pattern for secrets; use `[ -n "$VAR" ] && echo set`). The user had earlier chosen to skip rotation believing it was only the unused copy; I then advised rotating: regenerate prod credentials in the Database pane, republish ODOS, update `SOURCE_DATABASE_URL` in ODOS Backup. **If not yet confirmed rotated, raise it again.**

**Why:** a pasted copy of a Replit-managed connection string went stale and locked everyone out.
**2026-09-17 incident:** prod (`ep-late-surf`) returned "The project is undergoing maintenance" to every query 05:24–05:37 UTC and showed 0 B in the Database pane; only ODOS was affected (HRMS/HSEMS fine). It recovered with data intact (226 contracts changed and 54 created that morning were all present). User did not regenerate anything — provider-side. A verified one-off backup was saved at `tmp/odos-production-backup-2026-09-17T1341.dump` (tmp/ and *.dump are in .gitignore/.replitignore).

**Dev refreshed from live, 2026-09-25 08:30 UTC (user request):** one-way, one-time copy, prod only read (`pg_dump --data-only`). All 98 tables replaced except the login tables `sessions`, `sso_identities`, `login_logs`, `login_failed_attempts`, `blocked_ips`, `manpower_sessions` (kept as dev had them); `users` WAS copied. Row counts verified identical, sequences ahead. This removed dev's copy of the 4 contracts a super admin deleted on live 2026-09-23 (1433, 1434, 8439, 8440 — 2,108 SRFs; user chose "mirror live"). Pre-refresh dev backup: `tmp/workspace-db-backup-20260925T0829Z.dump` (the only recent copy of those 4 contracts besides `published_copy`/daily backups). The dev DB is NOT linked to prod — the user explicitly does not want it connected.

**How to apply:** never re-add `APP_DATABASE_URL`; treat `published_copy` as a spare; check backup runs before risky DB work. See [[hrms-split-project]], [[hsems-split-project]].
