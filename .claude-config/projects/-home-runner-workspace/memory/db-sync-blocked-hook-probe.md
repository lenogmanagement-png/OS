---
name: db-sync-blocked-hook-probe
description: db:sync is blocked by a pre-existing contracts.hook_probe column drift, holding back all additive schema changes
metadata:
  type: project
---

As of 2026-08-24, `pnpm --filter @workspace/scripts run db:sync` refuses to apply
anything because the live database has a `contracts.hook_probe` column that is
not in the Drizzle schema — `push` would DROP it, which the guard treats as
destructive. Every *additive* pending change (new tables) is held back behind it.

`hook_probe` has zero references anywhere in the codebase; it looks like a
leftover probe column, but removing it is a production data decision.

**Why:** New tables silently never reach the deployed database, so a freshly
built feature fails at runtime with `relation "..." does not exist` even though
the code is correct and typechecks.

**How to apply:** After adding tables, run `db:sync` and read its output. If it
reports this blocker, tell the user the tables were not applied and that
`hook_probe` needs a human decision first — do not run `pnpm --filter db push`
to work around it, since that would drop the column.
