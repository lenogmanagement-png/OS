---
name: MCS final-claim client/server parity
description: Invariants that keep the on-screen MCS Claim Summary equal to the server-persisted contracts.mcs_claim_value.
---

# MCS final-claim parity (data-app Claim Summary ⇄ server mcs_claim_value)

The Stage 5 Claim Summary panel is computed client-side, but the FINAL CLAIM
AMOUNT shown elsewhere (Stage 5 card, Stage 6 "Use MCS Claim") comes from the
server-derived `contracts.mcs_claim_value`. These two numbers MUST match.

## Rules

- **Billing period is 15th→14th.** Days 1–14 belong to the NEXT month; days
  15–31 to the start month. Any day-of-week decision (working-day
  classification, OCR-draft transfer, draft-table display) must go through the
  shared `periodDateFor(day, startMonth, startYear)`, never a raw
  `new Date(year, month-1, d)`. A calendar-date shortcut silently diverges for
  days 1–14 and the panel only reconverges with the server after a reload.
- **Claim formula + rounding must be identical on both sides:** per worker =
  workingDays·dailyNormal + normalHrs·hourlyNormal + otHrs·otHourlyNormal +
  sunPhHrs·otHourlySunday, using the parent contract's Schedule of Rates; sum
  the RAW per-worker claims, then round ONCE with `.toFixed(2)`.
- **The SoR fuzzy matcher is `.find`-order-dependent.** When several SoR rows
  partially match a worker position, the first hit wins — so every SoR query
  feeding a match (client `/contracts/:id/sor` route AND the server recompute)
  must use the SAME `orderBy(createdAt)`, or client/server pick different rates.

**Why:** the claim is server-owned (recomputed on every timesheet entry
POST/PUT/DELETE) but mirrored by a separate client computation; the two drift
whenever a date/rounding/ordering detail differs on only one side.

**How to apply:** if you touch either the client MCS math (mcs-editor.tsx) or
the server recompute (timesheets.ts recomputeMcsClaim + sumEntry/matchSorRow),
change BOTH in lockstep and re-verify a single-sheet SRF matches.

## Known accepted gap

The server sums entries across ALL sheets of a contract; the panel shows only
the loaded month's sheet. They coincide for single-sheet SRFs (the assumed
case) but will differ once a second monthly sheet exists.

## Form freshness caveat

`contract-form.tsx` seeds react-hook-form via a reset that runs ONCE per record
id (guarded by `initializedFor`). Server-derived, read-only fields like
`mcsClaimValue` therefore need a SEPARATE targeted `setValue` effect keyed on
`record?.mcsClaimValue`; invalidating the contract query alone will refetch the
record but the guard blocks re-seeding, so the card/button stay stale.
