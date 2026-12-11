#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""gel.edges (bin/gel/edges.py): every long straight edge numbered; the gel cut along the four picked.

A synthetic photo: a dark tray, a square-ish orange gel, a yellow label lying across the gel's top edge
(its lower edge level, its upper edge tilted), and a bright glare blob. The tool must draw the gel's left,
right and bottom edges and the label's lower edge; picking those four must give the gel's corners with
near-square angles; a bad pick is refused by name; T, B, L, R pick the photo's border.
"""
import json
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.realpath(__file__))
TOOL = os.path.join(HERE, "..", "..", "bin", "gel", "edges.py")
GEL = [(300, 300), (700, 300), (700, 900), (300, 900)]


def photo(path):
    im = Image.new("RGB", (1000, 1200), (25, 18, 12))
    d = ImageDraw.Draw(im)
    d.polygon(GEL, fill=(200, 120, 30))
    d.polygon([(250, 230), (760, 200), (760, 340), (250, 340)], fill=(235, 215, 40))   # label over the top edge
    d.ellipse([780, 950, 900, 1050], fill=(255, 250, 220))                               # glare
    im.save(path)


def run(tmp, *sets):
    p = os.path.join(tmp, "photos"); os.makedirs(p, exist_ok=True)
    ph = os.path.join(p, "synthetic.png"); photo(ph)
    cmd = [sys.executable, TOOL, ph, "--out", os.path.join(tmp, "out"), "--json"]
    for s in sets:
        cmd += ["--set", s]
    r = subprocess.run(cmd, capture_output=True, text=True)
    return r, (json.loads(r.stdout) if r.returncode == 0 else None)


def edges_of(res):
    with open(res["file"]) as f:
        return json.load(f)["edges"]


def near(e, x0, y0, x1, y1, tol=0.02):
    """Is edge e (fractions) along the segment (x0,y0)-(x1,y1) (pixels)?"""
    a = np.array([e["p0"][0] * 1000, e["p0"][1] * 1200]); b = np.array([e["p1"][0] * 1000, e["p1"][1] * 1200])
    p, q = np.array([x0, y0], float), np.array([x1, y1], float)
    d = (q - p) / np.linalg.norm(q - p); n = np.array([-d[1], d[0]])
    return abs(np.dot(a - p, n)) < tol * 1200 and abs(np.dot(b - p, n)) < tol * 1200


def find(es, *seg):
    hit = [e["id"] for e in es if near(e, *seg)]
    assert hit, ("no edge along", seg, [(e["id"], e["p0"], e["p1"]) for e in es])
    return hit[0]


def test_draws_the_gel_sides_and_picks_make_a_square(tmp_path):
    r, res = run(str(tmp_path / "a"))
    assert r.returncode == 0, r.stderr
    assert not res["found"] and os.path.isfile(res["overlay"])
    es = edges_of(res)
    left, right = find(es, 300, 340, 300, 900), find(es, 700, 340, 700, 900)
    bottom, top = find(es, 300, 900, 700, 900), find(es, 250, 340, 760, 340)
    r, res = run(str(tmp_path / "b"), "EDG_PICK=%d,%d,%d,%d" % (top, right, bottom, left))
    assert r.returncode == 0, r.stderr
    assert res["found"] and os.path.isfile(res["gel"])
    want = [(300, 340), (700, 340), (700, 900), (300, 900)]
    got = [(x * 1000, y * 1200) for x, y in res["corners"]]
    for w in want:
        assert min(np.hypot(w[0] - g[0], w[1] - g[1]) for g in got) < 12, (w, got)
    assert all(abs(a - 90) < 3 for a in res["corner_angles_deg"]), res["corner_angles_deg"]


def test_border_sides_and_bad_picks(tmp_path):
    r, res = run(str(tmp_path / "a"))
    es = edges_of(res)
    left, bottom = find(es, 300, 340, 300, 900), find(es, 300, 900, 700, 900)
    r, res = run(str(tmp_path / "b"), "EDG_PICK=T,R,%d,%d" % (bottom, left))
    assert r.returncode == 0 and res["found"], r.stderr
    got = [(x * 1000, y * 1200) for x, y in res["corners"]]
    assert min(np.hypot(g[0] - 999, g[1]) for g in got) < 5                      # the photo's top right corner
    r, _ = run(str(tmp_path / "c"), "EDG_PICK=1,2,3")
    assert r.returncode != 0 and "exactly four" in (r.stderr + r.stdout)
    r, _ = run(str(tmp_path / "d"), "EDG_PICK=1,2,3,99")
    assert r.returncode != 0 and "99" in (r.stderr + r.stdout)


if __name__ == "__main__":
    import pathlib
    import tempfile
    failed = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            with tempfile.TemporaryDirectory() as t:
                try:
                    fn(pathlib.Path(t))
                    print("ok   " + name)
                except AssertionError as e:
                    failed += 1
                    print("FAIL " + name + ": " + str(e)[:400])
    sys.exit(1 if failed else 0)
