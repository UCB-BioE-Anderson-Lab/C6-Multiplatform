#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""gel.wells (bin/gel/wells.py): every row of repeated shapes numbered; the wells picked, the gel turned.

A synthetic gel crop: orange gel, eight dark slot wells in a row, a band and a smear below each of six of
them, a row of five dark ink marks on the gel well away from the wells (a row of shapes that is not the
wells), turned 100 degrees anticlockwise with black outside, as a gel.edges crop. The tool must draw a row
on the eight wells; picking it must give eight wells and a clockwise turn of about 100 degrees with the
DNA side found by itself; WEL_DOWN flip turns the other way; a row that was not drawn is refused by name.
"""
import json
import math
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.realpath(__file__))
TOOL = os.path.join(HERE, "..", "..", "bin", "gel", "wells.py")
WELLS = [(110 + 60 * i, 150) for i in range(8)]                     # before turning


def photo(path):
    im = Image.new("RGB", (620, 800), (200, 115, 40))
    d = ImageDraw.Draw(im)
    for x, y in WELLS:
        d.rectangle([x - 20, y - 6, x + 20, y + 6], fill=(120, 60, 20))
    for x, _ in WELLS[1:7]:
        d.rectangle([x - 18, 300, x + 18, 308], fill=(235, 215, 70))     # a band
        d.rectangle([x - 18, 420, x + 18, 520], fill=(215, 150, 55))     # a smear
    for i in range(5):
        d.ellipse([150 + 75 * i - 5, 680 - 5, 150 + 75 * i + 5, 680 + 5], fill=(60, 40, 30))   # ink marks
    rng = np.random.default_rng(1)
    a = np.asarray(im, np.float32) + rng.normal(0, 3, (800, 620, 3))
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).rotate(100, expand=True, fillcolor=(0, 0, 0))
    im.save(path)
    return im.size


def run(tmp, *sets):
    p = os.path.join(tmp, "photos"); os.makedirs(p, exist_ok=True)
    ph = os.path.join(p, "gel_synthetic.png"); size = photo(ph)
    cmd = [sys.executable, TOOL, ph, "--out", os.path.join(tmp, "out%d" % len(os.listdir(tmp))), "--json"]
    for s in sets:
        cmd += ["--set", s]
    r = subprocess.run(cmd, capture_output=True, text=True)
    return r, (json.loads(r.stdout) if r.returncode == 0 else None), size


def well_row(res, size):
    """The drawn row lying on the eight wells: its id."""
    W, H = size
    # where the wells went: rotate about the centre of the 620 x 800 original by 100 degrees anticlockwise
    t = math.radians(100)
    want = []
    for x, y in WELLS:
        dx, dy = x - 310, y - 400
        want.append((W / 2 + dx * math.cos(t) + dy * math.sin(t), H / 2 - dx * math.sin(t) + dy * math.cos(t)))
    with open(res["file"]) as f:
        rows = json.load(f)["rows"]
    for r in rows:
        pts = [(x * W, y * H) for x, y in r["centres"]]
        hit = sum(any(math.hypot(px - wx, py - wy) < 15 for px, py in pts) for wx, wy in want)
        if r["kind"] == "dark" and hit >= 7 and len(pts) <= 9:
            return r["id"]
    return None


def test_draws_the_wells_and_the_pick_turns_the_gel_upright(tmp_path):
    r, res, size = run(str(tmp_path))
    assert r.returncode == 0, r.stderr
    rid = well_row(res, size)
    assert rid, json.load(open(res["file"]))["rows"]
    r, res, _ = run(str(tmp_path), "WEL_PICK=" + rid)
    assert r.returncode == 0, r.stderr
    assert res["found"] and res["n_wells"] in (7, 8), res
    assert abs(res["turn_cw_deg"] - 100) < 4, res["turn_cw_deg"]
    assert res["dna_side_sure"], res
    assert os.path.isfile(res["oriented"])
    r, res2, _ = run(str(tmp_path), "WEL_PICK=" + rid, "WEL_DOWN=flip")
    assert abs(((res2["turn_cw_deg"] - res["turn_cw_deg"]) % 360) - 180) < 1, (res2["turn_cw_deg"], res["turn_cw_deg"])


def glinting(path):
    """Eight wells that are not dark slots but a jumble of light and dark diamonds (glints off the well's walls):
    the same glints in each well, as the light falls the same on each, but jittered and a third of them missing;
    a straight bright edge across the gel and six bands, a row that is not the wells."""
    rng = np.random.default_rng(7)
    im = Image.new("RGB", (620, 800), (190, 110, 40))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 60, 620, 66], fill=(240, 170, 90))                          # a straight bright edge
    glints = [(rng.uniform(-16, 16), rng.uniform(-5, 5), rng.uniform(2, 5), rng.random() < 0.5) for _ in range(9)]
    for x, y in WELLS:                                              # the same glints in each well, jittered, some missing
        for gx, gy, r, light in glints:
            if rng.random() < 0.3:
                continue
            cx, cy = x + gx + rng.uniform(-2, 2), y + gy + rng.uniform(-1.5, 1.5)
            d.polygon([(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)], fill=(250, 210, 150) if light else (90, 45, 15))
    for x, _ in WELLS[1:7]:
        d.rectangle([x - 18, 300, x + 18, 308], fill=(235, 215, 70))
    a = np.asarray(im, np.float32) + rng.normal(0, 3, (800, 620, 3))
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(path)


def test_counted_wells_found_however_they_glint(tmp_path):
    ph = os.path.join(str(tmp_path), "gel_glint.png"); glinting(ph)
    r = subprocess.run([sys.executable, TOOL, ph, "--out", os.path.join(str(tmp_path), "o"), "--set", "WEL_COUNT=8", "--json"], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    rows = json.load(open(json.loads(r.stdout)["file"]))["rows"]
    # along the row each centre within 12 px of its well; across it within 0.35 of the 60 px step (the search's
    # own height, never slid across; on Chris's 99 clicked wells it is typically 0.12 of a step off, at worst 0.3)
    hits = [row["id"] for row in rows if all(any(abs(x * 620 - wx) < 12 and abs(y * 800 - wy) < 21 for x, y in row["centres"])
                                             for wx, wy in WELLS)]
    assert hits and hits[0] in ("R1", "R2"), [(row["id"], row["centres"][0]) for row in rows]   # among the first two drawn
    r = subprocess.run([sys.executable, TOOL, ph, "--out", os.path.join(str(tmp_path), "p"), "--set", "WEL_COUNT=8",
                        "--set", "WEL_PICK=" + hits[0], "--json"], capture_output=True, text=True)
    res = json.loads(r.stdout)
    assert res["n_wells"] == 8 and abs(res["turn_cw_deg"]) < 2, res


def test_a_row_not_drawn_is_refused(tmp_path):
    r, res, _ = run(str(tmp_path), "WEL_PICK=R99")
    assert r.returncode != 0 and "R99" in (r.stderr + r.stdout)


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
                    print("FAIL " + name + ": " + str(e)[:600])
    sys.exit(1 if failed else 0)
