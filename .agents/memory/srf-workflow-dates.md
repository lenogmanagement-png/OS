---
name: SRF workflow date chronology
description: Real-world ordering of SRF date fields — needed when computing turnaround/duration metrics
---

# SRF date field chronology (contracts table, child SRF rows)

The `contracts` table stores several date fields as free `text` (ISO `YYYY-MM-DD`, some blank). Their real-world chronological order — confirmed against live data (~900 SRFs) — is:

`srfDate` → `poDate` → `dateEnd` (job completed) → `invoiceDate` → `scSubmissionDate` (Service Confirmation submitted) → `erpDate` (payment/ERP)

**Key non-obvious fact:** the invoice is issued **before** the Service Confirmation is submitted. `scSubmissionDate >= invoiceDate` in ~711 rows vs only ~4 the other way. So do NOT compute "invoice turnaround" as `scSubmissionDate → invoiceDate` — it yields mostly negative spans that get filtered out, leaving a handful of anomalies that produce a wildly inflated average (seen: 155 days instead of the real ~12.5).

**Correct duration definitions used in the Performance module:**
- SRF turnaround = `srfDate → invoiceDate`
- Service Confirmation = `dateEnd → scSubmissionDate`
- Invoice turnaround = `dateEnd → invoiceDate`
- Payment = `invoiceDate → erpDate`

**Why:** durations must go earlier-date → later-date or the span is negative and dropped. Getting the direction wrong silently skews averages instead of erroring.

**How to apply:** when adding any new elapsed-time metric, verify the two dates' real ordering against DB data first; filter negative and null spans; average only over rows where both dates exist.

## Staff attribution & approval fields
- There is **no** dedicated staff/assignee/owner column. `requester` holds staff names (Jonita, Akmal, George…) and is the de-facto staff dimension; ~70 SRFs have blank requester (bucket as "Unassigned").
- MCS/CWC/SRF-submission are **status strings only** (`mcsDocStatus`: Signed/Approved/Pending; `cwcApproval`: Yes/No) — there are NO approval-date columns, so true approval *speed* cannot be measured without a schema change. Report completion/approval rates instead, and be explicit in the UI.
