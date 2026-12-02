---
name: hrms-external-manpower-sync
description: "HRMS → ODOS External Manpower sync built 2026-10-30 (uncommitted, unpublished); user rules on overwrite/delete; export to HRMS waits for publish"
metadata:
  node_type: memory
  type: project
  originSessionId: e1e8cb5e-56cd-4bfc-b193-a436c9b6b91d
  modified: 2026-10-30T05:44:20.829Z
---

Built 2026-10-30 with the HRMS session ("HRMS", bridge peer). HRMS is the only editor of its External Manpower Database; ODOS receives it by signed push (`/api/integrations/hrms/v1/external-manpower`, HMAC with `ODOS_SYNC_SECRET`) and a 15-minute pull of HRMS's snapshot. Design and rules are written up in replit.md ("HRMS External Manpower sync") and CLAUDE.md.

User decisions (2026-10-30): HRMS overwrites only fields that don't affect the contract. The user said "will this affect the contract inside. if no, let hrms overwrite it". So it overwrites position, attached to, contract owner (= HRMS Contract PIC, user-confirmed), dates, phone and remark, but **not name, IC or salary** (claims, payroll lookup and the MCS match on the name; the IC drives EPF age; salary feeds live cost). Delete in HRMS → placements Inactive + "Removed in HRMS". Link by `odosManpowerIds`, else unique IC. One-time copy ODOS → HRMS: the user said "you help me import to hrms".

State at end of 2026-10-30: code done, root typecheck clean, 36-check end-to-end test passed on a scratch DB (dropped). Dev DB has the new table and column (db:sync). Not committed, not published. **Prod schema DONE 2026-10-30**: the user ran the DDL (3 tables + `manpower.hrms_id`) via `! psql $PROD_DATABASE_URL --single-transaction`, and I verified it read-only. My own prod write was blocked by the auto-mode classifier. `db:sync` against prod stalls on a phantom: prod's unique constraint is named `facility_request_workflows_primary_booking_id_key`, but drizzle expects `..._unique`. Renaming it was suggested as optional and has not been done.

**Why:** a manpower placement is per contract, while an HRMS person is not. Contract-side matching makes name, IC and salary unsafe to overwrite.
**How to apply:** next steps, in order:
1. (done) Prod schema.
2. The user sets `ODOS_SYNC_SECRET` in both projects and `ODOS_SYNC_URL` in HRMS.
3. Publish ODOS.
4. HRMS "Test connection" should get "pong".
5. Run `PGOPTIONS="-c default_transaction_read_only=on" DATABASE_URL=<prod> node artifacts/api-server/export-hrms-manpower.mjs tmp/odos-external-manpower.json`.
6. The user uploads that file in HRMS (super admin, Manpower Database page).
7. Check Users → Settings → HRMS sync panel.

Never send the file or its contents through session messages. See [[hrms-split-project]], [[database-switch-2026-09-17]].
