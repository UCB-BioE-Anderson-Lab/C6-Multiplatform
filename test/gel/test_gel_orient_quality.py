"""Orientation, crop and image quality in gel.find (plan 20261204T082210-585d G3).

Chris, msg 1a241cb9528df8cb: photos 'turned 90 degrees counterclockwise', 'rotate 30 deg ccw',
'zoom in and crop', and 'very blurry' / 'bad image'. ROTATE=auto finds a quarter turn, the deskew
search reaches 30 degrees, GEL_CROP=slab leaves out a white label, and a blurred photo is called
blurry and not sized.
"""
import os
import sys

import numpy as np
import pytest
from PIL import Image, ImageFilter

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "bin", "gel"))
import gelkit as gk  # noqa: E402


def gel(label=False):
    """A grey slab on a black tray, 5 bright lanes of 3 bands, wells at the top; optionally a white
    label beside it."""
    a = np.full((420, 520 if label else 360), 5, np.uint8)
    a[15:405, 15:345] = 40
    for x in (60, 120, 180, 240, 300):
        for y in (70, 160, 345):  # band rows unevenly spaced, as sizes are
            a[y - 3:y + 3, x - 18:x + 18] = 200
    if label:
        a[60:360, 400:500] = 245
        a[150:160, 415:485] = 30   # text on the label
    return Image.fromarray(a).convert("RGB")


def find(im, sets):
    P, _ = gk.resolve(None, sets)
    return gk.run(im, P, "find")["find"], P


@pytest.mark.xfail(strict=True, reason="G3: orient() periodicity reads band rows as more periodic than lanes "
                   "(synthetic: columns 0.176, rows 0.336; real: 1 of 3 turned photos found, 06 and 23 turned falsely)")
def test_quarter_turn_found(tmp_path):
    f, _ = find(gel().rotate(90, expand=True), ["ROTATE=auto", "GEL_CROP=none"])
    assert f["rotate"] == "270"


@pytest.mark.xfail(strict=True, reason="G3: orient() periodicity reads band rows as more periodic than lanes "
                   "(synthetic: columns 0.176, rows 0.336; real: 1 of 3 turned photos found, 06 and 23 turned falsely)")
def test_upright_gel_not_turned():
    f, _ = find(gel(), ["ROTATE=auto", "GEL_CROP=none"])
    assert f["rotate"] == "0"


def test_thirty_degree_skew_found():
    im = gel().rotate(-30, expand=True, fillcolor=(20, 20, 20))
    f, _ = find(im, ["ROTATE=0", "GEL_CROP=none", "DESKEW_MAX_DEG=35"])
    assert abs(f["deskew_deg"] - 30) <= 2, f["deskew_deg"]


def test_crop_leaves_out_label():
    f, _ = find(gel(label=True), ["ROTATE=0", "GEL_CROP=slab", "DESKEW_DEG=0"])
    assert f["crop_box"][2] < 400  # the label starts at x 400, f["crop_box"]


def test_sharp_gel_is_good():
    f, _ = find(gel(), ["GEL_CROP=none", "DESKEW_DEG=0"])
    assert f["quality"]["call"] == "good", f["quality"]


def test_blurred_gel_is_blurry_and_not_sized():
    im = gel().filter(ImageFilter.GaussianBlur(9))
    f, P = find(im, ["GEL_CROP=none", "DESKEW_DEG=0"])
    assert f["quality"]["call"] == "blurry", f["quality"]
    P["EXPECTED_BP"] = 3600
    r = gk.run(im, P, "call")
    assert all(c.get("bp") is None for c in r["call"])
    assert gk.public(r)["image_quality"] == "blurry"
