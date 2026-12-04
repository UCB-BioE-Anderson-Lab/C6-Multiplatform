"""A colony is counted from a vote between the two photos (plate round 4).

Chris 2026-12-04 (msg 1a241bba3de979a7), on p10: "With both images, you can be comparing the two
images and seeing what is consistent ... another good way of detecting colonies based on vote at
positions between two images." Without the vote, every white-light blob is a colony and a blue-light
spot with no white-light blob counts only when it glows at HI or above: a dim colony seen only under
blue light is lost, and a faint speck seen only in white light is counted. With VOTE=1 the two
photos' detections are paired after registration: a pair is a colony; a single-photo hit is a colony
only when it is strong in its own photo (VOTE_SOLO_Z_WHITE, VOTE_SOLO_Z_BLUE).
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "bin", "plate"))
import platekit as pk  # noqa: E402

C, R, CR = 200.0, 180, 7
BOTH = [(-120, -40), (-60, 90), (0, -110), (40, 30), (100, -70), (110, 80)]  # glowing: seen in both photos
WHITE_STRONG = [(-20, 140), (-100, 60)]  # non-glowing colonies: clear in white light, nothing under blue
DIM_BLUE_ONLY = (60, -10)      # a colony under blue light that the white-light photo does not show
SPECK_WHITE_ONLY = (-40, -60)  # a faint speck in white light (ink, dust) with nothing under blue light


def _photos():
    rng = np.random.RandomState(11)
    Y, X = np.ogrid[:400, :400]
    w = np.zeros((400, 400, 3), np.float32) + 30
    w[(Y - C) ** 2 + (X - C) ** 2 <= R ** 2] = (200, 180, 80)
    b = np.zeros((400, 400, 3), np.float32) + 10
    b[(Y - C) ** 2 + (X - C) ** 2 <= R ** 2] = (60, 150, 20)

    def spot(img, x, y, rgb, r=CR):
        img[(Y - (C + y)) ** 2 + (X - (C + x)) ** 2 <= r ** 2] = rgb
    for x, y in BOTH:
        spot(w, x, y, (235, 205, 60))
        spot(b, x, y, (40, 235, 20))
    for x, y in WHITE_STRONG:
        spot(w, x, y, (235, 205, 60))
    spot(b, *DIM_BLUE_ONLY, (54, 172, 20))   # z about 8.4: under HI=10
    spot(w, *SPECK_WHITE_ONLY, (220, 190, 70), r=6)   # white z about 10, round
    w += rng.normal(0, 2, w.shape)
    b += rng.normal(0, 2, b.shape)
    return w, b


def _run(**dials):
    P = dict(pk.PARAMS, WORK=400, HI=10.0, **dials)
    w, b = _photos()
    wr, br = pk.per_photo(w, "white", P), pk.per_photo(b, "blue", P)
    cols, reg, _, _ = pk.classify(wr, br, P, "w.jpg", "b.jpg")
    return cols, reg, pk.counts(cols)


def _near(cols, xy, key=("x", "y")):
    return [c for c in cols if abs(c.get("blue_x", c["x"]) - (C + xy[0])) < CR
            and abs(c.get("blue_y", c["y"]) - (C + xy[1])) < CR]


def test_without_the_vote_dim_blue_only_is_lost_and_the_speck_counts():
    cols, reg, cnt = _run()
    assert not _near(cols, DIM_BLUE_ONLY), reg
    assert _near(cols, SPECK_WHITE_ONLY), reg


def test_the_vote_counts_a_dim_blue_only_colony_and_drops_a_faint_white_only_speck():
    cols, reg, cnt = _run(VOTE=1, VOTE_SOLO_Z_WHITE=12.0, VOTE_SOLO_Z_BLUE=4.0)
    dim = _near(cols, DIM_BLUE_ONLY)
    assert len(dim) == 1 and dim[0]["votes"] == ["blue"], (dim, reg)
    assert not _near(cols, SPECK_WHITE_ONLY), reg
    both = [c for c in cols if c.get("votes") == ["white", "blue"]]
    assert len(both) == len(BOTH), (len(both), reg)
    solo = [c for c in cols if c.get("votes") == ["white"]]
    assert len(solo) == len(WHITE_STRONG) and all(c["phenotype"] == "white" for c in solo), solo
    v = reg["vote"]
    assert v["both"] == len(BOTH) and v["blue_only_counted"] == 1, v
    assert v["white_only_counted"] == len(WHITE_STRONG) and v["white_only_dropped"] == 1, v
    assert len(v["dropped"]) == 1, v
    assert cnt["green"] == len(BOTH) and cnt["white"] == len(WHITE_STRONG) and cnt["intermediate"] == 1, cnt


def test_a_strong_single_photo_hit_still_counts():
    # with no bar for a white-only hit the speck counts; with an unreachable one for blue, the dim spot does not
    cols, reg, _ = _run(VOTE=1, VOTE_SOLO_Z_WHITE=0.0, VOTE_SOLO_Z_BLUE=99.0)
    assert _near(cols, SPECK_WHITE_ONLY), reg
    assert not _near(cols, DIM_BLUE_ONLY), reg


def test_a_single_photo_plate_takes_the_old_path():
    P = dict(pk.PARAMS, WORK=400)
    _, b = _photos()
    br = pk.per_photo(b, "blue", P)
    off = pk.classify(None, br, P, None, "b.jpg")
    on = pk.classify(None, br, dict(P, VOTE=1), None, "b.jpg")
    assert pk.counts(off[0]) == pk.counts(on[0]) and off[1] is None and on[1] is None


def test_the_vote_dials_are_named_resolved_and_recorded():
    P, _ = pk.resolve(sets=["VOTE=1", "VOTE_MATCH_RADII=0.04", "VOTE_SOLO_Z_WHITE=15", "VOTE_SOLO_Z_BLUE=6"])
    assert (P["VOTE"], P["VOTE_MATCH_RADII"], P["VOTE_SOLO_Z_WHITE"], P["VOTE_SOLO_Z_BLUE"]) == (1, 0.04, 15.0, 6.0)
    s = pk.settings("classify.py", "classify", P, None, [])
    for k in ("VOTE", "VOTE_MATCH_RADII", "VOTE_SOLO_Z_WHITE", "VOTE_SOLO_Z_BLUE"):
        assert k in s["params"] and k in s["stage_dials"], k
