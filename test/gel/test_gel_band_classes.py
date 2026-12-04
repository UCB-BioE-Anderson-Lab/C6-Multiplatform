"""gel.call band classes: product (tight/faint/overloaded) and its size, primer dimer, smear, extra bands.

Chris, msg 1a241cb9528df8cb, item 1: 'Lane 2 has primer dimers, and a smeary though correctly-sized
band. Lane 3 has a faint band of the correct size and good tightness. Lane 4 is very overloaded and
thus smeary ... Lane 5 has a good band of the correct size, then a heavy smaller band, and the primer
dimer band at the bottom.' Plan 20261204T082210-585d step G4; docs/GEL-IMAGE-ANALYSIS.md 'Band classes'.
"""
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "bin", "gel"))
import gelkit as gk  # noqa: E402

LADDER_Y = [90 + 45 * i for i in range(8)]   # neb-1kb's top eight: 10000 .. 2000 bp
PROD_Y = 247                                 # between 4000 and 3000 once the 4% inset is cropped: about 3.5 kb


def synthetic(tmp):
    """Lane 1 the marker; 2 tight product + dimer; 3 faint product; 4 overloaded, smeared product + dimer;
    5 tight product + a heavy smaller band + dimer."""
    a = np.full((520, 520), 15, np.uint8)
    xs = (60, 160, 260, 360, 460)
    for y in LADDER_Y:
        a[y - 3:y + 3, xs[0] - 25:xs[0] + 25] = 130
    def band(x, y, v, h=4):
        a[y - h:y + h, x - 25:x + 25] = v
    band(xs[1], PROD_Y, 170); band(xs[1], 480, 140)
    band(xs[2], PROD_Y, 45)
    a[PROD_Y + 6:470, xs[3] - 25:xs[3] + 25] = 70          # the smear trailing below the product
    band(xs[3], PROD_Y, 255, h=10); band(xs[3], 480, 140)
    band(xs[4], PROD_Y, 170); band(xs[4], 330, 200); band(xs[4], 480, 140)
    p = os.path.join(tmp, "classes.png")
    Image.fromarray(a).convert("RGB").save(p)
    return p


def calls(path):
    P, _ = gk.resolve(None, ["GEL_CROP=none", "DESKEW_DEG=0", "EXPECTED_BP=3600", "QUALITY_GATE=no", "MARKER=1",
                             "LADDER_MIN_BANDS=5"])
    r = gk.run(gk.load(path, P), P, "call")
    return {c["lane"]: c for c in r["call"]}, gk.public(r)


def test_product_classes(tmp_path):
    c, _ = calls(synthetic(str(tmp_path)))
    assert all(c[k]["present"] for k in (2, 3, 4, 5)), c
    assert c[2]["product_class"] == "tight" and c[5]["product_class"] == "tight", c
    assert c[3]["product_class"] == "faint", c[3]
    assert c[4]["product_class"] == "overloaded" and c[4]["overloaded"] is True, c[4]
    assert c[2]["bp"] and abs(c[2]["bp"] - 3500) < 500, c[2]


def test_primer_dimer_smear_extra(tmp_path):
    c, pub = calls(synthetic(str(tmp_path)))
    assert [c[k]["primer_dimer"] for k in (2, 3, 4, 5)] == ["yes", "no", "yes", "yes"], c
    assert pub["primer_dimer"] == "yes"
    assert c[4]["smeary"] is True and c[2]["smeary"] is False and c[3]["smeary"] is False, c
    assert len(c[5]["extra_bands"]) == 1 and c[5]["extra_bands"][0]["bp"] < 3000, c[5]
    assert c[2]["extra_bands"] == [] and c[3]["extra_bands"] == [], c
