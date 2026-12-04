#!/opt/homebrew/opt/python@3.12/bin/python3.12
"""The single-stage plate tools compose to the pipeline's answer, and each keeps the dial contract.

    test/plate/test_plate_toolkit.py

Offline, on the synthetic plate of test/plate/test_plate_colonies.py. find -> detect (each photo) ->
register -> classify -> quality -> overlay, run as separate commands, must give the counts
colonies.py gives; every tool writes settings.json with resolved params, preset, commit and input
sha256 and refuses an unknown dial by name; detect's watershed split cuts two touching colonies in
two and leaves them whole when splitting is off; the photos stay byte-identical. When the s01
checkpoint photos are present, the chain with the tlib3-plate preset gives green 13 / white 0 /
intermediate 0, as colonies.py does.
"""
import json
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
from test_plate_colonies import ROOT, TOOL, _plate, _sha  # noqa: E402

BIN = os.path.join(ROOT, "bin", "plate")
PRESET = os.path.join(BIN, "presets", "tlib3-plate.json")
def _checkpoint(pattern="tlib3_ptlib3d_s3_transform_2026-12-03_*"):
    """The s01 checkpoint folder in Pimar, found by pattern: its real name carries the student's
    username, which this public repository does not (test/plates/MANIFEST.tsv uses pseudonyms)."""
    import glob
    hits = sorted(glob.glob(os.path.join(os.path.expanduser(
        "~/Documents/GitHub/Pimar/experiments/TPcon6/Tlib3/checkpoints"), pattern)))
    return hits[0] if hits else os.path.expanduser("~/Documents/GitHub/Pimar/(s01 checkpoint not present)")


S01 = _checkpoint()
fails = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


def run(tool, *args):
    r = subprocess.run([sys.executable, os.path.join(BIN, tool), *args, "--json"], capture_output=True, text=True)
    try:
        return r, json.loads(r.stdout)
    except ValueError:
        return r, {}


def chain(white, blue, d, extra=()):
    for p, light in ((white, "white"), (blue, "blue")):
        run("detect.py", p, "--light", light, "--out", os.path.join(d, light), *extra)
    stem = lambda p: os.path.splitext(os.path.basename(p))[0]  # noqa: E731
    wb = os.path.join(d, "white", "blobs_%s.json" % stem(white))
    bb = os.path.join(d, "blue", "blobs_%s.json" % stem(blue))
    run("register.py", wb, bb, "--out", os.path.join(d, "reg"), *extra)
    r, res = run("classify.py", "--white", wb, "--blue", bb, "--out", os.path.join(d, "cls"), *extra)
    run("quality.py", os.path.join(d, "cls"), "--out", os.path.join(d, "q"), *extra)
    run("overlay.py", white, os.path.join(d, "cls", "colonies.json"), "--light", "white", "--out",
        os.path.join(d, "ov"), *extra)
    return r, res


def touching(path, split_gap):
    w, h = 1500, 2000
    im = Image.new("RGB", (w, h), (150, 152, 155))
    d = ImageDraw.Draw(im)
    d.ellipse([150, 400, 1350, 1600], fill=(200, 185, 140))
    for cx, cy in ((600, 900), (900, 1100), (700, 1300)):
        d.ellipse([cx - 22, cy - 22, cx + 22, cy + 22], fill=(225, 200, 110))
    for cx in (750 - split_gap / 2, 750 + split_gap / 2):            # two colonies grown into each other
        d.ellipse([cx - 30, 700 - 30, cx + 30, 700 + 30], fill=(225, 200, 110))
    im.save(path, quality=95)


