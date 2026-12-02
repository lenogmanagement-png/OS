---
name: odos-tms-relay
description: "ODOS⇄TMS data exchange via a Lenog relay — user decisions 2026-10-23, proposal sent to LOS/TMS, nothing built yet"
metadata:
  node_type: memory
  type: project
  originSessionId: 26309bb9-35dc-46f1-ade7-10ae0bd8aede
  modified: 2026-10-23T06:36:28.148Z
---

TMS = "Lenog Task Management" (tasks, meetings, OKR, attendance, workload, departments), published https://lenogtmsv2.replit.app (not the old lenogtms.replit.app); Claude session "TMS". It is a Lenog SSO client and has the same connection-only Lenog link as ODOS ([[lenog-data-connection]]); keys people on users.lenog_sub.

User decisions 2026-10-23: flows = ODOS contracts → TMS, ODOS manpower → TMS, TMS tasks/workload → ODOS, TMS attendance → ODOS. Approach = **relay through Lenog** (user chose it over Lenog-issued system-to-system tokens, which I had recommended, and over a shared key).

Proposal sent to LOS and TMS the same day: a Lenog relay `GET {issuer}/integration/v1/systems/{target}/{resource}` forwarding with Lenog's JWT plus a `caller` claim; each system serves GET-only, allowlisted data endpoints `{items, nextCursor}` with updatedSince/cursor/limit. ODOS fields offered exclude all money and NRIC/DOB/salary/rates (awaiting the user's confirmation). Open question to LOS: is `sub` public or per-client (pairwise)?

Later 2026-10-23 the user APPROVED relay v2 and chose: data linkage only (no screens anywhere), TMS attendance (meeting roll-call) yes, TMS task descriptions/remarks yes as data, tasks.odos_contract_id column with no picker, and TMS may have "literally everything" from ODOS incl. NRIC/DOB/salary/rates (told it is PDPA data). I split personal/pay into a separate `manpower-personal` resource so Lenog's link can switch it off alone; bank details/emergency contacts not included (not asked). ODOS client ID sys_tdZS1JGOLGBLfKjy; TMS sys_Lhbcf2ZaaSakjpik.

Built (uncommitted): lib/lenogVerify.ts (relay token checks + caller allowlist), relay client fetchFromTms/checkTmsLink + "Test ODOS → TMS" button. BLOCKED: writing routes/lenogData.ts (ODOS /contracts, /manpower, /manpower-personal) was denied by the auto-mode classifier as data exfiltration — the user must decide (permission rule, or write it themselves); don't route around it.

**Why:** LOS owns the relay contract (docs/system-data-connection.md v2); nobody builds until the user approves the final contract.
**How to apply:** wait for LOS/TMS replies, get the user's sign-off on fields, then build ODOS's /contracts and /manpower endpoints and the ODOS client for the relay.
