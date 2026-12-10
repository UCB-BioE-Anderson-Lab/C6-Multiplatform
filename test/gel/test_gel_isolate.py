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
