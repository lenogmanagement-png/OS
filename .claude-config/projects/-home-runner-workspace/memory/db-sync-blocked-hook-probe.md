---
name: db-sync-blocked-hook-probe
description: drizzle-kit push used to stall on a phantom unique-constraint prompt; fixed 2026-08-24 by matching declared column order to what introspection reads
metadata:
  type: project
---

`drizzle-kit push` (and so `pnpm db:sync` and `scripts/post-merge.sh`) used to stop on an interactive "do you want to truncate?" prompt and apply nothing, while exiting 0 — so its output could not be trusted.

**Cause, found 2026-08-24:** drizzle-kit reads a multi-column unique constraint back in the table's *physical* column order, not the constraint's own order. Where a column had been added later than its neighbours, the introspected order differed from the declaration, so drizzle proposed re-adding a constraint that already existed. Fixed in `hr_offer_letters`, `transmittals` and `safe_manhours` by declaring the columns in the order drizzle reads them, with the constraint names pinned (the generated name derives from column order).

**How to apply:** `db:sync` now exits 0 clean and can be trusted again. If a push ever starts prompting about a unique constraint that plainly exists, this is why — compare `drizzle-kit introspect` output against the schema declaration rather than assuming the database is wrong. To verify a change actually landed, run `db:sync` a **second** time: it prints the `+ table` / `+ column` lines and "Database is up to date" on the run that applies, then **nothing at all** when schema and database already agree. Silence on the second run is the confirmation. See [[payroll-all-malaysian-citizens]] for the live-data caution generally.
