#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Size every band of a gel against the ladder fit, with the residual (c11 gel.size).

    bin/gel/size.py PHOTO --out DIR [--params P] [--set NAME=VALUE ...] [--json]

size_<photo>.json: every band outside the ladder lane with bp, whether it lies inside the ladder's
span, and the ladder's residual interpolated at its position. Outside the span bp is null unless
EXTRAPOLATE=1.
Every dial is on the command line (--set), every run writes settings.json (dials, preset, commit, sha256).
"""
import os
import sys

import numpy as np  # noqa: F401

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import gelkit as gk  # noqa: E402,F401


def extra(a, r, P, result, pub):
    result.update(lanes=pub["size"], ladder_lane=pub["ladder"].get("ladder_lane"))


def main(argv=None):
    return _cli.stage_tool(__doc__, "size.py", "size", argv, extra)


if __name__ == "__main__":
    sys.exit(main())
