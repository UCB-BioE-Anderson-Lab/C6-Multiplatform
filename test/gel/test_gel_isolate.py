#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""gel.isolate (bin/gel/isolate.py): the gel cut out by a colour range as one four-sided shape.

A synthetic photo: a dark tray, an orange trapezoid (the gel, cut irregularly from a slab), a yellow tape
label and a red glow. The default range (hue 15 to 45) must take the trapezoid alone; the corners must be
its corners; the tape (hue about 55) must be left out; a range moved onto the tape must find the tape.
"""
import json
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.realpath(__file__))
TOOL = os.path.join(HERE, "..", "..", "bin", "gel", "isolate.py")
GEL = [(300, 260), (700, 240), (740, 900), (280, 930)]           # a trapezoid, corners in order


def photo(path):
    im = Image.new("RGB", (1000, 1200), (25, 18, 12))
    d = ImageDraw.Draw(im)
    d.polygon(GEL, fill=(230, 140, 30))                            # orange: hue about 31
    d.rectangle([250, 60, 800, 160], fill=(235, 215, 40))           # yellow tape: hue about 54
    d.ellipse([60, 1000, 260, 1150], fill=(200, 30, 20))            # red glow: hue about 3
    for x in range(360, 700, 70):                                   # wells: dark slots in the gel
        d.rectangle([x, 300, x + 40, 318], fill=(90, 50, 15))
    im.save(path)


def run(tmp, *sets):
    p = os.path.join(tmp, "photos"); os.makedirs(p, exist_ok=True)
    ph = os.path.join(p, "synthetic.png"); photo(ph)
    cmd = [sys.executable, TOOL, ph, "--out", os.path.join(tmp, "out"), "--json"]
    for s in sets:
        cmd += ["--set", s]
    r = subprocess.run(cmd, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def test_default_range_takes_the_trapezoid_not_the_tape(tmp_path):
    res = run(str(tmp_path))
    assert res["found"]
    got = [(x * 1000, y * 1200) for x, y in res["corners"]]
    for c in GEL:
        assert min(np.hypot(c[0] - g[0], c[1] - g[1]) for g in got) < 25, (c, got)
    assert os.path.isfile(res["gel"]) and os.path.isfile(res["histogram"]) and os.path.isfile(res["overlay"])
    crop = Image.open(res["gel"])
    assert crop.height > crop.width                                  # long side upright


def test_range_on_the_tape_finds_the_tape(tmp_path):
    res = run(str(tmp_path), "ISO_HUE_MIN=48", "ISO_HUE_MAX=62")
    assert res["found"]
    ys = [y * 1200 for _, y in res["corners"]]
    assert max(ys) < 200                                             # the tape, at the top


def test_settings_record_the_range(tmp_path):
    res = run(str(tmp_path), "ISO_VAL_MIN=120")
    with open(res["settings"]) as f:
        s = json.load(f)
    assert s["stage"] == "isolate" and s["params"]["ISO_VAL_MIN"] == 120
    assert "ISO_HUE_MIN" in s["stage_dials"]



def shadowed(path):
    """The trapezoid gel, its lower half in shadow (a third as bright), on a tray lit evenly, plus a
    patch of the gel's colour bridging its right edge (a label of the same tint lying over it)."""
    im = Image.new("RGB", (1000, 1200), (25, 18, 12))
    d = ImageDraw.Draw(im)
    d.polygon(GEL, fill=(230, 140, 30))
    d.rectangle([650, 205, 770, 300], fill=(225, 135, 30))        # same-tint label over the top right corner
    a = np.asarray(im, np.float32)
    yy = np.arange(1200)[:, None]
    shade = np.where(yy > 600, 0.33, 1.0)
    a = a * shade[..., None]
    Image.fromarray(a.astype(np.uint8)).save(path)


def run_on(tmp, maker, *sets):
    p = os.path.join(tmp, "photos"); os.makedirs(p, exist_ok=True)
    ph = os.path.join(p, "shadowed.png"); maker(ph)
    cmd = [sys.executable, TOOL, ph, "--out", os.path.join(tmp, "out"), "--json"]
    for s in sets:
        cmd += ["--set", s]
    r = subprocess.run(cmd, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def worst_corner(res):
    got = [(x * 1000, y * 1200) for x, y in res["corners"]]
    return max(min(np.hypot(c[0] - g[0], c[1] - g[1]) for g in got) for c in GEL)


def test_shadow_loses_lower_half_unless_flattened(tmp_path):
    plain = run_on(str(tmp_path / "a"), shadowed, "ISO_SIDES=hull")
    assert plain["found"] and max(y for _, y in plain["corners"]) * 1200 < 700, plain["corners"]
    flat = run_on(str(tmp_path / "b"), shadowed, "ISO_FLAT_PX=150", "ISO_VAL_MIN=60")
    assert flat["found"] and worst_corner(flat) < 30, flat["corners"]


def test_edges_drop_the_overhanging_label(tmp_path):
    hull_only = run_on(str(tmp_path / "a"), shadowed, "ISO_FLAT_PX=150", "ISO_VAL_MIN=60", "ISO_SIDES=hull")
    edges = run_on(str(tmp_path / "b"), shadowed, "ISO_FLAT_PX=150", "ISO_VAL_MIN=60")
    assert worst_corner(hull_only) > 40, hull_only["corners"]            # the label pulls a corner out
    assert worst_corner(edges) < 30 and all(edges["sides_fitted"]), (edges["corners"], edges["sides_fitted"])


if __name__ == "__main__":
    import tempfile
    import pathlib
    failed = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            with tempfile.TemporaryDirectory() as t:
                try:
                    fn(pathlib.Path(t))
                    print("ok   " + name)
                except AssertionError as e:
                    failed += 1
                    print("FAIL " + name + ": " + str(e)[:300])
    sys.exit(1 if failed else 0)
