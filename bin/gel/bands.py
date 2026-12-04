#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Call the bands in every lane of a gel (c11 gel.bands).

    bin/gel/bands.py PHOTO --out DIR [--params P] [--set NAME=VALUE ...] [--json]

bands_<photo>.json: per lane its noise and each band's y, prominence, SNR, width, volume and clipped
fraction. A band is a peak of the corrected profile BAND_PROM_Z robust noise units prominent, at least
BAND_MIN_WIDTH_FRAC wide and BAND_MIN_SEP_FRAC from a stronger one, below the wells (WELL_SKIP_FRAC).
Every dial is on the command line (--set), every run writes settings.json (dials, preset, commit, sha256).
"""
import os
import sys

import numpy as np  # noqa: F401

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import gelkit as gk  # noqa: E402,F401


def extra(a, r, P, result, pub):
    result.update(lanes=pub["bands"])


def main(argv=None):
    return _cli.stage_tool(__doc__, "bands.py", "bands", argv, extra)


if __name__ == "__main__":
    sys.exit(main())
