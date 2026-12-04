#!/usr/bin/env python3
"""Build test/gels/RESULTS.md from one run of gel.overlay over test/gels/set and the overlay review.

    python3 test/gels/results.py RUN_DIR PRESET [--review test/gels/REVIEW.tsv]

RUN_DIR holds one folder per photo, each with overlay_<photo>.json (bin/gel/overlay.py --json --out).
REVIEW.tsv: gel, lanes_visible, reviewed (preset name the overlay was read under, or empty), note.
A gel with no review row, or reviewed under another preset, is marked 'not reviewed'.
The spread is over gels: each gel's product size is the median of its lanes called present.
"""
import csv, glob, json, os, statistics as st, sys

HERE = os.path.dirname(os.path.abspath(__file__))


def main(run, preset, review=os.path.join(HERE, "REVIEW.tsv")):
    rev = {}
    if os.path.exists(review):
        for r in csv.DictReader((l for l in open(review) if not l.startswith("#")), delimiter="\t"):
            rev[r["gel"]] = r
    rows, sizes = [], []
    for photo in sorted(glob.glob(os.path.join(HERE, "set", "*.jpg"))):
        g = os.path.splitext(os.path.basename(photo))[0]
        j = glob.glob(os.path.join(run, g, "overlay_*.json"))
        rv = rev.get(g, {})
        ok = rv.get("reviewed") == preset
        if not j:
            rows.append([g, "error", "", "", "", rv.get("lanes_visible", ""), "reviewed" if ok else "not reviewed", rv.get("note", "")])
            continue
        r = json.load(open(j[0]))
        L = r.get("ladder") or {}
        calls = r.get("call") or []
        bps = [c["bp"] for c in calls if c.get("present") and c.get("bp")]
        med = int(st.median(bps)) if bps else None
        if med:
            sizes.append(med)
        rms = L.get("rms_residual_frac")
        rows.append([g, str(med) if med else "none", ", ".join(map(str, bps)) or "-",
                     "lane %s, %s bands, rms %.1f%%" % (L["ladder_lane"], len(L.get("assigned", [])), 100 * rms) if rms is not None else "no ladder fit",
                     str(len(r["lanes"]["lanes"])), rv.get("lanes_visible", "?"), "reviewed" if ok else "not reviewed", rv.get("note", "")])
    out = ["# Gel toolkit benchmark on the pP6 test set", "",
           "Built by `test/gels/results.py` from a run of `bin/gel/overlay.py --params bin/gel/presets/%s.json` over"
           " `test/gels/set/` (MANIFEST.tsv `test_set` rows). Every pP6 gel carries the same PCR product (~3.6 kb),"
           " so the spread of its estimated size across gels is the error (Chris, msg 1a23d9e4be15d70f)."
           " No golden fixtures yet. 'reviewed' means the overlay was read against the photo under this preset;"
           " lanes visible is that reader's count of sample + ladder lanes. Ladder rms is the fit residual"
           " as a fraction of bp." % preset, ""]
    if sizes:
        m, sd = st.mean(sizes), st.pstdev(sizes)
        rs = [s for s, row in zip(sizes, [r for r in rows if r[1] not in ("none", "error")]) if row[6] == "reviewed"]
        out += ["**Product size spread** over %d of %d gels with a call: mean %d bp, SD %d bp (CV %.1f%%), range %d to %d."
                % (len(sizes), len(rows), m, sd, 100 * sd / m, min(sizes), max(sizes))]
        if len(rs) > 1:
            out += ["Reviewed gels only (%d): mean %d bp, SD %d bp (CV %.1f%%)." % (len(rs), st.mean(rs), st.pstdev(rs), 100 * st.pstdev(rs) / st.mean(rs))]
        out += [""]
    out += ["| gel | product bp (median) | lanes called present (bp) | ladder fit | lanes found | lanes visible | overlay | note |",
            "|---|---|---|---|---|---|---|---|"]
    out += ["| " + " | ".join(r) + " |" for r in rows]
    open(os.path.join(HERE, "RESULTS.md"), "w").write("\n".join(out) + "\n")


if __name__ == "__main__":
    a = sys.argv[1:]
    kw = {}
    if "--review" in a:
        i = a.index("--review"); kw["review"] = a[i + 1]; del a[i:i + 2]
    main(a[0], a[1], **kw)