def main():
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "checkpoint")
        os.makedirs(src)
        a, b = os.path.join(src, "IMG_1.JPG"), os.path.join(src, "IMG_2.JPG")
        _plate(a, blue=False, rot_deg=6, shift=(40, -30))
        _plate(b, blue=True)
        before = {p: _sha(p) for p in (a, b)}
        whole = subprocess.run([sys.executable, TOOL, a, b, "--out", os.path.join(tmp, "whole"), "--json"],
                               capture_output=True, text=True)
        want = json.loads(whole.stdout)["counts"]
        d = os.path.join(tmp, "chain")
        r, res = chain(a, b, d)
        ok(r.returncode == 0 and res.get("counts") == want,
           "detect/register/classify as separate tools give the pipeline's counts %s: %s %s"
           % (want, res.get("counts"), r.stderr.strip()[-200:]))
        q = json.load(open(os.path.join(d, "q", "quality.json")))
        ok(q.get("line") == "- Plate is interpretable", "quality.py on the chain: %s" % q.get("line"))
        ok(os.path.isfile(os.path.join(d, "ov", "overlay_IMG_1.png")), "overlay.py draws on a copy under --out")
        r, f = run("find.py", a, b, "--out", os.path.join(tmp, "find"))
        ok(r.returncode == 0 and all(os.path.isfile(os.path.join(tmp, "find", n)) for n in
                                     ("crop_IMG_1.png", "mask_IMG_1.png", "plate_IMG_2.json")),
           "find.py writes the crop, the mask and the plate per photo")
        r2, f2 = run("find.py", a, "--out", os.path.join(tmp, "find2"), "--set", "PLATE_FIT=circle")
        pb, pc = f["plates"]["IMG_1.JPG"]["plate"], f2["plates"]["IMG_1.JPG"]["plate"] if f2 else {}
        ok(pc and abs(pb["r"] - pc.get("r", 0)) < 0.05 * pb["r"],
           "PLATE_FIT=circle finds the same dish as bbox on a clean plate: %s vs %s" % (pb, pc))
        r, res = run("rotate.py", a, "--registration", os.path.join(d, "reg", "registration.json"),
                     "--out", os.path.join(tmp, "rot"))
        ok(r.returncode == 0 and os.path.isfile(res.get("rotated", "")), "rotate.py turns a copy by the registration")
        for tool, args in (("flatten.py", [a]), ("edges.py", [a]), ("edges.py", [a, "--set", "EDGE_METHOD=canny"]),
                           ("flatten.py", [a, "--set", "FLATTEN=median"])):
            r, res = run(tool, *args, "--out", os.path.join(tmp, "x_" + tool))
            ok(r.returncode == 0, "%s %s runs (%s)" % (tool, " ".join(args[1:]), r.stderr.strip()[-200:]))
        for tool in ("find.py", "detect.py", "flatten.py", "edges.py", "overlay.py", "rotate.py"):
            r = subprocess.run([sys.executable, os.path.join(BIN, tool), a, *(["x.json"] if tool == "overlay.py" else []),
                                *(["--deg", "3"] if tool == "rotate.py" else []), "--out", os.path.join(tmp, "bad"),
                                "--set", "NOT_A_DIAL=1"], capture_output=True, text=True)
            ok(r.returncode != 0 and "NOT_A_DIAL" in r.stderr, "%s refuses an unknown dial by name" % tool)
        s = json.load(open(os.path.join(d, "white", "settings.json")))
        ok(all(k in s for k in ("params", "preset", "commit", "photos", "stage_dials"))
           and s["photos"]["IMG_1.JPG"]["sha256"] == before[a], "detect's settings.json: params, preset, commit, sha256")
        s = json.load(open(os.path.join(d, "cls", "settings.json")))
        ok(set(s.get("inputs", {})) == {"blobs_IMG_1.json", "blobs_IMG_2.json"}
           and all(v and v.get("stage") == "detect" for v in s["inputs"].values()),
           "classify's settings.json carries the chain: both detect settings")
        ok(all(_sha(p) == before[p] for p in (a, b)), "both photos byte-identical after every tool")

        t = os.path.join(tmp, "touch.JPG")
        touching(t, 48)
        r, off = run("detect.py", t, "--light", "white", "--out", os.path.join(tmp, "t0"))
        r, on = run("detect.py", t, "--light", "white", "--out", os.path.join(tmp, "t1"),
                    "--set", "SPLIT_MIN_DIST_RADII=0.04")
        ok(off.get("blobs") == 4 and off.get("split_pieces") == 0, "splitting off: the touching pair is one blob (%s)" % off)
        ok(on.get("blobs") == 5 and on.get("split_pieces") == 2, "splitting on: the pair becomes two pieces (%s)" % on)

        if os.path.isdir(S01):
            w, bl = os.path.join(S01, "IMG_7974.JPG"), os.path.join(S01, "IMG_7973.JPG")
            r, res = chain(w, bl, os.path.join(tmp, "s01"), ("--params", PRESET))
            c = res.get("counts", {})
            ok((c.get("green"), c.get("white"), c.get("intermediate")) == (13, 0, 0),
               "the s01 plate through the chain with tlib3-plate: green 13 / white 0 / intermediate 0 (%s)" % c)
        else:
            print("SKIP the s01 plate: %s not present" % S01)
    print("\n%d failed" % len(fails) if fails else "\nall passed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
