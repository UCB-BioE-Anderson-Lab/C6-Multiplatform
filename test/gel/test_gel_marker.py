"""gel.marker: which lane is the DNA marker (ladder), with a confidence, or 'none'.

Chris, msg 1a241cb9528df8cb: 'an independent skill ... just for detecting the marker lane since
each image has it'. A ladder is many bands spread evenly down one lane; a pP6 sample lane is one or
two bands plus a primer-dimer band at the bottom. Plan 20261204T082210-585d step G2.
"""
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "bin", "gel"))
import gelkit as gk  # noqa: E402


def synthetic(tmp, marker_lane):
    """Dark slab, 5 lanes; the marker (8 even bands) in `marker_lane` (1-5, or None); every other
    lane a bright product band, a weaker second band and a primer dimer at the bottom."""
    a = np.full((500, 500), 15, np.uint8)
    for k, x in enumerate((60, 150, 250, 350, 440), start=1):
        if k == marker_lane:
            ys = [90 + 45 * i for i in range(8)]
            lv = [120] * 8
        else:
            ys, lv = [150, 230, 470], [230, 90, 160]
        for y, v in zip(ys, lv):
            a[y - 4:y + 4, x - 25:x + 25] = v
    p = os.path.join(tmp, "m%s.png" % marker_lane)
    Image.fromarray(a).convert("RGB").save(p)
    return p


def marker(path, sets=()):
    P, _ = gk.resolve(None, ["GEL_CROP=none", "DESKEW_DEG=0"] + list(sets))
    return gk.run(gk.load(path, P), P, "marker")["marker"]


def test_marker_found_left_and_right(tmp_path):
    for lane in (1, 5):
        m = marker(synthetic(str(tmp_path), lane))
        assert m["marker_lane"] == lane, m
        assert m["side"] == ("left" if lane == 1 else "right")
        assert 0 < m["confidence"] <= 1


def test_no_marker_is_none(tmp_path):
    m = marker(synthetic(str(tmp_path), None))
    assert m["marker_lane"] is None and m["side"] == "none", m


def test_dial_none_and_named_lane(tmp_path):
    p = synthetic(str(tmp_path), 1)
    assert marker(p, ["MARKER=none"])["marker_lane"] is None
    assert marker(p, ["MARKER=3"])["marker_lane"] == 3


def test_ladder_fits_the_marker_lane(tmp_path):
    P, _ = gk.resolve(None, ["GEL_CROP=none", "DESKEW_DEG=0"])
    assert P["LADDER_LANE"] == "marker"
    r = gk.run(gk.load(synthetic(str(tmp_path), 5), P), P, "ladder")
    assert r["ladder"]["ladder_lane"] in (5, None)
    assert r["ladder"].get("marker", {}).get("marker_lane") == 5
