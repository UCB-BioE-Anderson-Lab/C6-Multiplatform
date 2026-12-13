#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""gel.labels (bin/gel/labels.py): a labels file checked against the vocabulary, drawn, and idealized.

A plain photo and a labels file for a gel turned 10 degrees: five wells 60 pixels apart, the last one
partial; lane 2 a marker with three bands; lane 3 bent (its path turns), with a band 200 pixels along it;
a smear in lane 4; a broken corner and a tear. The idealized gel must put the wells at u = n on v = 0,
the bent lane's band at v = 200 (measured along the lane, not straight down), the smear's span in order,
and the outline at the right side of the row; a file with a label or kind outside the vocabulary is
refused by name.
"""
import json
import math
import os
import subprocess
import sys

from PIL import Image

HERE = os.path.dirname(os.path.realpath(__file__))
TOOL = os.path.join(HERE, "..", "..", "bin", "gel", "labels.py")
A = math.radians(10)
E, D = (math.cos(A), math.sin(A)), (-math.sin(A), math.cos(A))       # along the row, down the gel
O = (100.0, 120.0)


def at(u, v):
    """Photo pixel at u wells along the row and v pixels down from it (step 60)."""
    return [round(O[0] + 60 * u * E[0] + v * D[0], 2), round(O[1] + 60 * u * E[1] + v * D[1], 2)]


def labels():
    it = [{"label": "well", "xy": at(n, 0), "n": n} for n in range(1, 5)]
    it.append({"label": "well", "xy": at(5, 0), "n": 5, "partial": True})
    it += [{"label": "lane", "n": 2, "kind": "marker", "points": [at(2, 0), at(2, 400)]},
           {"label": "band", "n": 2, "kind": "tight", "ends": [at(1.7, 100), at(2.3, 100)]},
           {"label": "band", "n": 2, "kind": "tight", "ends": [at(1.7, 150), at(2.3, 150)]},
           {"label": "band", "n": 2, "kind": "faint", "ends": [at(1.7, 300), at(2.3, 300)]},
           # lane 3 runs straight down 100 px, then slants 0.6 wells across over the next 150 px of v
           {"label": "lane", "n": 3, "kind": "single_product", "points": [at(3, 0), at(3, 100), at(3.6, 250)]}]
    seg = math.hypot(0.6 * 60, 150)                                 # length of the slanted part
    t = 100 / seg                                                   # 100 px further along it
    mid = (3 + 0.6 * t, 100 + 150 * t)
    it += [{"label": "band", "n": 3, "kind": "tight", "ends": [at(mid[0] - 0.3, mid[1]), at(mid[0] + 0.3, mid[1])]},
           {"label": "band", "n": 4, "kind": "smear", "ends": [at(3.7, 120), at(4.3, 120)], "span": [at(4, 260), at(4, 90)]},
           {"label": "gel_edge", "points": [at(0, -40), at(6, -40), at(6, 500), at(0, 500)]},
           {"label": "gel_corner", "xy": at(6, -40), "state": "broken"},
           {"label": "tear", "points": [at(5.5, -40), at(6, 20)]},
           {"label": "artifact", "box": [400, 400, 450, 450], "kind": "glare"},
           {"label": "paper_label", "box": [100, 10, 300, 60], "text": "M 1 2 3"}]
    return {"dna": "down", "items": it}


def run(tmp, L, *extra):
    p = os.path.join(str(tmp), "g.png")
    Image.new("RGB", (700, 700), (60, 50, 40)).save(p)
    lf = os.path.join(str(tmp), "labels.json")
    json.dump(L, open(lf, "w"))
    out = os.path.join(str(tmp), "out")
    os.makedirs(out, exist_ok=True)
    return subprocess.run([sys.executable, TOOL, p, "--labels", lf, "--out", out, "--json", *extra],
                          capture_output=True, text=True), out


def test_labels_are_idealized_with_bent_lanes_straightened(tmp_path):
    r, out = run(tmp_path, labels())
    assert r.returncode == 0, r.stderr
    res = json.loads(r.stdout)
    for f in res["files"].values():
        assert os.path.isfile(f)
    assert abs(res["step_px"] - 60) < 0.01 and abs(res["row_angle_deg"] - 10) < 0.01
    I = json.load(open(res["files"]["ideal_json"]))
    for w in I["wells"]:
        assert abs(w["u"] - w["n"]) < 1e-3 and abs(w["v"]) < 0.1
    assert I["wells"][-1]["partial"]
    b2 = [b["v"] for b in I["bands"] if b["n"] == 2]
    assert [round(v) for v in b2] == [100, 150, 300]
    b3 = [b for b in I["bands"] if b["n"] == 3][0]
    assert abs(b3["v"] - 200) < 0.5 and b3["traced"]               # straight down would give less
    sm = [b for b in I["bands"] if b["kind"] == "smear"][0]
    assert [round(v) for v in sm["span"]] == [90, 260] and not sm["traced"]
    assert I["corners"][0]["state"] == "broken" and abs(I["corners"][0]["uv"][0] - 6) < 1e-3
    assert {l["n"]: l["kind"] for l in I["lanes"]} == {2: "marker", 3: "single_product"}


def test_a_label_outside_the_vocabulary_is_refused_by_name(tmp_path):
    L = labels()
    L["items"].append({"label": "blob", "xy": [1, 2]})
    L["items"].append({"label": "band", "n": 2, "kind": "wobbly", "ends": [[0, 0], [1, 1]]})
    L["items"].append({"label": "lane", "n": 9, "kind": "empty", "points": [[0, 0], [0, 9]]})
    r, _ = run(tmp_path, L)
    assert r.returncode != 0
    assert "'blob' is not in the vocabulary" in r.stderr
    assert "kind is one of" in r.stderr and "'wobbly'" in r.stderr
    assert "n 9 names no well" in r.stderr


def test_vocab_prints_every_label():
    r = subprocess.run([sys.executable, TOOL, "--vocab"], capture_output=True, text=True)
    assert r.returncode == 0
    for k in ("gel_edge", "gel_corner", "tear", "well", "lane", "band", "dye_front", "paper_label", "artifact",
              "primer_dimer", "single_product", "marker"):
        assert k in r.stdout


def test_band_fluorescence_is_measured_and_the_run_is_described(tmp_path):
    """Lane 2's bands drawn into the photo: the one at v 150 giving twice the light above the gel of the
    one at v 100 (written as a camera writes light, sRGB encoded), the one at v 300 at 255 (saturated). Their volumes must come out about 1 to 2, the third flagged
    saturated, and the findings must say the gel ran at an angle (lane 3 slants) and name the marker."""
    from PIL import ImageDraw
    p = os.path.join(str(tmp_path), "g.png")
    im = Image.new("RGB", (700, 700), (60, 50, 40))
    d = ImageDraw.Draw(im)
    def enc(light):                                   # light (0 to 1) to the 8-bit sRGB value a camera writes
        return round(255 * (12.92 * light if light <= 0.0031308 else 1.055 * light ** (1 / 2.4) - 0.055))
    bg = ((50 / 255 + 0.055) / 1.055) ** 2.4          # the gel's green, as light
    for v, g in ((100, enc(bg + 0.10)), (150, enc(bg + 0.20)), (300, 255)):
        d.polygon([tuple(at(1.7, v - 3)), tuple(at(2.3, v - 3)), tuple(at(2.3, v + 3)), tuple(at(1.7, v + 3))], fill=(60, g, 40))
    im.save(p)
    lf = os.path.join(str(tmp_path), "labels.json")
    json.dump(labels(), open(lf, "w"))
    out = os.path.join(str(tmp_path), "out")
    os.makedirs(out)
    r = subprocess.run([sys.executable, TOOL, p, "--labels", lf, "--out", out, "--json"], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    I = json.load(open(json.loads(r.stdout)["files"]["ideal_json"]))
    b2 = {round(b["v"]): b["intensity"] for b in I["bands"] if b["n"] == 2}
    assert b2[100]["channel"] == "G"
    ratio = b2[150]["volume"] / b2[100]["volume"]
    assert 1.7 < ratio < 2.3, ratio
    assert b2[100]["saturated"] == 0 and b2[300]["saturated"] > 0.5
    what = {f["what"]: f for f in I["findings"]}
    assert "run_at_angle" in what and what["run_at_angle"]["slant_deg"] > 3
    assert what["marker"]["lanes"] == [2] and "saturated" in what and what["saturated"]["lanes"] == [2]


def test_ladder_sizes_named_by_eye_are_used(tmp_path):
    """Marker bands each labelled with their size (bp, read by eye): the fit must go through those sizes,
    not a matching of its own; lane 3's band, between the 4 kb and 3 kb bands, must read between them."""
    L = labels()
    it = [i for i in L["items"] if not (i["label"] == "band" and i["n"] == 2)]
    for v, bp in ((100, 8000), (140, 5000), (175, 4000), (240, 3000), (320, 2000)):
        it.append({"label": "band", "n": 2, "kind": "tight", "ends": [at(1.7, v), at(2.3, v)], "bp": bp})
    L["items"] = it
    r, out = run(tmp_path, L, "--ladder", "neb-1kb")
    assert r.returncode == 0, r.stderr
    I = json.load(open(json.loads(r.stdout)["files"]["ideal_json"]))
    mk = I["markers"][0]
    assert mk["read"] == "named by eye" and sorted(b["bp"] for b in mk["bands"]) == [2000, 3000, 4000, 5000, 8000]
    b3 = [b for b in I["bands"] if b["n"] == 3][0]
    assert 3000 < b3["bp"] < 4000, b3["bp"]


