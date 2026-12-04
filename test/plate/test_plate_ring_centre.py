"""Rings drawn on the blue-light photo sit on the colony (plate round 3, p07).

Chris 2026-12-04 (msg 1a241bba3de979a7), on p07: "Your drawn circles are often not centered at all
on the colony; like they are heavily shifted such that the colony is only on the edge of the
circle." Colonies are found in the white-light photo and drawn on the blue one at their registered
position; the registration is a grid (whole degrees, REG_STEP_RADII shifts) that cannot scale, so a
plate radius found a little differently in the two photos left each ring up to 22 px (2.5 colony
radii) off its spot on p07. Here the blue photo's colonies are laid out 6% wider than its dish
says, turned half a degree and shifted off the grid: the same kind of residual, on a synthetic pair.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "bin", "plate"))
import platekit as pk  # noqa: E402

C, R, CR = 200.0, 180, 7
PTS = [(-120, -40), (-60, 90), (0, -110), (40, 30), (100, -70), (110, 80), (-20, 140), (-100, 60)]
GLOWS = [True, True, True, True, True, True, False, False]


def _blue_xy(x, y, scale=1.06, deg=0.5, shift=(5.0, -3.0)):
    t = math.radians(deg)
    x, y = x * scale, y * scale
    return (C + x * math.cos(t) - y * math.sin(t) + shift[0], C + x * math.sin(t) + y * math.cos(t) + shift[1])


def _photos():
    rng = np.random.RandomState(7)
    Y, X = np.ogrid[:400, :400]
    w = np.zeros((400, 400, 3), np.float32) + 30
    w[(Y - C) ** 2 + (X - C) ** 2 <= R ** 2] = (200, 180, 80)
    b = np.zeros((400, 400, 3), np.float32) + 10
    b[(Y - C) ** 2 + (X - C) ** 2 <= R ** 2] = (60, 150, 20)
    truth = []
    for (x, y), g in zip(PTS, GLOWS):
        w[(Y - (C + y)) ** 2 + (X - (C + x)) ** 2 <= CR ** 2] = (235, 205, 60)
        bx, by = _blue_xy(x, y)
        truth.append((bx, by))
        if g:
            b[(Y - by) ** 2 + (X - bx) ** 2 <= CR ** 2] = (40, 235, 20)
    w += rng.normal(0, 2, w.shape)
    b += rng.normal(0, 2, b.shape)
    return w, b, truth


def test_rings_on_blue_photo_sit_on_the_colony():
    P = dict(pk.PARAMS, WORK=400)
    w, b, truth = _photos()
    wr, br = pk.per_photo(w, "white", P), pk.per_photo(b, "blue", P)
    cols, reg, _, _ = pk.classify(wr, br, P, "w.jpg", "b.jpg")
    drawn = [c for c in cols if c.get("photo") == "w.jpg"]
    assert len(drawn) == len(PTS), (len(drawn), reg)
    for c in drawn:
        tx, ty = _blue_xy(c["x"] - C, c["y"] - C)   # where this white-light colony truly is in blue
        off = math.hypot(c["blue_x"] - tx, c["blue_y"] - ty)
        # a ring is drawn at 1.8 colony radii: an offset over half a radius puts the colony on its edge
        assert off <= 0.5 * CR, (c["phenotype"], round(off, 1), reg)
    assert sum(c["phenotype"] == "green" for c in drawn) == GLOWS.count(True)
