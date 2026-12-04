#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Find the lanes of a gel from its column profile (c11 gel.lanes).

    bin/gel/lanes.py PHOTO --out DIR [--params P] [--set NAME=VALUE ...] [--json]

lanes_<photo>.json: lane centres (slab px and fraction of width), pitch, half-width. Pitch by
autocorrelation, lane peaks LANE_PROM_Z noise units and LANE_PROM_FRAC of the strongest, at least
LANE_MIN_SEP_X_PITCH apart; a gap of whole pitches is filled with empty lanes (LANE_FILL_GAPS);
LANES keeps the N strongest; LANE_X=0.1,0.2,... overrides with a list.
Every dial is on the command line (--set), every run writes settings.json (dials, preset, commit, sha256).
"""
import os
import sys

import numpy as np  # noqa: F401

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import gelkit as gk  # noqa: E402,F401


def extra(a, r, P, result, pub):
    result.update(pub["lanes"])


def main(argv=None):
    return _cli.stage_tool(__doc__, "lanes.py", "lanes", argv, extra)


if __name__ == "__main__":
    sys.exit(main())