def test_ladder_anchored_on_its_bright_pair_counts_out(tmp_path):
    """Chris's way: the ladder's bright band, quenched into a pair, labelled anchor on both halves; the
    others named by counting out from it. With neb-1kb (bright 3 kb): three bands above are 4, 5, 6 kb and
    two below are 2 and 1.5 kb; lane 3's band, between the 4 kb band and the pair, reads between 3 and 4 kb."""
    L = labels()
    it = [i for i in L["items"] if not (i["label"] == "band" and i["n"] == 2)]
    for v in (80, 120, 165, 290, 330):
        it.append({"label": "band", "n": 2, "kind": "tight", "ends": [at(1.7, v), at(2.3, v)]})
    for v in (232, 248):
        it.append({"label": "band", "n": 2, "kind": "tight", "ends": [at(1.7, v), at(2.3, v)], "anchor": True})
    L["items"] = it
    r, out = run(tmp_path, L, "--ladder", "neb-1kb")
    assert r.returncode == 0, r.stderr
    I = json.load(open(json.loads(r.stdout)["files"]["ideal_json"]))
    mk = I["markers"][0]
    assert mk["read"] == "anchored on its bright band"
    assert [(round(b["v"]), b.get("bp")) for b in I["bands"] if b["n"] == 2] == \
        [(80, 6001), (120, 5001), (165, 4001), (232, 3001), (248, None), (290, 2000), (330, 1500)]
    b3 = [b for b in I["bands"] if b["n"] == 3][0]
    assert 3001 < b3["bp"] < 4001, b3["bp"]


