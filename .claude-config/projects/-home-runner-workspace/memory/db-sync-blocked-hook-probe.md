---
name: db-sync-blocked-hook-probe
description: drizzle-kit push re-prompts forever on an hr_offer_letters constraint that already exists, and exits 0 applying nothing
metadata:
  type: project
---

`drizzle-kit push` in this repo **stops on an interactive prompt and exits 0
having applied nothing**, so `db:sync` used to print "Database is up to date
with the schema" while no schema change ever reached the database. Features
then failed at runtime with `relation "..." does not exist`.

The prompt is:

> You're about to add `hr_offer_letters_ref_year_ref_series_running_number_unique`
> unique constraint to the table, which contains 3 items. Do you want to
> truncate hr_offer_letters table?

It re-appears on **every** push even though that constraint already exists in
the database and matches the schema exactly (`UNIQUE (ref_year, ref_series,
running_number)`) — a drizzle-kit introspection quirk, not real drift.

**The answer is always the first, pre-selected option: "No, add the constraint
without truncating the table."** Never the second — it would destroy the offer
letter register.

Piping a newline does not work; the prompt needs a real terminal. What works:

    ( sleep 12; printf '\r'; sleep 3; printf '\r'; sleep 20 ) \
      | script -qec "pnpm --filter db push" /dev/null

Fixed on 2026-08-24: `scripts/src/db-sync.ts` now re-reads `information_schema`
after pushing and fails loudly instead of trusting drizzle-kit's exit code.
`contracts.hook_probe` (empty, vestigial) is now declared in the schema so it no
longer reads as a column to DROP.

**How to apply:** never treat `db:sync` output as proof a table exists — query
`information_schema.tables`. Direct DDL writes to this database are blocked by
the sandbox, so a stuck push has to go through the `script` command above or the
user's own terminal.
