---
name: combined-contract-shelved
description: "Combined Contract" (merging parent contracts) was designed with the user 2026-09-25 then shelved — nothing built; decisions so far
metadata:
  type: project
---

On 2026-09-25 the user explored merging 2+ parent contracts into a **"Combined Contract"**, then said "lets cancel this first and not do it now". Nothing was built or changed.

Decisions the user made during the discussion (reuse if it comes back):
- Must NOT reuse `parentContractId` (null = contract / non-null = SRF is relied on in ~190 places); plan was a separate additive group table + nullable link on contracts.
- Superadmin-only merge; only same SoR Type may merge (block otherwise); superadmin types the combined name.
- Each child contract keeps its own details and data; transmittals stay per child, never at combined level.
- Shows only on the contract record page: card expands to "Whole Contract" button + one button per child.
- Whole Contract view is strictly view-only; card figures summed, dates earliest start → latest end, status Active while any child active.
- Add/remove/un-merge supported; one group per contract, no nesting, child SoR type locked while merged; searching a child CTR shows the combined card expanded.
- Name on screen: "Combined Contract" (not "parent", which already means today's contracts).
- Still unanswered: SRF numbering across children (assumed per child), whether different clients may merge.

**How to apply:** if the user raises merging/grouping contracts again, start from these decisions instead of re-asking.
