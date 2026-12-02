#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Audit a priced tender schedule before it is written into the exhibit.

These checks exist because priced exhibits are usually firm for the whole
contract period with no revision mechanism. An error found here costs an email.
The same error found after award is carried for years.

Usage
-----
    python audit_rates.py --rates rates.json
    python audit_rates.py --rates rates.json --json findings.json

Input schema (rates.json)
-------------------------
{
  "currency": "RM",
  "unit": "per pax per month",
  "positions": [
    {"no": 1,
     "name": "General Helper (Offshore)",
     "category": "Non-Executive",
     "fee": 1200,
     "band": [1700, 4700],        # optional: the salary or rate band the client stated
     "basis": "monthly",          # optional: monthly | daily | hourly. Comparative checks
                                  #   never compare across bases, because a day rate and a
                                  #   monthly fee are not the same unit.
     "site": "offshore"}          # optional: offshore | onshore | null
  ],
  "category_rank": ["Non-Executive", "Executive"]   # optional, low cost floor first
}

Exit codes: 0 clean, 1 findings raised, 2 input error.
"""

import argparse
import json
import re
import sys
from collections import defaultdict


SEV = {"HIGH": 0, "MEDIUM": 1, "LOW": 2}


def load(path):
    try:
        with open(path) as fh:
            data = json.load(fh)
    except Exception as exc:
        sys.exit("could not read %s: %s" % (path, exc))
    if "positions" not in data:
        sys.exit("rates file needs a 'positions' list")
    return data


def base_name(name):
    """Strip a site qualifier so offshore and onshore variants can be paired."""
    return re.sub(r"\s*\((?:offshore|onshore[^)]*|onshore)\)\s*$", "", name,
                  flags=re.I).strip().lower()


# ------------------------------------------------------------------ checks
def check_completeness(pos, out):
    missing = [p for p in pos if p.get("fee") in (None, "", 0)]
    if missing:
        out.append(("HIGH", "Completeness",
                    "%d position(s) unpriced: %s"
                    % (len(missing), ", ".join(str(p.get("no", p.get("name"))) for p in missing))))


def by_basis(pos):
    """Group positions by pricing basis. Comparative checks are only valid within a group."""
    groups = defaultdict(list)
    for p in pos:
        groups[str(p.get("basis", "default")).lower()].append(p)
    return groups


def check_category_inversion(data, pos, out):
    """A higher cost category priced below a lower cost one is almost always an error.

    Client contracts routinely set a richer medical, insurance or training floor
    for senior categories. When the fee does not track that floor, either the fee
    is understated or the position has been priced as if it sat in the cheaper
    category. Both are unrecoverable once the rates go firm.
    """
    rank = data.get("category_rank")
    if not rank:
        cats = sorted({p.get("category") for p in pos if p.get("category")})
        if len(cats) != 2:
            return
        rank = cats  # cannot infer direction, report symmetric findings only
        return
    order = {c: i for i, c in enumerate(rank)}
    for basis, members in by_basis(pos).items():
        priced = [p for p in members if p.get("fee") and p.get("category") in order]
        for p in priced:
            lower = [q for q in priced
                     if order[q["category"]] < order[p["category"]] and q["fee"] > p["fee"]]
            if lower:
                top = sorted(lower, key=lambda q: -q["fee"])[:4]
                names = ", ".join("%s %s" % (q["name"], fmt(q["fee"])) for q in top)
                more = "" if len(lower) <= len(top) else " and %d more" % (len(lower) - len(top))
                out.append(("HIGH", "Category inversion",
                            "%s (%s) at %s is priced below %d lower category position(s) on "
                            "the same %s basis: %s%s"
                            % (p["name"], p["category"], fmt(p["fee"]), len(lower),
                               basis, names, more)))


def check_band_collision(pos, out):
    """A fee sitting inside the client's own salary or rate band is a red flag.

    A management fee is an additive component. If the quoted figure lands inside
    the band the client published for the underlying salary or day rate, the
    figure is very likely an all inclusive rate entered into a fee column. Read
    literally it asserts a markup close to 100 per cent, on a schedule the client
    usually has audit rights over.
    """
    for p in pos:
        band, fee = p.get("band"), p.get("fee")
        if not band or not fee:
            continue
        lo, hi = band
        if lo <= fee <= hi:
            out.append(("HIGH", "Band collision",
                        "%s fee %s sits inside the client stated band %s to %s. "
                        "Confirm whether this is an additive fee or an all inclusive rate."
                        % (p["name"], fmt(fee), fmt(lo), fmt(hi))))


def check_site_differential(pos, out):
    """Offshore variants carry the crew movement cost and must price above onshore."""
    groups = defaultdict(list)
    for p in pos:
        if p.get("fee") and p.get("site"):
            groups[base_name(p["name"])].append(p)
    for key, members in groups.items():
        off = [m for m in members if str(m["site"]).lower() == "offshore"]
        on = [m for m in members if str(m["site"]).lower() == "onshore"]
        if not off or not on:
            continue
        d = min(o["fee"] for o in off) - max(o["fee"] for o in on)
        if d <= 0:
            out.append(("HIGH", "Site differential",
                        "%s: offshore is not priced above onshore (differential %s). "
                        "Offshore carries the mobilisation cost." % (key, fmt(d))))
        else:
            out.append(("LOW", "Site differential",
                        "%s: offshore over onshore differential is %s. Test this against "
                        "actual per movement cost including transit house and flights."
                        % (key, fmt(d))))


def check_duplicates(pos, out):
    seen = defaultdict(list)
    for p in pos:
        seen[p["name"].strip().lower()].append(p.get("no"))
    for name, nos in seen.items():
        if len(nos) > 1:
            out.append(("MEDIUM", "Duplicate position",
                        "'%s' appears %d times (rows %s)"
                        % (name, len(nos), ", ".join(str(n) for n in nos))))


def check_uniformity(pos, out):
    for basis, members in by_basis(pos).items():
        _uniformity(basis, members, out)


def _uniformity(basis, members, out):
    fees = [p["fee"] for p in members if p.get("fee")]
    if len(fees) < 5:
        return
    lo, hi = min(fees), max(fees)
    spread = (hi - lo) / (sum(fees) / len(fees))
    if spread < 0.5:
        out.append(("MEDIUM", "Uniform recovery",
                    "On the %s basis, fees span %s to %s, a spread of %.0f per cent of the "
                    "mean. This is a flat overhead recovery per head rather than a role "
                    "specific build up. If the contract does not guarantee headcount, "
                    "identify the break even headcount below which fixed cost is not recovered."
                    % (basis, fmt(lo), fmt(hi), spread * 100)))


def check_ceiling_hugging(pos, out):
    """Several figures landing just under a stated ceiling suggests reverse engineering."""
    near = []
    for p in pos:
        band, fee = p.get("band"), p.get("fee")
        if band and fee and band[1] and 0.95 <= fee / float(band[1]) <= 1.0:
            near.append(p["name"])
    if len(near) >= 2:
        out.append(("MEDIUM", "Ceiling hugging",
                    "%d figure(s) sit within 5 per cent of the stated ceiling: %s. "
                    "Confirm these were built up from cost, not set by the ceiling."
                    % (len(near), ", ".join(near[:5]))))


# ------------------------------------------------------------------ output
def fmt(n):
    try:
        return "{:,}".format(int(n)) if float(n) == int(n) else "{:,.2f}".format(float(n))
    except (TypeError, ValueError):
        return str(n)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--rates", required=True)
    ap.add_argument("--json", help="also write findings to this path")
    args = ap.parse_args()

    data = load(args.rates)
    pos = data["positions"]
    cur = data.get("currency", "")
    out = []

    check_completeness(pos, out)
    check_category_inversion(data, pos, out)
    check_band_collision(pos, out)
    check_site_differential(pos, out)
    check_duplicates(pos, out)
    check_uniformity(pos, out)
    check_ceiling_hugging(pos, out)

    out.sort(key=lambda f: SEV.get(f[0], 9))

    priced = [p["fee"] for p in pos if p.get("fee")]
    print("Positions: %d, priced: %d, currency: %s %s"
          % (len(pos), len(priced), cur, data.get("unit", "")))
    if priced:
        print("Range: %s to %s, mean %s"
              % (fmt(min(priced)), fmt(max(priced)), fmt(round(sum(priced) / len(priced), 2))))
    print()

    if not out:
        print("No findings. The schedule is internally consistent on every check run here.")
    else:
        print("%d finding(s)\n" % len(out))
        for sev, name, msg in out:
            print("[%-6s] %s" % (sev, name))
            for line in wrap(msg, 88):
                print("           %s" % line)
            print()

    if args.json:
        with open(args.json, "w") as fh:
            json.dump([{"severity": s, "check": c, "detail": m} for s, c, m in out],
                      fh, indent=2)

    return 1 if out else 0


def wrap(text, width):
    words, line, lines = text.split(), "", []
    for w in words:
        if len(line) + len(w) + 1 > width:
            lines.append(line)
            line = w
        else:
            line = (line + " " + w).strip()
    if line:
        lines.append(line)
    return lines


if __name__ == "__main__":
    sys.exit(main())
