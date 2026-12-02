#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Fill priced placeholders in a tender exhibit PDF, in place, without restyling it.

Why this exists
---------------
The obvious way to fill a placeholder is to draw a white rectangle over it and
print the number on top. It looks correct on screen and it is wrong: the
placeholder text survives in the content stream, so the moment an evaluator
selects the table, copies it into a comparison sheet, or runs the pack through a
parser, the original word reappears behind the rate. This script removes the
placeholder from the content stream by redaction instead, then writes the value
on the placeholder's own baseline, centred in the same cell, at the same size.

Two subcommands:
    list    inspect every placeholder and the row label beside it
    fill    write values into the placeholders, in list order

Always run `list` first. Row order in a PDF is not guaranteed to be the order a
human reads, and multi-line row labels are where a blind top to bottom fill slips
by one and silently misprices every row below.

Usage
-----
    python fill_exhibit.py list  --pdf EXHIBIT.pdf
    python fill_exhibit.py list  --pdf EXHIBIT.pdf --placeholder "<TO BE QUOTED>"
    python fill_exhibit.py fill  --pdf EXHIBIT.pdf --values rates.json --out FILLED.pdf

rates.json is a list, one entry per placeholder in list order. Use null to leave
a placeholder untouched:

    ["1,200", "990", "1,220", null, null]

