# Prerequisites for CAPA cross system access

All gates below remain pending until verified evidence is accepted. Assign named
owners to the roles. Inclusion in this handover does not verify URLs, identity
provider capabilities, deployed credentials or production access.

| Gate | Owner role to assign | Required evidence |
|---|---|---|
| Environment/data ownership | OPS and Management System owners | Confirm target Replits, source versions, OPS origin and actual database ownership without exporting secrets; approve isolated development data |
| User access policy | OPS access owner | Existing approval/OEBT rules and legacy NULL behavior confirmed; explicit authorized test users; Management admin alone denied |
| Provider capability | Identity-provider owner | Verified discovery/keys and resource-token/delegation flow, confidential client auth and rotation; stop if unsupported |
| Delegation contract | Identity and OPS security owners | Exact issuer, audience, client ID, redirect URIs, scope, token type, subject/actor mapping, lifetime, refresh and revocation |
| Stable mapping | OPS and identity owners | Trusted resource subject maps to existing OPS issuer/subject identity; unknown or ambiguous users denied; no automatic account/grant changes |
| OPS auth implementation | OPS backend owner | Namespace-scoped token validation and live permission checks; delegated credentials rejected by legacy write and unrelated routes; no OPS session minting |
| Management backend | Management backend owner | Confidential per-user token handling, fixed upstream paths, no shared cookie/database connection, bounded timeout/retry, safe logs and disabled configuration |
| Network/availability | OPS deployment/security owner | HTTPS routing verified; reviewed production gate change; production NODE_ENV stays production; no broad browser CORS |
| Capability acceptance | CAPA product and OPS owners | Accept available recorded comments/approval fields and unavailable attachments/history/progress, or separately approve verified linked sources |
| Acceptance testing | OPS and Management test owners | Synthetic isolated cross-system security/contract/regression evidence; original OPS remains operational |
| Activation approval | User and system owners | Explicit approval of environment, user scope, auth design, reviewed deployment, monitoring and disable/rollback plan; no two-way editing |

## Acceptance tests for the future external flow

1. Approved linked OEBT readers, including view-only, can list/detail. Unlinked,
   unauthorized, pending and rejected users cannot. Management admin without OPS
   OEBT access cannot read. No fallback account or elevated role is used.
2. Reject expired/tampered/wrong-issuer/wrong-audience/wrong-client/missing-scope
   tokens, ID tokens, API keys and untrusted user/role assertions. Verify key
   rotation, refresh and logout as agreed.
3. Remove the OPS test user's OEBT grant or reject their account. Deny the next
   request even with an unexpired token. Test provider disable/revocation against
   the agreed time bound.
4. Using the same delegated credential, deny POST/PUT/PATCH/DELETE/approval/upload
   on new paths, original OPS mutations and unrelated APIs, even for super admins.
   Verify no CAPA changes occur.
5. Match synthetic authoritative IDs, printed numbers, dates, action arrays, nulls
   and recorded comments. Check filtering/search/pagination and all error classes.
6. Display unavailable capability states without inventing attachments, discussions,
   audit events or approval percentages; expose no unrelated contract files.
7. Verify no tokens/report bodies in logs, frontend assets or shared caches, no
   arbitrary upstream URL/redirect proxying and no duplicate persistent CAPA store.
8. Rerun existing OPS authorization/CAPA regressions and isolated cross-system tests.
9. Demonstrate disabling external access and revoking credentials without deleting
   records or disrupting the original OPS UI; obtain explicit production approval.

This checklist authorizes no activation. Existing schema, records, attachments,
workflows, permissions and connections stay intact. Two-way editing, migration,
replication, attachment import and automatic provisioning remain outside scope.
