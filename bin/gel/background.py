#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Each lane's migration profile and its baseline (c11 gel.background).

    bin/gel/background.py PHOTO --out DIR [--params P] [--set NAME=VALUE ...] [--json]

background_<photo>.json and profiles_<photo>.csv (per lane: y, profile, baseline, corrected).
BACKGROUND=opening (a 1-D rolling ball with a flat element, BG_WINDOW_FRAC of slab height),
linear (BG_LINEAR_PCT percentile of each end tenth), or none.
Every dial is on the command line (--set), every run writes settings.json (dials, preset, commit, sha256).
"""
import os
import sys

import numpy as np  # noqa: F401

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import gelkit as gk  # noqa: E402,F401


def extra(a, r, P, result, pub):
    o = os.path.join(a.out, "profiles_%s.csv" % _cli.stem(a.photo))
    with open(o, "w") as f:
        f.write("lane,y,profile,baseline,corrected\n")
        for p in r["profiles"]:
            for y in range(len(p["profile"])):
                f.write("%d,%d,%.3f,%.3f,%.3f\n" % (p["lane"], y, p["profile"][y], p["baseline"][y], p["corrected"][y]))
    result.update(lanes=[{"lane": p["lane"], "baseline_median": round(float(np.median(p["baseline"])), 2)}
                         for p in r["profiles"]], profiles=o, background=P["BACKGROUND"])


def main(argv=None):
    return _cli.stage_tool(__doc__, "background.py", "background", argv, extra)


if __name__ == "__main__":
    sys.exit(main())
