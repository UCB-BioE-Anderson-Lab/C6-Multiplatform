#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""Crop a gel photo to the slab and deskew it (c11 gel.find).

    bin/gel/find.py PHOTO --out DIR [--params P] [--set NAME=VALUE ...] [--json]

find_<photo>.json (work size, crop box in the deskewed working image, deskew angle, whether the image
was inverted to make bands bright) and slab_<photo>.png, the deskewed slab as the later stages read it.
GEL_CROP=auto takes the largest region unlike the photo's border (CROP_DIFF grey levels), trimmed by
CROP_INSET_FRAC; DESKEW_DEG=auto searches +/- DESKEW_MAX_DEG for the angle that sharpens the lane and
band profiles most.
Every dial is on the command line (--set), every run writes settings.json (dials, preset, commit, sha256).
"""
import os
import sys

import numpy as np  # noqa: F401

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import _cli  # noqa: E402
import gelkit as gk  # noqa: E402,F401


def extra(a, r, P, result, pub):
    from PIL import Image
    o = os.path.join(a.out, "slab_%s.png" % _cli.stem(a.photo))
    Image.fromarray(r["find"]["slab_rgb"].astype("uint8")).save(o)
    result.update(pub["find"], slab=o)


def main(argv=None):
    return _cli.stage_tool(__doc__, "find.py", "find", argv, extra)


if __name__ == "__main__":
    sys.exit(main())
