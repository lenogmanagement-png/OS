---
name: hrms-split-project
description: "HRMS was split into its own Repl (session \"HRMS\") on 2026-09-15; ODOS keeps its HRMS module, systems not linked; data import still pending"
metadata: 
  node_type: memory
  type: project
  originSessionId: be7d847f-17b4-40f0-a77b-29e4c68b4e46
  modified: 2026-09-15T08:05:37.262Z
---

On 2026-09-15 the HRMS module was copied out of ODOS into a separate Replit project (Claude session "HRMS", reachable via Remote Control). Published at https://hrms-visual-identity.replit.app and registered as a system in Lenog; sign-in from the Lenog tile works.

- ODOS's HRMS module was deliberately **not** deleted, and the two systems are **not linked** — each holds its own copy of employee data.
- Code went over as a git bundle (HRMS-only tree: HRMS pages, Users admin, Lenog-only sign-in, 13 schema files, `scripts/import-hrms-data.sh`, `scripts/hrms-tables.txt`). Not in HRMS: Offer Letters, Payroll Summary, statutory, record linking.
- HRMS differs from ODOS: new Lenog accounts get view-only `hrms` access (ODOS gives `[]`); /login auto-redirects to Lenog.
- **Data import is pending** and waits for the user's go-ahead — ideally after the `ep-wispy-bonus` Sept 1–15 data is recovered (see [[lenog-sso-rollout]]). The ODOS side runs the README's `pg_dump -t` export (read-only); the HRMS session restores it into HRMS's **published production** database, not its workspace `DATABASE_URL` one.

**Why:** the user wants HRMS as its own system; migration timing depends on the ODOS database recovery.
**How to apply:** don't delete ODOS's HRMS module or link the systems unless asked; coordinate any HRMS data move with the HRMS session, never send data or credentials through cross-session messages.
