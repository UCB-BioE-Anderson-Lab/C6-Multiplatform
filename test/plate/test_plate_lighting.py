"""Blue-light photos are called blue when the room behind the plate is lit (plan 20261203T074023-c5d8 S5).

The S5 run of the tlib3-plate preset over test/plates/set/ called two blue-light photos 'white'
(02, a lit room seen purple through the filter; 09, a dim purple surround just over
LIGHT_EDGE_DARK) and one more (14, an amber-lit screenshot). The old rule needed a DARK surround.
The rule now also takes a blue-over-green (purple) surround, or a centre so green that no
white-light photo in the set comes near it. White-light photos must stay white.
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "bin", "plate"))
import platekit as pk  # noqa: E402

SET = os.path.join(os.path.dirname(__file__), "..", "plates", "set")


def _call(name):
    P = dict(pk.PARAMS)
    rgb, _ = pk.load(os.path.join(SET, name), P)
    return pk.lighting(rgb, P)


def _synthetic(surround, centre):
    a = np.zeros((300, 300, 3), np.float32)
    a[:] = surround
    a[100:200, 100:200] = centre
    return a


def test_blue_photo_in_a_lit_purple_room_is_blue():
    assert _call("02_tlib3-crowded-blue.jpg") == "blue"


def test_blue_photo_with_dim_purple_surround_is_blue():
    assert _call("09_tlib3-uneven-spread.jpg") == "blue"


def test_blue_photo_with_lit_amber_surround_is_blue():
    assert _call("14_tlib3-screenshot-satellites.jpg") == "blue"


def test_white_photos_stay_white():
    for name in ["03_tlib3-crowded-white.jpg", "04_tlib3-satellites-or-contam.jpg",
                 "05_tlib3-mold.jpg", "06_tlib3-sparse.jpg", "07_tlib3-many.jpg"]:
        assert _call(name) == "white", name


def test_blue_photos_already_called_blue_still_are():
    for name in ["01_tlib3-rihana-tuned.jpg", "08_tlib3-blue.jpg", "10_tlib3-multiplate-blue.jpg",
                 "11_tlib3-blue-crowded-contam.jpg", "12_tlib3-white-colonies-2.jpg",
                 "13_tlib3-sparse-9.jpg"]:
        assert _call(name) == "blue", name


def test_grey_bench_with_yellow_plate_is_white():
    P = dict(pk.PARAMS)
    assert pk.lighting(_synthetic((150, 150, 150), (170, 150, 95)), P) == "white"


def test_new_dials_are_named_and_turn_the_rule_off():
    P = dict(pk.PARAMS)
    purple = _synthetic((120, 80, 150), (220, 167, 100))
    assert pk.lighting(purple, P) == "blue"
    P["LIGHT_SURROUND_BLUE_OVER_GREEN"] = 99
    assert pk.lighting(purple, P) == "white"
    vivid = _synthetic((150, 100, 30), (160, 160, 30))
    assert pk.lighting(vivid, dict(pk.PARAMS)) == "blue"
    P["LIGHT_GREEN_ALONE_OVER_BLUE"] = 99
    assert pk.lighting(vivid, P) == "white"
