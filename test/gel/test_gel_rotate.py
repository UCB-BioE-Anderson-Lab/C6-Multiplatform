"""A gel photographed turned a quarter: lanes running across the photo instead of down it.

Four of the 24 pP6 test gels (test/gels/set 11, 21 and others) were photographed with the wells
on the left or right. Deskew searches only +/- DESKEW_MAX_DEG, so the lane finder read the bands'
rows as lanes and the ladder was fitted along a lane's width (plan 20261204T070820-9266 G5).

ROTATE is the dial: 0 (default), 90, 180 or 270 degrees counter-clockwise, applied as the photo
is loaded, before the slab is found. 'Wells at the top' is what the rest of the chain assumes.
"""
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "bin", "gel"))
import gelkit as gk  # noqa: E402


def synthetic(tmp, turned):
    """Dark slab, 3 bright lanes of 4 bands, wells at the top; `turned` gives wells on the left."""
    a = np.full((400, 300), 20, np.uint8)
    for x in (75, 150, 225):
        for y in (80, 150, 220, 300):
            a[y - 4:y + 4, x - 20:x + 20] = 200
    im = Image.fromarray(a).convert("RGB")
    if turned:
        im = im.rotate(90, expand=True)  # wells now on the left
    p = os.path.join(tmp, "g.png")
    im.save(p)
    return p


def lanes_found(path, sets):
    P, _ = gk.resolve(None, sets)
    return len(gk.run(gk.load(path, P), P, "lanes")["lanes"]["lanes"])


def test_upright_gel_has_three_lanes(tmp_path):
    assert lanes_found(synthetic(str(tmp_path), False), ["GEL_CROP=none"]) == 3


def test_turned_gel_rotated_back_has_three_lanes(tmp_path):
    p = synthetic(str(tmp_path), True)
    assert lanes_found(p, ["GEL_CROP=none", "ROTATE=270"]) == 3


def test_rotate_refuses_other_angles():
    try:
        gk.resolve(None, ["ROTATE=45"])
    except gk.Refused as e:
        assert "ROTATE" in str(e)
    else:
        raise AssertionError("ROTATE=45 accepted")
