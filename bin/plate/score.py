#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Score plate colony counts against a person's golden answers (c11 plate.score).

    bin/plate/score.py GOLDEN.json RESULTS_DIR [--label NAME] [--json]

GOLDEN.json has the shape of Cortex log/plate-golden/<date>-round<N>/answers.json: "plates" maps
a plate id (p01...) to {"golden": {"green": G, "white": W}, "scored": bool}, and "excluded_plates"
says why a plate is not scored. A golden value is an integer (equality), ">=N" (a floor: N or
more is right), or ">N" / ">0, many" (strictly more than N).

RESULTS_DIR holds one folder per plate id. A plate's counts are read from its result.json
(colonies.py --json output) or, failing that, the last iteration of its tuning.json (tune.py).
A plate with neither is reported MISSING, never as zero.

Prints one row per plate: his green/white, the tool's green/white, the delta (0 when a floor is
met), and whether the plate is scored. The last line totals the absolute deltas over scored
plates and counts the plates that match exactly.
"""
import argparse
import json
import os
import re
import sys


def parse_golden(v):
    """('eq', n) | ('ge', n) | ('gt', n) from 13, '>=3', '>0, many'."""
    if isinstance(v, int):
        return ("eq", v)
    s = str(v).strip()
    m = re.match(r">=\s*(\d+)", s)
    if m:
        return ("ge", int(m.group(1)))
    m = re.match(r">\s*(\d+)", s)
    if m:
        return ("gt", int(m.group(1)))
    if re.fullmatch(r"\d+", s):
        return ("eq", int(s))
    raise SystemExit("plate.score: cannot read golden value %r" % v)


def delta(g, n):
    """Signed distance from the golden: 0 when an equality or floor is met."""
    kind, k = g
    if kind == "eq":
        return n - k
    floor = k if kind == "ge" else k + 1
    return 0 if n >= floor else n - floor


def show(g):
    kind, k = g
    return str(k) if kind == "eq" else (">=%d" % k if kind == "ge" else ">%d" % k)


def counts(d):
    r = os.path.join(d, "result.json")
    if os.path.isfile(r):
        with open(r) as f:
            return json.load(f)["counts"], "result.json"
    t = os.path.join(d, "tuning.json")
    if os.path.isfile(t):
        with open(t) as f:
            it = json.load(f)["iterations"][-1]
        return it["counts"], "tuning.json iteration %d" % it["n"]
    return None, None


def score(golden, results):
    rows = []
    for pid in sorted(golden["plates"]):
        g = golden["plates"][pid]
        scored = bool(g.get("scored", True))
        c, src = counts(os.path.join(results, pid))
        row = {"plate": pid, "scored": scored, "source": src,
               "excluded": None if scored else golden.get("excluded_plates", {}).get(pid, "not scored")}
        gg = {k: parse_golden(g["golden"][k]) for k in ("green", "white")}
        row["golden"] = {k: show(v) for k, v in gg.items()}
        if c is None:
            row["missing"] = True
        else:
            row["tool"] = {k: int(c.get(k, 0)) for k in ("green", "white")}
            row["delta"] = {k: delta(gg[k], row["tool"][k]) for k in ("green", "white")}
        rows.append(row)
    s = [r for r in rows if r["scored"] and not r.get("missing")]
    total = {"scored": len([r for r in rows if r["scored"]]), "read": len(s),
             "missing": [r["plate"] for r in rows if r["scored"] and r.get("missing")],
             "abs_delta": sum(abs(r["delta"]["green"]) + abs(r["delta"]["white"]) for r in s),
             "exact": sum(1 for r in s if r["delta"] == {"green": 0, "white": 0})}
    return rows, total


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("golden")
    ap.add_argument("results")
    ap.add_argument("--label", default=None, help="name for this set of results in the printout")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    with open(a.golden) as f:
        golden = json.load(f)
    if not os.path.isdir(a.results):
        raise SystemExit("plate.score: no such results folder: %s" % a.results)
    rows, total = score(golden, a.results)
    if a.json:
        print(json.dumps({"label": a.label, "rows": rows, "total": total}, indent=1))
        return 0
    if a.label:
        print(a.label)
    print(("%-5s %-8s %-11s %-11s %-12s" % ("plate", "", "his g/w", "tool g/w", "delta g/w")).rstrip())
    for r in rows:
        his = "%s/%s" % (r["golden"]["green"], r["golden"]["white"])
        if r.get("missing"):
            tool, d = "MISSING", ""
        else:
            tool = "%d/%d" % (r["tool"]["green"], r["tool"]["white"])
            d = "%+d/%+d" % (r["delta"]["green"], r["delta"]["white"])
        print(("%-5s %-8s %-11s %-11s %-12s %s" % (r["plate"], "scored" if r["scored"] else "excluded",
                                                    his, tool, d, r["excluded"] or "")).rstrip())
    print("scored %d, read %d, exact %d, total |delta| %d%s" % (
        total["scored"], total["read"], total["exact"], total["abs_delta"],
        ", MISSING " + " ".join(total["missing"]) if total["missing"] else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
