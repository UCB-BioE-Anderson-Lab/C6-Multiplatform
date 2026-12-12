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


def turned_wells(size):
    """Where the eight wells are in the turned photo."""
    W, H = size
    t = math.radians(100)
    return [(W / 2 + (x - 310) * math.cos(t) + (y - 400) * math.sin(t), H / 2 - (x - 310) * math.sin(t) + (y - 400) * math.cos(t))
            for x, y in WELLS]


def read_run(tmp, reading, *sets):
    p = os.path.join(tmp, "photos"); os.makedirs(p, exist_ok=True)
    ph = os.path.join(p, "gel_synthetic.png"); size = photo(ph)
    rf = os.path.join(tmp, "reading%d.json" % len(os.listdir(tmp)))
    with open(rf, "w") as f:
        json.dump(reading(size) if callable(reading) else reading, f)
    return run(tmp, "WEL_READ=" + rf, *sets)


def test_wells_read_by_eye_are_fitted_checked_and_turn_the_gel(tmp_path):
    """A reading by eye (Chris 2026-12-11, "llm first, math second"): eight centres, each a few pixels out, one
    read 25 px off the row. The tool fits a straight even row (the off one barely moves it), says which read is
    off, turns the gel by about 100 degrees, and a dna side read by eye overrides the gel-reach guess."""
    rng = np.random.default_rng(3)
    def reading(size):
        w = [(x + rng.uniform(-4, 4), y + rng.uniform(-4, 4)) for x, y in turned_wells(size)]
        u = np.subtract(turned_wells(size)[-1], turned_wells(size)[0]); u = u / np.linalg.norm(u)
        w[3] = (w[3][0] - 25 * u[1], w[3][1] + 25 * u[0])                       # one read 25 px across the row
        return {"wells": [list(map(float, p)) for p in w], "confidence": "high", "notes": "synthetic"}
    r, res, size = read_run(str(tmp_path), reading)
    assert r.returncode == 0, r.stderr
    assert res["found"] and res["n_wells"] == 8, res
    assert abs(res["turn_cw_deg"] - 100) < 3, res["turn_cw_deg"]
    rd = res["reading"]
    assert rd["off_row"] == [4] and rd["notes"] == "synthetic", rd                # the fourth along, the one read off
    W, H = size
    got = [(x * W, y * H) for x, y in res["wells"]]
    true = turned_wells(size)
    assert all(min(math.hypot(gx - tx, gy - ty) for gx, gy in got) < 9 for tx, ty in true), (got, true)
    # numbered left to right once turned upright: well 1 is the first of WELLS, well 8 the last
    assert math.hypot(got[0][0] - true[0][0], got[0][1] - true[0][1]) < 9 and math.hypot(got[-1][0] - true[-1][0], got[-1][1] - true[-1][1]) < 9, (got[0], true[0])
    # the DNA runs right in the turned photo; read as left, the turn is the other way round
    r, res2, _ = read_run(str(tmp_path), lambda sz: {"wells": [list(p) for p in turned_wells(sz)], "dna": "left"})
    assert r.returncode == 0, r.stderr
    assert abs(((res2["turn_cw_deg"] - res["turn_cw_deg"]) % 360) - 180) < 3, (res2["turn_cw_deg"], res["turn_cw_deg"])
    assert res2["dna_side"].startswith("read by eye"), res2


def test_a_reading_with_a_pick_or_a_bad_side_is_refused(tmp_path):
    r, _, _ = read_run(str(tmp_path), lambda sz: {"wells": [list(p) for p in turned_wells(sz)]}, "WEL_PICK=R1")
    assert r.returncode != 0 and "WEL_PICK" in (r.stderr + r.stdout)
    r, _, _ = read_run(str(tmp_path), lambda sz: {"wells": [list(p) for p in turned_wells(sz)], "dna": "sideways"})
    assert r.returncode != 0 and "dna" in (r.stderr + r.stdout)
    r, _, _ = read_run(str(tmp_path), {"wells": [[10, 10]]})
    assert r.returncode != 0 and "at least 2" in (r.stderr + r.stdout)