def test_a_marker_lane_may_name_its_ladder(tmp_path):
    """Older lab gels used lambda BstEII. A marker lane labelled ladder lambda-bsteii, its bright pair
    anchored, is read with that ladder whatever --ladder says: the pair is 2323 and 1929, the band above is
    3675, the one below the 1371 and 1264 pair, which run as one (1318, their mean)."""
    L = labels()
    it = [i for i in L["items"] if not (i["label"] == "band" and i["n"] == 2)]
    for i in it:
        if i["label"] == "lane" and i["n"] == 2:
            i["ladder"] = "lambda-bsteii"
    for v in (150, 300):
        it.append({"label": "band", "n": 2, "kind": "tight", "ends": [at(1.7, v), at(2.3, v)]})
    for v in (220, 245):
        it.append({"label": "band", "n": 2, "kind": "tight", "ends": [at(1.7, v), at(2.3, v)], "anchor": True})
    L["items"] = it
    r, out = run(tmp_path, L, "--ladder", "neb-1kb")
    assert r.returncode == 0, r.stderr
    I = json.load(open(json.loads(r.stdout)["files"]["ideal_json"]))
    assert I["markers"][0]["ladder"] == "lambda-bsteii"
    assert [(round(b["v"]), b.get("bp")) for b in I["bands"] if b["n"] == 2] == [(150, 3675), (220, 2323), (245, 1929), (300, 1318)]


def test_expected_size_is_tested_within_the_error_of_the_read(tmp_path):
    """Lane 3's band reads between 3 and 4 kb off the ladder named by eye. Expected 3.5 kb: consistent, with a
    95% range that holds the read size. Expected 9 kb, inside the ladder: no band is consistent, the band is
    smaller. Expected 20 kb, above the ladder: the gel cannot test it."""
    L = labels()
    it = [i for i in L["items"] if not (i["label"] == "band" and i["n"] == 2)]
    for v, bp in ((60, 10002), (100, 8001), (140, 5001), (175, 4001), (240, 3001), (320, 2000)):
        it.append({"label": "band", "n": 2, "kind": "tight", "ends": [at(1.7, v), at(2.3, v)], "bp": bp})
    L["items"] = it
    def verdict(E):
        for i in L["items"]:
            if i["label"] == "lane" and i["n"] == 3:
                i["expected_bp"] = E
        r, out = run(tmp_path, L, "--ladder", "neb-1kb")
        assert r.returncode == 0, r.stderr
        I = json.load(open(json.loads(r.stdout)["files"]["ideal_json"]))
        return [f for f in I["findings"] if f["what"] == "expected"][0], [b for b in I["bands"] if b["n"] == 3][0]
    f, b = verdict(3500)
    assert f["verdict"] == "consistent" and b["bp_range95"][0] < b["bp"] < b["bp_range95"][1]
    assert verdict(9000)[0]["verdict"] == "too_small"
    assert verdict(20000)[0]["verdict"] == "untestable"
