---
name: tender-price-exhibit
description: Populate and audit priced tender exhibits, rate schedules, and bid pricing tables — filling quote placeholders directly into the client's own PDF without restyling it, and checking the rates for category inversions, unit mismatches, out of band figures and buried cost heads before anything is submitted. Use this whenever the user mentions a contract price exhibit, priced schedule, schedule of rates, rate card, BOQ, bill of quantities, management fee table, manpower or personnel supply pricing, day rate or call out rate schedule, tender or bid submission pricing, RFQ or ITT pricing response, or shows a PDF containing placeholder text such as "PLEASE QUOTE", "TO BE QUOTED" or "TO BE ADVISED BY TENDERER" — and also when they simply ask to fill in rates, fill a pricing table, complete a bid schedule, or check whether their rates look right, even if they never use the word "tender".
---

# Tender Price Exhibit

Populating a priced exhibit looks like data entry. It is not. These schedules are
normally firm for the whole contract period with no revision mechanism, so an
error found here costs an email and the same error found after award is carried
for years. The job has two halves, and doing only the first is how bad prices get
submitted neatly.

1. **Audit the rates** before they go anywhere near the document.
2. **Populate the client's own file** without disturbing anything else in it.

Read `references/checks-and-traps.md` before starting. It explains why each check
exists and what each failure actually costs, which matters because a check nobody
believes in is a check that gets waved through.

---

## Workflow

### Step 1: Read the contract terms, not just the table

Open the exhibit and find the clauses that govern the price, before looking at any
number. Wording varies by client, so search for the pattern rather than a clause
number. The ones that change how the table must be filled:

- **The payment formula.** Does the column want an additive component (a fee on
  top of salary) or an all inclusive rate? This single question decides whether a
  figure is correct or off by a factor of two.
- **The fee inclusion list.** Everything the fee is deemed to absorb: protective
  equipment, training, medical and insurance floors, mobilisation, permits,
  overhead.
- **The reimbursable list.** What is paid separately at cost and must therefore
  not be built into the fee.
- **Firm rate, volume guarantee and audit clauses.** These set how expensive a
  mistake is.
- **Category assignments**, where positions are split into categories with
  different benefit floors.

Summarise these back to the user in a few lines. If the exhibit is one part of a
larger contract and the referenced exhibits are missing, say which ones you would
need and what you cannot verify without them.

### Step 2: Audit the rates

Build a rates file and run the audit. Populate `band` from the client's own
published ranges and `basis` from the pricing unit, since the two most valuable
checks depend on them.

```bash
python scripts/audit_rates.py --rates rates.json
```

Input schema and every check are documented in the script's own docstring. It
raises: unpriced rows, category inversions within a pricing basis, figures sitting
inside a client published band, offshore against onshore differentials, duplicate
positions, flat overhead recovery, and figures hugging a stated ceiling.

Expect it to find more than a manual read does. A human compares a row to its
neighbours; the check compares every row to every other row.

**Report findings. Do not silently correct them.** A category inversion has two
possible fixes, repricing or querying the client on the category, and they lead to
very different submissions. Present the finding, state which fix you would choose
and why, and let the user decide. If the user overrules a HIGH finding, say once
that the position stands, record it in the review copy, and proceed. Do not
relitigate it on every subsequent turn.

### Step 3: Enumerate the placeholders before writing anything

```bash
python scripts/fill_exhibit.py list --pdf EXHIBIT.pdf
```

This prints every placeholder with its page, position on the page, and the row
label beside it. Check the labels read in the order you expect.

This step is not optional and it is not ceremony. Long position names wrap onto a
second line and the placeholder often sits beside that second line, so a blind top
to bottom fill slips by one at that row and misprices everything below it. The
output still looks perfectly formatted. If the placeholder wording differs, pass
`--placeholder "<TO BE QUOTED>"`.

### Step 4: Fill the client's file in place

Build a JSON list with one entry per placeholder in list order, using `null` to
leave any placeholder untouched, then:

```bash
python scripts/fill_exhibit.py fill --pdf EXHIBIT.pdf --values rates.json --out FILLED.pdf
```

The script removes the placeholder text from the content stream by redaction and
writes the value on the placeholder's own baseline, centred in the same cell, at
the same font size. It preserves line art, so table borders survive. It then
verifies itself: values present against the right rows, placeholder count reduced
by exactly the number written, and every untouched page still extracting
identically to the source. It refuses to run if the value count does not match the
placeholder count.

Never fill a placeholder by drawing a white box over it. That leaves the
placeholder in the text layer, where it reappears the moment anyone copies the
table or runs the pack through a parser. See the reference for why this matters.

**Do not rebuild the exhibit as a new document.** Reconstructing it means retyping
the client's own contract wording, and a transcription error in the client's terms
is a worse exposure than any formatting mismatch. Fill their file.

### Step 5: Produce the review copy, separately

Two documents, never one:

- **Review copy** — priced tables, compliance results, variance notes, open items
  with owners and impacts, blank reviewer and approver blocks, marked as draft and
  not for submission. Default to Markdown unless the user asks otherwise.
- **Submission copy** — the client's file with the priced cells filled and nothing
  else touched. No draft marking, no annotations, no internal commentary.

Give them different filename stems. A single file trying to be both eventually
goes out with internal notes in it.

Produce the review copy by default when the audit raises anything above LOW. If
the user asks only for the filled exhibit, give them that, and say once where the
findings are recorded.

### Step 6: Report what was verified, not what was done

Close by stating what was checked rather than narrating the steps. Specifically:
which rows were confirmed against their labels, which pages are byte identical to
the source, which placeholders were deliberately left, and which findings remain
open. If the user overruled a finding, note that it is recorded in the review copy
and that the submission copy carries no trace of it.

---

## Output conventions

Priced tables use the client's own position titles, character for character,
including their original hyphenation and any typographic quirks. Altering quoted
contract wording inside a priced schedule is its own compliance risk.

In the review copy, mark failing rows visibly inside the priced table itself, not
only in a note further down. A reviewer flipping to the fee table should not be
able to miss a flagged row.

Leave deliberately unfilled cells showing the client's placeholder rather than
blanking them. An empty cell in a priced exhibit can be read as a nil quote; a
visible placeholder cannot.

---

## Scripts

| Script | Purpose |
|---|---|
| `scripts/audit_rates.py` | Run the pricing checks over a rates file, before populating anything |
| `scripts/fill_exhibit.py` | `list` enumerates placeholders with row labels; `fill` writes values into the client's PDF and verifies the result |

Both are standalone CLIs with full docstrings. `fill_exhibit.py` needs pymupdf:
`pip install pymupdf --break-system-packages`.

---

## Where this generalises

The workflow is not specific to one client or one exhibit format. It applies to
any priced schedule where a client issues a document with cells to complete and
terms that fix the price. Bills of quantities, rate cards, day rate schedules and
call out schedules all have the same shape: read the terms, audit the numbers,
enumerate before filling, fill in place, keep the review copy separate.

What changes between clients is the placeholder wording, the category names and
the clause numbering. All three are parameters, not assumptions. If a new exhibit
uses a pattern the checks do not cover, add the check to `audit_rates.py` and the
explanation to `references/checks-and-traps.md` rather than handling it by eye
once and forgetting it.