Requires: pymupdf. Install with `pip install pymupdf --break-system-packages`.
"""

import argparse
import json
import os
import sys

try:
    import fitz  # pymupdf
except ImportError:
    sys.exit("pymupdf is required.  pip install pymupdf --break-system-packages")

DEFAULT_PLACEHOLDER = "<PLEASE QUOTE>"


# --------------------------------------------------------------- discovery
def find_placeholders(doc, needle):
    """Return placeholders in document order: page, rect, and the text beside it."""
    out = []
    for pno in range(doc.page_count):
        page = doc[pno]
        rects = sorted(page.search_for(needle), key=lambda r: (round(r.y0, 1), r.x0))
        if not rects:
            continue
        words = page.get_text("words")  # x0, y0, x1, y1, word, block, line, word_no
        for r in rects:
            label = label_for(words, r)
            out.append({"page": pno, "rect": r, "label": label})
    return out


def label_for(words, rect, band=9.0, gap=6.0):
    """Text sitting to the left of a placeholder, within a vertical band."""
    mid = (rect.y0 + rect.y1) / 2.0
    picked = [w for w in words
              if w[2] < rect.x0 - gap and rect.y0 - band <= (w[1] + w[3]) / 2.0 <= rect.y1 + band]
    picked.sort(key=lambda w: (round(w[1], 1), w[0]))
    return " ".join(w[4] for w in picked).strip()


def cell_bounds(page, rect, fallback_pad=6.0):
    """Left and right borders of the cell containing rect, from the page line art."""
    lefts, rights = [], []
    for d in page.get_drawings():
        for item in d["items"]:
            if item[0] not in ("l", "re"):
                continue
            if item[0] == "l":
                p1, p2 = item[1], item[2]
                if abs(p1.x - p2.x) < 0.8 and min(p1.y, p2.y) <= rect.y0 and max(p1.y, p2.y) >= rect.y1:
                    (lefts if p1.x <= rect.x0 else rights).append(p1.x)
            else:
                r = item[1]
                if r.height >= rect.height and r.width < 3.0:
                    (lefts if r.x0 <= rect.x0 else rights).append(r.x0)
    left = max(lefts) if lefts else rect.x0 - fallback_pad
    right = min(rights) if rights else rect.x1 + fallback_pad
    if right - left < rect.width:            # implausible, fall back to the text box
        left, right = rect.x0 - fallback_pad, rect.x1 + fallback_pad
    return left, right


def source_size(page, rect, default=10.0):
    """Font size of the placeholder text, so the value matches the rest of the table."""
    for blk in page.get_text("dict")["blocks"]:
        for line in blk.get("lines", []):
            for span in line["spans"]:
                sr = fitz.Rect(span["bbox"])
                if sr.intersects(rect):
                    return span["size"]
    return default


# --------------------------------------------------------------- commands
def cmd_list(args):
    doc = fitz.open(args.pdf)
    found = find_placeholders(doc, args.placeholder)
    if not found:
        print("No occurrences of %r found. Check the exact placeholder wording."
              % args.placeholder)
        return 1
    print("%d placeholder(s) of %r\n" % (len(found), args.placeholder))
    print("%-5s %-5s %-9s %s" % ("idx", "page", "y", "row label"))
    print("-" * 78)
    for i, f in enumerate(found):
        print("%-5d %-5d %-9.1f %s" % (i, f["page"] + 1, f["rect"].y0, f["label"][:52]))
    print("\nConfirm every row label above before filling. Supply a values file "
          "with %d entries in this order, using null to leave one untouched."
          % len(found))
    doc.close()
    return 0


def cmd_fill(args):
    with open(args.values) as fh:
        values = json.load(fh)
    if not isinstance(values, list):
        sys.exit("values file must be a JSON list, one entry per placeholder in list order")

    doc = fitz.open(args.pdf)
    found = find_placeholders(doc, args.placeholder)
    if len(values) != len(found):
        sys.exit("value count (%d) does not match placeholder count (%d). "
                 "Run `list` and align them." % (len(values), len(found)))

    todo = [(f, v) for f, v in zip(found, values) if v is not None]
    if not todo:
        sys.exit("every value is null, nothing to write")

    # Geometry is captured before redaction, because redaction reflows nothing but
    # does invalidate the search results the rects came from.
    plan = []
    for f, v in todo:
        page = doc[f["page"]]
        left, right = cell_bounds(page, f["rect"])
        plan.append({"page": f["page"], "rect": f["rect"], "value": str(v),
                     "centre": (left + right) / 2.0,
                     "size": source_size(page, f["rect"]),
                     "label": f["label"]})

    for pno in sorted({p["page"] for p in plan}):
        page = doc[pno]
        for p in plan:
            if p["page"] == pno:
                r = p["rect"]
                page.add_redact_annot(fitz.Rect(r.x0 - 1.0, r.y0 - 0.5,
                                                r.x1 + 1.0, r.y1 + 0.5), fill=None)
        page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE,
                              graphics=fitz.PDF_REDACT_LINE_ART_NONE,
                              text=fitz.PDF_REDACT_TEXT_REMOVE)

    for p in plan:
        page = doc[p["page"]]
        size = p["size"]
        w = fitz.get_text_length(p["value"], fontname=args.font, fontsize=size)
        baseline = p["rect"].y1 - size * 0.325     # bbox bottom to baseline, Helvetica/Arial
        page.insert_text((p["centre"] - w / 2.0, baseline), p["value"],
                         fontname=args.font, fontsize=size, color=(0, 0, 0))

    doc.save(args.out, garbage=3, deflate=True)
    doc.close()

    ok = verify(args.pdf, args.out, args.placeholder, plan, len(found) - len(plan))
    print("wrote %d value(s), left %d placeholder(s) untouched -> %s"
          % (len(plan), len(found) - len(plan), args.out))
    return 0 if ok else 2


# --------------------------------------------------------------- verification
def verify(src_path, out_path, needle, plan, expected_remaining):
    """Prove the fill landed: values present, placeholders gone, rest of the pack intact."""
    src, out = fitz.open(src_path), fitz.open(out_path)
    ok = True

    if src.page_count != out.page_count:
        print("FAIL page count changed")
        ok = False

    touched = {p["page"] for p in plan}
    for pno in range(min(src.page_count, out.page_count)):
        if pno in touched:
            continue
        if src[pno].get_text() != out[pno].get_text():
            print("FAIL page %d changed but should not have" % (pno + 1))
            ok = False

    remaining = sum(len(out[p].search_for(needle)) for p in range(out.page_count))
    if remaining != expected_remaining:
        print("FAIL %d placeholder(s) remain, expected %d" % (remaining, expected_remaining))
        ok = False

    for p in plan:
        page = out[p["page"]]
        probe = fitz.Rect(p["rect"].x0 - 40, p["rect"].y0 - 2, p["rect"].x1 + 40, p["rect"].y1 + 2)
        if p["value"] not in page.get_textbox(probe):
            print("FAIL value %s missing at page %d, row: %s"
                  % (p["value"], p["page"] + 1, p["label"][:40]))
            ok = False

    src.close()
    out.close()
    print("verification: %s" % ("PASS" if ok else "FAIL"))
    return ok


# --------------------------------------------------------------- entry
def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    for name in ("list", "fill"):
        s = sub.add_parser(name)
        s.add_argument("--pdf", required=True)
        s.add_argument("--placeholder", default=DEFAULT_PLACEHOLDER)
        if name == "fill":
            s.add_argument("--values", required=True, help="JSON list, null to skip")
            s.add_argument("--out", required=True)
            s.add_argument("--font", default="helv", help="helv matches ArialMT metrics")

    args = ap.parse_args()
    if not os.path.exists(args.pdf):
        sys.exit("no such file: %s" % args.pdf)
    return cmd_list(args) if args.cmd == "list" else cmd_fill(args)


if __name__ == "__main__":
    sys.exit(main())
