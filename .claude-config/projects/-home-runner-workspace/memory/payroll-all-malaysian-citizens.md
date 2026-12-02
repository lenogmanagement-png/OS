---
name: payroll-all-malaysian-citizens
description: Every worker on this company's payroll is a Malaysian citizen, so EPF always runs on Third Schedule Parts A/E
metadata:
  type: project
---

Confirmed by the user on 2026-08-24: all manpower on the payroll are Malaysian citizens. EPF therefore always reads Act 452 Third Schedule Part A (under 60) or Part E (60 and over), never Part C or F.

**Why:** `statutoryFor()` takes an `EpfStatus` parameter that defaults to `"citizen"`. That default is a stated business fact, not a placeholder waiting to be replaced by reading `manpower_personal_details.nationality` (free text, and misreading it would move real money on live payroll).

**How to apply:** Don't plumb nationality into the payroll path or "fix" the default. The parameter exists for the quotation calculator, which prices positions rather than people and may need Part F for a foreign worker.
