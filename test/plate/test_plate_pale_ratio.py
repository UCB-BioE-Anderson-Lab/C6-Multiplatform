"""White colonies on a plate photographed under blue light only (plate round 3, p10).

With no white-light photo the tool used to call every spot on the blue photo green or
intermediate by fluorescence, and said no white colony could be seen. That was false: under blue
light through the amber filter, a colony that does not glow reflects the light and shows pale
cream, while a green colony emits green and adds no red. On test/plates/set/12 (Tlib3A-470, Chris
2026-12-03: "You are missing lots of white colonies that are equal in size to the green ones") the
centre red/green ratio of the spots is bimodal: green 0.58 to 0.70, pale 0.74 and up.

PALE_RATIO is the dial: 0 (the default) keeps the old behaviour; above 0, a spot on a blue-only
photo whose centre red/green is at or above it is a white colony.
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "bin", "plate"))
import platekit as pk  # noqa: E402

SET = os.path.join(os.path.dirname(__file__), "..", "plates", "set")


def _plate(colonies):
    """A synthetic blue-light plate: amber agar, and round spots of the given (r, g) colour."""
    a = np.zeros((400, 400, 3), np.float32)
    a[:] = (20, 20, 20)
    Y, X = np.ogrid[:400, :400]
    a[(Y - 200) ** 2 + (X - 200) ** 2 <= 180 ** 2] = (166, 154, 10)
    for (x, y), (r, g) in colonies:
        a[(Y - y) ** 2 + (X - x) ** 2 <= 9 ** 2] = (r, g, 12)
    return a


SPOTS = [((140, 150), (155, 254)), ((260, 150), (152, 254)),   # green: glows, no added red
         ((140, 250), (192, 234)), ((260, 250), (188, 230))]   # pale: reflects, red up


def _classify(P):
    P = dict(pk.PARAMS, WORK=400, **P)
    r = pk.per_photo(_plate(SPOTS), "blue", P)
    cols, _, _, flags = pk.classify(None, r, P, None, "b.jpg")
    return pk.counts(cols), flags, cols


def test_default_keeps_old_behaviour():
    cnt, flags, _ = _classify({})
    assert cnt["white"] == 0
    assert any("only fluorescent colonies can be seen" in f for f in flags)


def test_pale_ratio_calls_pale_spots_white():
    cnt, flags, cols = _classify({"PALE_RATIO": 0.72})
    assert (cnt["green"], cnt["white"]) == (2, 2), cnt
    assert all("red_over_green" in c for c in cols)
    assert any("PALE_RATIO" in f for f in flags)


def test_pale_ratio_is_a_named_classify_dial():
    assert pk.PARAMS["PALE_RATIO"] == 0.0
    assert "PALE_RATIO" in pk.STAGE_DIALS["classify"]


def test_p10_photo_has_white_colonies_with_the_dial():
    P = dict(pk.PARAMS, PALE_RATIO=0.72)
    rgb, _ = pk.load(os.path.join(SET, "12_tlib3-white-colonies-2.jpg"), P)
    r = pk.per_photo(rgb, "blue", P)
    cnt = pk.counts(pk.classify(None, r, P, None, "12.jpg")[0])
    assert cnt["white"] >= 5 and cnt["green"] >= 30, cnt
