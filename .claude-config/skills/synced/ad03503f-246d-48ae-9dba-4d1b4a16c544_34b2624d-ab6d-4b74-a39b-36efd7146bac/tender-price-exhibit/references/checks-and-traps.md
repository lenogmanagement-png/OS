# Checks and Traps in Priced Tender Exhibits

Read this before pricing or populating any exhibit. Each section explains why the
check exists, because a check the operator does not believe in is a check they
will wave through.

## Contents

1. Why these exhibits are unforgiving
2. The nine compliance checks
3. Trap: the fee column that is really a rate column
4. Trap: category inversion
5. Trap: cost heads buried in the fee
6. Trap: no volume guarantee
7. Trap: multi line row labels and off by one fills
8. Trap: the white box fill
9. Two documents, not one
10. Clause patterns to look for

---

## 1. Why these exhibits are unforgiving

Three clauses tend to appear together in personnel supply and services contracts,
and their combination is what makes a pricing error permanent.

- **Firm rates.** The rates are fixed for the contract period with no revision or
  escalation mechanism. An understatement is carried for the full term.
- **No volume guarantee.** The client does not guarantee quantity or continuity of
  service, so fixed overhead cannot be assumed to dilute across a stable headcount.
- **Audit rights.** The client may audit basic salary, overtime, allowances and
  payroll burdens. The composition of every figure has to survive inspection.

Together these mean the review has to happen before submission. There is no
commercial mechanism afterwards.

---

## 2. The nine compliance checks

Run all nine. Report each as Pass, Fail or Open, and never silently omit one.

| Check | What it confirms |
|---|---|
| Completeness | Every row priced, no blanks, no placeholder text left behind |
| Currency | Matches the currency the contract mandates |
| Firm rate declaration | No escalation, indexation or revision language introduced by the bidder |
| Formula alignment | The figure quoted is the component the table asks for, not a different one |
| Category consistency | No higher cost category priced below a lower cost one, same basis |
| Band compliance | No figure sitting inside a band the client published for a different component |
| Position titles | Match the client's wording exactly, character for character |
| Sequence | Row numbering preserved, nothing reordered or dropped |
| Qualification free | No assumptions or caveats embedded inside the priced table |

The last one matters more than it looks. Many tenders treat a qualified price as
non compliant. Check whether the instructions to tenderers permit a separate
assumptions page before writing any caveat anywhere near the priced tables.

---

## 3. Trap: the fee column that is really a rate column

The single most expensive error in this document type.

The client publishes a band for the underlying salary or day rate, then asks the
bidder to quote a management fee in a separate column. The fee is additive: the
payable amount is salary plus fee plus reimbursables. If the quoted fee lands
inside the client's published band for the salary or rate, the bidder has almost
certainly pasted an all inclusive rate into a fee column. Read literally, the
submission then asserts a markup approaching 100 per cent, on a schedule the
client can audit.

**Signal:** the figure sits within the stated band, and often just under its
ceiling, which is the fingerprint of a number derived from the ceiling rather than
built up from cost.

**Do not silently correct it.** Raise it, because the two possible fixes are very
different: repricing the fee, or querying the client on what the column means.
Guessing wrong in either direction loses the bid or the margin.

---

## 4. Trap: category inversion

Contracts commonly assign each position to a category, and set a richer benefit
floor for the senior one. A typical pattern:

| Cost head | Executive | Non-Executive |
|---|---|---|
| Outpatient, annual | 8,000 | 3,000 |
| Hospitalisation and surgical, annual | 50,000 | 8,000 |
| Group term life | same floor | same floor |

Where such a split exists, an Executive position priced below a Non-Executive one
is either an understated fee or a position being priced as though it sat in the
cheaper category. Both are unrecoverable once rates go firm.

Compare **only within the same pricing basis**. A monthly fee and a day rate are
different units and comparing them produces noise that buries the real findings.

This check routinely surfaces more inversions than a human eye does, because the
eye compares a row to its neighbours while the check compares it to every row.

---

## 5. Trap: cost heads buried in the fee

Read the fee inclusion list line by line and count what it actually absorbs.
Mobilisation is the one that hurts. When the fee absorbs all crew change,
non crew change and call back movement, including transit accommodation,
transport to and from the embarkation point and meal allowance, an offshore
rotation of two weeks on and two weeks off means two movements per person per
month funded from a single monthly fee that also has to cover protective
equipment, drug and alcohol testing, regulatory training, the insurance floor,
work permits, overhead and margin.

**Derived check:** an offshore position must price above its onshore equivalent,
and the differential should be tested against the real per movement cost. Where
the differential looks thin, say so with the number attached.

---

## 6. Trap: no volume guarantee

A fee book with a narrow spread across many positions indicates a flat overhead
recovery per head rather than a role specific build up. That is fine when volume
is contracted and exposed when it is not. Ask for the headcount assumption used
to derive the overhead component, and the break even headcount below which the
fee stops recovering fixed cost.

---

## 7. Trap: multi line row labels and off by one fills

Long position names wrap across two lines, and the placeholder often sits beside
the second line rather than the first. A blind top to bottom fill slips by one at
that row and silently misprices every row below it. The document still looks
perfectly formatted.

**Always enumerate placeholders with the adjacent row label and confirm the
mapping before writing anything.** Confirm again after writing, by re-reading each
value back against its row label from the output file rather than trusting the
write order.

---

## 8. Trap: the white box fill

Covering a placeholder with a white rectangle and printing the number on top
looks correct and is not. The placeholder survives in the content stream. Anyone
who selects the table, copies it into a comparison sheet, or runs the pack
through a parser sees the original word behind the rate.

Remove the text by redaction, then write the value. Preserve line art explicitly,
or the redaction takes the table borders with it.

---

## 9. Two documents, not one

Keep these separate and never let them share a filename stem:

- **Review copy.** Priced tables plus compliance results, variance notes, open
  items with owners, and blank reviewer and approver blocks. Marked as draft, not
  for submission.
- **Submission copy.** The client's own file with the priced cells filled and
  nothing else altered. No annotations, no draft marking, no internal notes.

The review copy exists so that concerns are written down somewhere retrievable.
The submission copy exists so that nothing internal ever reaches the client. A
single file trying to be both eventually goes out with internal commentary in it.

---

## 10. Clause patterns to look for

Wording varies by client, so search for the pattern rather than a clause number.

| Pattern | Typical wording | Why it matters |
|---|---|---|
| Firm rates | rates remain firm, not subject to revision | No recovery after award |
| Fee inclusion list | deemed fully inclusive of, shall be inclusive of all cost as below | Defines what the fee absorbs |
| Payment formula | basic salary plus management fee plus reimbursable | Tells you which component the column wants |
| No volume guarantee | does not guarantee the quantity or continuity | Overhead dilution risk |
| Audit rights | shall have the right to audit | Figures must be defensible |
| Reimbursable list | reimbursable at cost, paid at actual net cost, no mark up | What must not be built into the fee |
| Category assignment | a category column beside each position | Drives the benefit floor |
| Placeholder | please quote, to be quoted, to be advised by tenderer | The cells to fill |
