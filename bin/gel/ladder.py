#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Find the marker lane and fit log(bp) against migration (c11 gel.ladder).

    bin/gel/ladder.py PHOTO --out DIR [--params P] [--set NAME=VALUE ...] [--json]

ladder_<photo>.json: the ladder lane, each assigned band's y, bp and residual, the RMS residual. The
ladder is named (LADDER, presets/ladders.json); LADDER_LANE=auto takes the lane whose bands fit it best
(consecutive assignment, scored by log10 RMS plus LADDER_MISS_PENALTY per size unassigned). FIT is
linear, quadratic or piecewise (residuals leave-one-out).
Every dial is on the command line (--set), every run writes settings.json (dials, preset, commit, sha256).
"""
import os
import sys

import numpy as np  # noqa: F401

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import gelkit as gk  # noqa: E402,F401


def extra(a, r, P, result, pub):
    result.update(pub["ladder"])


def main(argv=None):
    return _cli.stage_tool(__doc__, "ladder.py", "ladder", argv, extra)


if __name__ == "__main__":
    sys.exit(main())