def test_partial_wells_sit_where_the_whole_ones_put_them(tmp_path):
    """Wells cut by the gel's edge (Chris 2026-12-11, demo m01: wells 5 and 6 off centre): a partial well's middle
    is not seen, so its read is far off. Marked partial, it does not pull the row, and is placed where the row says."""
    def reading(size):
        w = [list(p) for p in turned_wells(size)]
        u = np.subtract(w[-1], w[0]) / 7
        w[0] = list(np.add(w[0], 0.35 * u)); w[-1] = list(np.subtract(w[-1], 0.35 * u))   # read at the visible half
        return {"wells": w, "partial": [1, 8]}
    r, res, _ = read_run(str(tmp_path), reading)
    assert r.returncode == 0, r.stderr
    W, H = res["size"] if "size" in res else Image.open(os.path.join(str(tmp_path), "photos", "gel_synthetic.png")).size
    true = turned_wells((W, H)); got = [(x * W, y * H) for x, y in res["wells"]]
    assert res["reading"]["partial"] == [1, 8] and res["reading"]["off_row"] == [], res["reading"]
    assert max(min(math.hypot(gx - tx, gy - ty) for gx, gy in got) for tx, ty in true) < 6, (got, true)
    r, res, _ = read_run(str(tmp_path), {"wells": [[1, 1], [2, 2], [3, 3]], "partial": [1, 9]})
    assert r.returncode != 0 and "partial" in (r.stderr + r.stdout)


def test_grid_rulers_and_tiles_round_each_well(tmp_path):
    grid = os.path.join(HERE, "..", "..", "bin", "gel", "grid.py")
    ph = os.path.join(str(tmp_path), "g.png"); photo(ph)
    rf = os.path.join(str(tmp_path), "rd.json")
    with open(rf, "w") as f:
        json.dump({"wells": [[100, 100], [200, 100], [300, 100]]}, f)
    r = subprocess.run([sys.executable, grid, ph, "--out", os.path.join(str(tmp_path), "o"), "--region", "50,50,250,150", "--ruler", "--json"],
                       capture_output=True, text=True)
    assert r.returncode == 0 and json.loads(r.stdout)["step"] == 10, r.stderr
    r = subprocess.run([sys.executable, grid, ph, "--out", os.path.join(str(tmp_path), "t"), "--read", rf, "--tiles", "--wells", "1,3", "--json"],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    res = json.loads(r.stdout)
    assert res["wells"] == [1, 3] and abs(res["half"] - 60) < 1 and os.path.basename(res["file"]) == "tiles_g.png", res
    r = subprocess.run([sys.executable, grid, ph, "--out", os.path.join(str(tmp_path), "u"), "--read", rf, "--tiles", "--wells", "4"],
                       capture_output=True, text=True)
    assert r.returncode != 0 and "1 to 3" in (r.stderr + r.stdout)


def test_grid_draws_a_region_and_refuses_one_off_the_photo(tmp_path):
    grid = os.path.join(HERE, "..", "..", "bin", "gel", "grid.py")
    ph = os.path.join(str(tmp_path), "g.png"); photo(ph)
    rf = os.path.join(str(tmp_path), "rd.json")
    with open(rf, "w") as f:
        json.dump({"wells": [[100, 100], [200, 100]]}, f)
    r = subprocess.run([sys.executable, grid, ph, "--out", os.path.join(str(tmp_path), "o"), "--region", "50,50,450,250",
                        "--step", "10", "--stretch", "--read", rf, "--json"], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    res = json.loads(r.stdout)
    im = Image.open(res["file"])
    assert im.size == (1100 + 2 * 46, 550 + 2 * 46) and res["region"] == [50, 50, 450, 250], (im.size, res)
    r = subprocess.run([sys.executable, grid, ph, "--out", os.path.join(str(tmp_path), "p"), "--region", "5000,5000,6000,6000"],
                       capture_output=True, text=True)
    assert r.returncode != 0 and "outside" in (r.stderr + r.stdout)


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
