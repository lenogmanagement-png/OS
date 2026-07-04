---
name: Drizzle numeric columns are strings
description: Type mismatch between client numbers and pg numeric columns, and how routes should validate
---

Postgres `numeric(...)` columns are represented as **strings** in Drizzle (both on insert values
and in `$inferSelect`). `drizzle-zod`'s `createInsertSchema` therefore types those fields as
`z.string()`, which does NOT match a client that sends JSON numbers.

**How to apply:** For routes that accept numeric money/quantity fields, do not reuse the
drizzle-zod insert schema verbatim for request bodies. Write a small route-level zod that accepts
`number | string | null`, rejects non-finite strings, and normalises to a fixed-precision string
(e.g. `n.toFixed(2)`) before insert/update. Reads come back as strings, so roll-up math must
`Number(...)` them first.

**Why:** silently passing a JS number into a numeric column works by luck via the pg driver but is
untyped (`as any`) and skips validation; a garbage string would otherwise be coerced to null and
create empty rows.
